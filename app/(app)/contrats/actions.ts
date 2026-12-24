"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { createSignatureRequest } from "@/app/(app)/signatures/actions";
import { prisma } from "@/lib/db";
import { productionApresActivation } from "@/lib/production/contrat";
import { sendMail, resolveFromAddress } from "@/lib/mailer";
import { publicBaseUrl } from "@/lib/public-url";
import {
  buildSignaturePaymentPlan,
  centsToChf,
  chfToCents,
  computeAssietteCommissionContrat,
  computeCommissionSignature,
  computeValeurAn1,
  addMonthsKeepEndOfMonth,
} from "@/lib/commissions";
import {
  PREFIX_CONTRAT,
  PREFIX_FACTURE_CLIENT,
  FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT,
} from "@/lib/constants";
import {
  ContractCreateSchema,
  ResilierContractSchema,
} from "@/lib/schemas/contract";
import { ForbiddenError, requireAdmin, requireUser } from "@/lib/session";
import { isCronContext } from "@/lib/cron-context";

export interface ContractActionResult {
  ok: boolean;
  contractId?: string;
  numero?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

/**
 * Signature pro (bandeau) par défaut de l'utilisateur, à AJOUTER aux emails de
 * contrat (comme dans le composer de l'onglet Emails). Réplique
 * app/(app)/emails/actions.ts#defaultSignatureParts (non exportée depuis un
 * fichier "use server"). Renvoie "" si aucune signature.
 */
/**
 * URL de base publique de l'app, pour les liens envoyés aux CLIENTS (signature,
 * PDF). On la dérive des headers de la requête (domaine réel derrière Vercel),
 * avec repli sur APP_URL puis l'URL de prod — JAMAIS localhost, sinon les liens
 * des emails sont cassés pour le destinataire.
 */
async function appBaseUrl(): Promise<string> {
  return publicBaseUrl();
}

async function contractSignatureParts(
  userId: string,
): Promise<{ html: string; text: string }> {
  const sig = await prisma.emailSignature.findFirst({
    where: { userId, isDefault: true },
    select: { html: true },
  });
  if (!sig?.html) return { html: "", text: "" };
  return {
    html: `<br /><br />${sig.html}`,
    text: `\n\n-- \n${sig.html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()}`,
  };
}

/**
 * Calcule le prix unitaire EFFECTIF d'une ligne après "offert" ou remise, en
 * tenant compte de la CIBLE (one-shot, récurrent, ou les deux).
 *  - offert     → met à 0 la/les part(s) ciblée(s). Récurrent offert = gratuit
 *                 sur la durée du contrat, puis payant au renouvellement.
 *  - POURCENT   → applique le % sur la/les part(s) ciblée(s).
 *  - MONTANT    → soustrait le montant de la/les part(s) ciblée(s).
 * Cible par défaut : "DEUX".
 */
/** Dernier instant du mois d'une date (23:59:59.999). Sert de plafond : on ne
 *  persiste JAMAIS de factures au-delà du mois courant — elles sont générées
 *  mois par mois par le cron (generateDueClientInvoices). */
function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
}

/**
 * Clé "AAAA-MM" du mois LOCAL d'une date. ROBUSTE au fuseau / DST : on lit les
 * composants locaux (getMonth) plutôt que l'UTC (toISOString), sinon une date
 * stockée en UTC-minuit bascule sur le mois précédent en heure d'été (UTC+2) —
 * ce qui faisait croire au générateur qu'une mensualité de juillet appartenait
 * à juin, et la faisait sauter (doublon apparent).
 */
function moisKeyLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** 1er du mois LOCAL d'une date, normalisé en UTC-minuit (stockage propre). */
function firstOfMonthUTC(d: Date): Date {
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), 1));
}

const MOIS_FR_CAP = [
  "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
  "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre",
];
/**
 * Libellé de facturation d'une mensualité RÉCURRENTE : « pour le mois d'Août 2026 ».
 * On n'utilise PLUS « X/12 » pour le récurrent car un abonnement se renouvelle
 * automatiquement au-delà de 12 mois (X/12 deviendrait 13/12…). Le « X/12 » reste
 * réservé au setup amorti (qui, lui, s'amortit vraiment sur 12 mois puis s'arrête).
 * Élision « d' » devant les mois à voyelle initiale (Avril, Août, Octobre).
 * Composants LOCAUX, cohérent avec moisKeyLocal/firstOfMonthUTC.
 */
function moisFacturationLabel(d: Date): string {
  const m = d.getMonth();
  const elision = m === 3 || m === 7 || m === 9;
  return `pour le mois ${elision ? "d'" : "de "}${MOIS_FR_CAP[m]} ${d.getFullYear()}`;
}

function effectiveUnitPrices(
  baseOneShot: number,
  baseMensuel: number,
  line: {
    offert?: boolean;
    offertCible?: "ONESHOT" | "RECURRENT" | "DEUX";
    remiseType?: "POURCENT" | "MONTANT";
    remiseValeur?: number;
    remiseCible?: "ONESHOT" | "RECURRENT" | "DEUX";
    /** > 0 = remise récurrente BORNÉE (promo temporaire) : elle ne réduit PAS
     *  le mensuel pérenne (c'est un rabais sur les N premiers mois, cf.
     *  promoMensuelUnit / buildPromoScheduleCents). 0 / absent = remise pérenne. */
    remiseDureeMois?: number;
  },
): { oneShot: number; mensuel: number } {
  let oneShot = baseOneShot;
  let mensuel = baseMensuel;

  if (line.offert) {
    const c = line.offertCible ?? "DEUX";
    if (c !== "RECURRENT") oneShot = 0;
    if (c !== "ONESHOT") mensuel = 0;
    return { oneShot, mensuel };
  }

  const r = line.remiseValeur ?? 0;
  if (line.remiseType && r > 0) {
    const c = line.remiseCible ?? "DEUX";
    const onOneShot = c !== "RECURRENT";
    // Remise récurrente bornée = promo temporaire → le mensuel reste au plein
    // tarif ici ; le rabais est porté par l'échéancier de promo, pas par le MRR.
    const borne = (line.remiseDureeMois ?? 0) > 0;
    const onMensuel = c !== "ONESHOT" && !borne;
    if (line.remiseType === "POURCENT") {
      const f = Math.max(0, 1 - r / 100);
      if (onOneShot) oneShot = baseOneShot * f;
      if (onMensuel) mensuel = baseMensuel * f;
    } else {
      if (onOneShot) oneShot = Math.max(0, baseOneShot - r);
      if (onMensuel) mensuel = Math.max(0, baseMensuel - r);
    }
  }
  return { oneShot, mensuel };
}

/**
 * Réduction mensuelle UNITAIRE d'une remise récurrente BORNÉE (promo). 0 si la
 * ligne n'a pas de remise bornée sur le récurrent. Sert à construire
 * l'échéancier de promo (rabais appliqué aux N premiers mois).
 */
function promoMensuelUnit(
  baseMensuel: number,
  line: {
    offert?: boolean;
    remiseType?: "POURCENT" | "MONTANT";
    remiseValeur?: number;
    remiseCible?: "ONESHOT" | "RECURRENT" | "DEUX";
    remiseDureeMois?: number;
  },
): number {
  if (line.offert) return 0;
  const n = line.remiseDureeMois ?? 0;
  const r = line.remiseValeur ?? 0;
  if (!line.remiseType || r <= 0 || n <= 0) return 0;
  if ((line.remiseCible ?? "DEUX") === "ONESHOT") return 0; // remise one-shot seule
  const discounted =
    line.remiseType === "POURCENT"
      ? baseMensuel * Math.max(0, 1 - r / 100)
      : Math.max(0, baseMensuel - r);
  return Math.max(0, baseMensuel - discounted);
}

/**
 * Échéancier de promo : réduction (en cents) par mois, index 0 = 1er mois. La
 * somme à chaque mois cumule toutes les lignes dont la remise récurrente est
 * bornée. Borné à la durée du contrat.
 */
function buildPromoScheduleCents(
  lines: Array<{
    baseMensuel: number;
    quantite: number;
    offert?: boolean;
    remiseType?: "POURCENT" | "MONTANT";
    remiseValeur?: number;
    remiseCible?: "ONESHOT" | "RECURRENT" | "DEUX";
    remiseDureeMois?: number;
  }>,
  dureeMois: number,
): number[] {
  const maxN = dureeMois > 0 ? dureeMois : 12;
  const sched: number[] = [];
  for (const l of lines) {
    const n = Math.min(l.remiseDureeMois ?? 0, maxN);
    if (n <= 0) continue;
    const redUnit = promoMensuelUnit(l.baseMensuel, l);
    if (redUnit <= 0) continue;
    const redCents = chfToCents(redUnit * l.quantite);
    if (redCents <= 0) continue;
    for (let i = 0; i < n; i++) sched[i] = (sched[i] ?? 0) + redCents;
  }
  return sched;
}

// ===========================================================================
// CREATE depuis un Deal — la cascade complète
// ===========================================================================
//
// En une seule transaction Prisma :
//   1. Calcul des montants (oneShot, mensuel, valeurAn1) à partir des lignes
//   2. Incrément du Counter "contract" pour l'année → numéro
//   3. Création du Contract + liaison m2m products
//   4. Update du Deal (stage SIGNE + closeReelLe) si dealId fourni
//   5. Update du Prospect (statut SIGNE)
//   6. Création de la Commission + 12 CommissionPayment (1 signature + 11
//      étalements) via computeCommissionSignature & buildSignaturePaymentPlan
//   7. Création des ClientInvoices selon modalitePaiement
//      + ClientInvoiceLines pour chaque produit
//   8. Incrément du Counter "client_invoice" pour chaque facture
//
// Si une étape échoue, tout est rollback.

/**
 * Valeur annoncée au client dans les emails de contrat : le total sur la DURÉE
 * RÉELLE du contrat (one-shot + mensuel × durée), dans sa devise. Un contrat de
 * 6 mois affiche « valeur totale sur 6 mois », pas une projection sur 12 mois.
 */
function valeurContratLabel(c: {
  montantOneShot: unknown;
  montantMensuel: unknown;
  dureeMois: number;
  devise: string | null;
}): string {
  const mensuel = Number(c.montantMensuel);
  const total = Number(c.montantOneShot) + mensuel * c.dureeMois;
  const montant = `${c.devise ?? "CHF"} ${total.toLocaleString("fr-CH", { maximumFractionDigits: 2 })}`;
  return mensuel > 0
    ? `valeur totale sur ${c.dureeMois} mois : ${montant}`
    : `valeur totale : ${montant}`;
}

export async function createContractFromDeal(
  input: unknown,
): Promise<ContractActionResult> {
  const user = await requireUser();
  const parsed = ContractCreateSchema.safeParse(input);
  if (!parsed.success) return zodErrorToResult(parsed.error);

  // RLS prospect + récup pays (pour défaut devise)
  const prospectForDevise = await prisma.prospect.findUnique({
    where: { id: parsed.data.prospectId },
    select: { assigneAId: true, pays: true, raisonSociale: true },
  });
  if (!prospectForDevise) {
    return { ok: false, error: "Prospect introuvable." };
  }
  if (user.role !== "ADMIN" && prospectForDevise.assigneAId !== user.id) {
    return { ok: false, error: "Tu n'as pas accès à ce prospect." };
  }
  // Devise : choix explicite du wizard, sinon auto selon le pays du client
  const paysLower = (prospectForDevise.pays ?? "").toLowerCase();
  const deviseDefault =
    parsed.data.devise ??
    (paysLower.includes("suisse") ||
    paysLower.includes("switzerland") ||
    paysLower.includes("schweiz") ||
    paysLower === "ch" ||
    paysLower === ""
      ? "CHF"
      : "EUR");

  // Charge le taux commission de la commerciale (le créateur)
  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { tauxCommissionSignature: true },
  });
  if (!userFull) {
    return { ok: false, error: "Utilisateur introuvable." };
  }
  const tauxCommission = Number(userFull.tauxCommissionSignature);

  // Charge tous les produits référencés (pour le nom + prix par défaut)
  const productIds = parsed.data.lines.map((l) => l.productId);
  const products = await prisma.product.findMany({
    where: { id: { in: productIds } },
  });
  const productById = new Map(products.map((p) => [p.id, p]));

  // Calcul des montants en cents (précision exacte)
  let oneShotCents = 0;
  let mensuelCents = 0;
  const linesEnriched = parsed.data.lines.map((line) => {
    const prod = productById.get(line.productId);
    if (!prod) {
      throw new Error(`Produit introuvable : ${line.productId}`);
    }
    // Prix d'ORIGINE (override saisi ou prix catalogue) — pour l'affichage
    // "prix barré" et la traçabilité.
    const baseOneShot =
      line.prixOneShot ?? (prod.prixOneShot ? Number(prod.prixOneShot) : 0);
    const baseMensuel =
      line.prixMensuel ?? (prod.prixMensuel ? Number(prod.prixMensuel) : 0);
    // Prix EFFECTIF après "offert" / remise (ce qui est réellement facturé).
    const eff = effectiveUnitPrices(baseOneShot, baseMensuel, line);
    const oneShotUnit = eff.oneShot;
    const mensuelUnit = eff.mensuel;
    const lineOneShot = chfToCents(oneShotUnit * line.quantite);
    const lineMensuel = chfToCents(mensuelUnit * line.quantite);
    oneShotCents += lineOneShot;
    mensuelCents += lineMensuel;
    const note = (line.note ?? "").trim();
    const nom = note ? `${prod.nom} - ${note}` : prod.nom;
    return {
      productId: line.productId,
      categorie: prod.categorieCode ?? prod.categorie, // règle commission ADS (catégorie effective)
      nom,
      quantite: line.quantite,
      oneShotUnit,
      mensuelUnit,
      baseOneShot,
      baseMensuel,
      offert: !!line.offert,
      offertCible: line.offertCible ?? null,
      remiseType: line.remiseType ?? null,
      remiseValeur: line.remiseValeur ?? 0,
      remiseCible: line.remiseCible ?? null,
      remiseDureeMois: line.remiseDureeMois ?? 0,
      lineOneShot,
      lineMensuel,
    };
  });

  // Métadonnées par ligne (offert / remise / prix d'origine / quantité) →
  // affichage PDF (tableau en colonnes).
  const lignesMeta = linesEnriched.map((l) => ({
    productId: l.productId,
    quantite: l.quantite,
    prixOneShotOriginal: l.baseOneShot,
    prixMensuelOriginal: l.baseMensuel,
    offert: l.offert,
    offertCible: l.offertCible,
    remiseType: l.remiseType,
    remiseValeur: l.remiseValeur,
    remiseCible: l.remiseCible,
    remiseDureeMois: l.remiseDureeMois,
  }));

  // "valeurAn1" du contrat (colonne DB, affichage compta) = formule
  // historique an 1 standard, indépendante de la catégorie des produits.
  const valeurAn1Cents = computeValeurAn1({
    oneShotCents,
    mensuelCents,
  });

  // Assiette COMMISSION : règle hybride par ligne.
  //   - Ligne ADS (Google Ads / Meta Ads) → revenu réel sur la durée du
  //     contrat (× dureeMois sans cap). Cohérent avec engagement court
  //     typique (3 mois) et budget pub payé direct à Google/Meta.
  //   - Ligne non-ADS → assiette an 1 classique (× 12, cap renouvellement
  //     pour les contrats > 12 mois).
  const assietteCommissionCents = computeAssietteCommissionContrat(
    linesEnriched.map((l) => ({
      oneShotCents: l.lineOneShot,
      mensuelCents: l.lineMensuel,
      categorie: l.categorie,
    })),
    parsed.data.dureeMois,
  );

  const commission = computeCommissionSignature({
    valeurAn1Cents: assietteCommissionCents,
    taux: tauxCommission,
  });
  const plan = buildSignaturePaymentPlan({
    valeurAn1Cents: assietteCommissionCents,
    taux: tauxCommission,
    dureeMois: parsed.data.dureeMois,
    dateSignature: parsed.data.dateSignature,
  });

  try {
    const result = await prisma.$transaction(async (tx) => {
      // ---- 1. Counter contract ----
      const annee = parsed.data.dateSignature.getFullYear();
      const counter = await tx.counter.upsert({
        where: { scope_year: { scope: "contract", year: annee } },
        create: { scope: "contract", year: annee, value: 1 },
        update: { value: { increment: 1 } },
      });
      const numero = `${PREFIX_CONTRAT}-${annee}-${String(counter.value).padStart(4, "0")}`;

      // ---- 1b. Présence pipeline ----
      // Tout contrat NAÎT dans le pipeline (vente en cours) puis gradue vers
      // l'espace Contrats une fois signé + validé. Si la création ne vient pas
      // déjà d'un deal, on crée l'affaire pipeline correspondante à l'étape
      // choisie (son « attribut »), reliée au contrat. Un seul objet côté
      // usage : un bouton, une carte qui avance, puis bascule dans Contrats.
      let pipelineDealId = parsed.data.dealId ?? null;
      if (!pipelineDealId) {
        const stage = parsed.data.stagePipeline ?? "PROPOSITION";
        const probaParStage: Record<string, number> = {
          DECOUVERTE: 10,
          PROPOSITION: 40,
          NEGOCIATION: 70,
        };
        const dealCree = await tx.deal.create({
          data: {
            prospectId: parsed.data.prospectId,
            assigneAId: user.id,
            titre: `Contrat - ${prospectForDevise.raisonSociale}`,
            montantPrevu: centsToChf(valeurAn1Cents),
            stage,
            probabilite: probaParStage[stage] ?? 40,
            productsProposes: {
              connect: linesEnriched.map((l) => ({ id: l.productId })),
            },
          },
          select: { id: true },
        });
        pipelineDealId = dealCree.id;
      }

      // ---- 2. Création du Contract ----
      const contract = await tx.contract.create({
        data: {
          numero,
          prospectId: parsed.data.prospectId,
          dealId: pipelineDealId,
          assigneAId: user.id,
          dateSignature: parsed.data.dateSignature,
          dateDebut: parsed.data.dateDebut,
          dureeMois: parsed.data.dureeMois,
          modalitePaiement: parsed.data.modalitePaiement,
          devise: deviseDefault,
          note: parsed.data.note?.trim() || null,
          montantOneShot: centsToChf(oneShotCents),
          montantMensuel: centsToChf(mensuelCents),
          valeurAn1: centsToChf(valeurAn1Cents),
          lignesMeta,
          // Workflow : contrat naît en attente de signature client.
          // → ATTENTE_VALIDATION_ADMIN après signByClient
          // → ACTIF après validateContract (admin uniquement)
          statut: "ATTENTE_SIGNATURE_CLIENT",
          products: {
            connect: linesEnriched.map((l) => ({ id: l.productId })),
          },
        },
      });

      // Les prix de ligne (override / remise / offert) restent PROPRES au
      // contrat — stockés dans `lignesMeta` + les montants agrégés. Le prix
      // du CATALOGUE n'est JAMAIS modifié : un autre contrat repart du prix
      // de base.

      // ---- 3. Deal / Prospect : pas de changement de statut à ce stade ----
      // Le contrat existe mais n'est pas encore signé par le client.
      // Le passage du deal en SIGNE et du prospect en SIGNE se fera dans
      // signByClient() au moment où le client appose effectivement sa
      // signature manuscrite (cf. app/(app)/signatures/actions.ts).
      //
      // Conséquence : tant que le client n'a pas signé, le deal reste
      // visible dans sa colonne d'origine (typiquement NEGOCIATION) avec
      // le badge "Contrat prêt - en attente signature client", et le
      // prospect reste dans la liste /prospects.

      // ---- 5. Commission + 12 versements ----
      const commissionRecord = await tx.commission.create({
        data: {
          contractId: contract.id,
          userId: user.id,
          montantTotal: centsToChf(commission.totalCents),
          montantPart1: centsToChf(commission.partSignatureCents),
          montantPart2: centsToChf(commission.totalEtalementsCents),
          statut: "DUE",
        },
      });

      for (const item of plan) {
        await tx.commissionPayment.create({
          data: {
            commissionId: commissionRecord.id,
            typePart: item.typePart,
            numeroMois: item.numeroMois ?? null,
            montant: centsToChf(item.montantCents),
            dateVersementPrevue: item.dateVersementPrevue,
            statut: "PREVU",
          },
        });
      }

      // ---- 6. ClientInvoices ----
      // RÈGLE MÉTIER : contrat non signé = ZÉRO facture. Le contrat naît en
      // ATTENTE_SIGNATURE_CLIENT → aucune facture n'est créée ici. Les factures
      // sont générées à l'ACTIVATION (validateContract, après signature +
      // validation admin), puis mois par mois par le cron nocturne
      // (generateDueClientInvoices). Cf. createDueInvoicesForContract.

      return { contractId: contract.id, numero };
    }, { timeout: 30_000 });

    revalidatePath("/contrats");
    revalidatePath("/pipeline");
    revalidatePath(`/prospects/${parsed.data.prospectId}`);

    return {
      ok: true,
      contractId: result.contractId,
      numero: result.numero,
    };
  } catch (err) {
    return prismaErrorToResult(err);
  }
}

// ===========================================================================
// UPDATE d'un contrat NON SIGNÉ — rejoue la cascade
// ===========================================================================
//
// Mêmes calculs que createContractFromDeal, mais sur un contrat existant :
//   - met à jour montants + modalité + dates + liaison m2m produits
//   - SUPPRIME puis recrée commission + 12 versements (tous PREVU)
//   - SUPPRIME puis recrée les ClientInvoices brouillon
//
// Garde-fous : interdit si le client a déjà signé OU si une facture est
// déjà payée (dans ces cas, il faut résilier puis refaire).
export async function updateContract(
  contractId: string,
  input: unknown,
): Promise<ContractActionResult> {
  const user = await requireUser();
  const parsed = ContractCreateSchema.safeParse(input);
  if (!parsed.success) return zodErrorToResult(parsed.error);

  try {
    const existing = await prisma.contract.findUnique({
      where: { id: contractId },
      select: {
        assigneAId: true,
        devise: true,
        numero: true,
        signatures: { select: { signeParClient: true } },
        clientInvoices: {
          select: { statut: true, payments: { select: { id: true } } },
        },
        commissions: { select: { id: true } },
      },
    });
    if (!existing) return { ok: false, error: "Contrat introuvable." };
    if (user.role !== "ADMIN" && existing.assigneAId !== user.id) {
      return { ok: false, error: "Accès refusé." };
    }
    if (existing.signatures.some((s) => s.signeParClient)) {
      return {
        ok: false,
        error:
          "Contrat déjà signé par le client : modification impossible. Utilise 'Résilier' puis refais un contrat.",
      };
    }
    if (
      existing.clientInvoices.some(
        (inv) => inv.statut === "PAYEE" || inv.payments.length > 0,
      )
    ) {
      return {
        ok: false,
        error: "Au moins une facture est déjà payée : modification impossible.",
      };
    }

    // Taux commission de l'utilisateur courant (créateur/éditeur)
    const userFull = await prisma.user.findUnique({
      where: { id: user.id },
      select: { tauxCommissionSignature: true },
    });
    if (!userFull) return { ok: false, error: "Utilisateur introuvable." };
    const tauxCommission = Number(userFull.tauxCommissionSignature);

    // Charge les produits référencés
    const productIds = parsed.data.lines.map((l) => l.productId);
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      include: { _count: { select: { contracts: true } } },
    });
    const productById = new Map(products.map((p) => [p.id, p]));

    let oneShotCents = 0;
    let mensuelCents = 0;
    const linesEnriched = parsed.data.lines.map((line) => {
      const prod = productById.get(line.productId);
      if (!prod) throw new Error(`Produit introuvable : ${line.productId}`);
      const baseOneShot =
        line.prixOneShot ?? (prod.prixOneShot ? Number(prod.prixOneShot) : 0);
      const baseMensuel =
        line.prixMensuel ?? (prod.prixMensuel ? Number(prod.prixMensuel) : 0);
      const eff = effectiveUnitPrices(baseOneShot, baseMensuel, line);
      const oneShotUnit = eff.oneShot;
      const mensuelUnit = eff.mensuel;
      const lineOneShot = chfToCents(oneShotUnit * line.quantite);
      const lineMensuel = chfToCents(mensuelUnit * line.quantite);
      oneShotCents += lineOneShot;
      mensuelCents += lineMensuel;
      const note = (line.note ?? "").trim();
      const nom = note ? `${prod.nom} - ${note}` : prod.nom;
      return {
        productId: line.productId,
        categorie: prod.categorieCode ?? prod.categorie,
        nom,
        quantite: line.quantite,
        oneShotUnit,
        mensuelUnit,
        baseOneShot,
        baseMensuel,
        offert: !!line.offert,
        offertCible: line.offertCible ?? null,
        remiseType: line.remiseType ?? null,
        remiseValeur: line.remiseValeur ?? 0,
        remiseCible: line.remiseCible ?? null,
        remiseDureeMois: line.remiseDureeMois ?? 0,
        lineOneShot,
        lineMensuel,
      };
    });

    const lignesMeta = linesEnriched.map((l) => ({
      productId: l.productId,
      quantite: l.quantite,
      prixOneShotOriginal: l.baseOneShot,
      prixMensuelOriginal: l.baseMensuel,
      offert: l.offert,
      offertCible: l.offertCible,
      remiseType: l.remiseType,
      remiseValeur: l.remiseValeur,
      remiseCible: l.remiseCible,
      remiseDureeMois: l.remiseDureeMois,
    }));

    const valeurAn1Cents = computeValeurAn1({ oneShotCents, mensuelCents });
    const assietteCommissionCents = computeAssietteCommissionContrat(
      linesEnriched.map((l) => ({
        oneShotCents: l.lineOneShot,
        mensuelCents: l.lineMensuel,
        categorie: l.categorie,
      })),
      parsed.data.dureeMois,
    );
    const commission = computeCommissionSignature({
      valeurAn1Cents: assietteCommissionCents,
      taux: tauxCommission,
    });
    const plan = buildSignaturePaymentPlan({
      valeurAn1Cents: assietteCommissionCents,
      taux: tauxCommission,
      dureeMois: parsed.data.dureeMois,
      dateSignature: parsed.data.dateSignature,
    });
    await prisma.$transaction(
      async (tx) => {
        // 1. Contrat : montants + paramètres + liaison produits (remplace tout)
        await tx.contract.update({
          where: { id: contractId },
          data: {
            dateSignature: parsed.data.dateSignature,
            dateDebut: parsed.data.dateDebut,
            dureeMois: parsed.data.dureeMois,
            modalitePaiement: parsed.data.modalitePaiement,
            devise: parsed.data.devise ?? existing.devise,
            note: parsed.data.note?.trim() || null,
            montantOneShot: centsToChf(oneShotCents),
            montantMensuel: centsToChf(mensuelCents),
            valeurAn1: centsToChf(valeurAn1Cents),
            lignesMeta,
            products: {
              set: linesEnriched.map((l) => ({ id: l.productId })),
            },
          },
        });

        // Les prix de ligne restent PROPRES au contrat (lignesMeta + montants
        // agrégés) — le catalogue n'est jamais modifié.

        // 2. Commission + versements : suppression puis recréation
        await tx.commission.deleteMany({ where: { contractId } });
        const commissionRecord = await tx.commission.create({
          data: {
            contractId,
            userId: user.id,
            montantTotal: centsToChf(commission.totalCents),
            montantPart1: centsToChf(commission.partSignatureCents),
            montantPart2: centsToChf(commission.totalEtalementsCents),
            statut: "DUE",
          },
        });
        for (const item of plan) {
          await tx.commissionPayment.create({
            data: {
              commissionId: commissionRecord.id,
              typePart: item.typePart,
              numeroMois: item.numeroMois,
              montant: centsToChf(item.montantCents),
              dateVersementPrevue: item.dateVersementPrevue,
              statut: "PREVU",
            },
          });
        }

        // 3. Factures : un contrat NON signé n'a AUCUNE facture. On purge donc
        //    d'éventuels brouillons résiduels (ex. issus d'une ancienne
        //    version). La génération se fait à l'ACTIVATION (validateContract),
        //    jamais avant signature.
        await tx.clientInvoice.deleteMany({ where: { contractId } });
      },
      { timeout: 30_000 },
    );

    revalidatePath("/contrats");
    revalidatePath(`/contrats/${contractId}`);
    revalidatePath("/pipeline");
    revalidatePath(`/prospects/${parsed.data.prospectId}`);

    return { ok: true, contractId, numero: existing.numero };
  } catch (err) {
    return prismaErrorToResult(err);
  }
}

// ===========================================================================
// RÉSILIER un contrat
// ===========================================================================

export async function resilierContract(
  input: unknown,
): Promise<ContractActionResult> {
  const user = await requireUser();
  const parsed = ResilierContractSchema.safeParse(input);
  if (!parsed.success) return zodErrorToResult(parsed.error);

  // RLS
  const c = await prisma.contract.findUnique({
    where: { id: parsed.data.contractId },
    select: { assigneAId: true, statut: true },
  });
  if (!c) return { ok: false, error: "Contrat introuvable." };
  if (user.role !== "ADMIN" && c.assigneAId !== user.id) {
    return { ok: false, error: "Ce contrat ne t'appartient pas." };
  }
  if (c.statut !== "ACTIF") {
    return { ok: false, error: `Statut actuel : ${c.statut}.` };
  }

  try {
    await prisma.$transaction(async (tx) => {
      // 1. Update contract
      await tx.contract.update({
        where: { id: parsed.data.contractId },
        data: {
          statut: "RESILIE",
          dateResiliation: parsed.data.dateResiliation,
          raisonResiliation: parsed.data.raison,
        },
      });
      // 2. Annule tous les CommissionPayment PREVU (étape 2 règle métier)
      const commissions = await tx.commission.findMany({
        where: { contractId: parsed.data.contractId },
        select: { id: true },
      });
      for (const com of commissions) {
        await tx.commissionPayment.updateMany({
          where: { commissionId: com.id, statut: "PREVU" },
          data: { statut: "ANNULE" },
        });
      }
    });

    revalidatePath("/contrats");
    revalidatePath(`/contrats/${parsed.data.contractId}`);
    return { ok: true, contractId: parsed.data.contractId };
  } catch (err) {
    return prismaErrorToResult(err);
  }
}

/**
 * Active / désactive la reconduction automatique (tacite, mois par mois) d'un
 * contrat actif. Activée : le contrat sort de « renouvellements à sécuriser »,
 * n'est plus marqué échu et son mensuel est compté comme revenu récurrent
 * chaque mois (résiliable à tout moment). Décision admin ou commerciale
 * propriétaire du contrat.
 */
export async function setReconductionAuto(
  input: unknown,
): Promise<ContractActionResult> {
  const user = await requireUser();
  const parsed = z
    .object({ contractId: z.string().min(1), actif: z.boolean() })
    .safeParse(input);
  if (!parsed.success) return zodErrorToResult(parsed.error);

  const c = await prisma.contract.findUnique({
    where: { id: parsed.data.contractId },
    select: { assigneAId: true, statut: true, prospectId: true },
  });
  if (!c) return { ok: false, error: "Contrat introuvable." };
  if (user.role !== "ADMIN" && c.assigneAId !== user.id) {
    return { ok: false, error: "Ce contrat ne t'appartient pas." };
  }
  if (c.statut !== "ACTIF") {
    return {
      ok: false,
      error: "La reconduction automatique ne se règle que sur un contrat actif.",
    };
  }

  try {
    await prisma.contract.update({
      where: { id: parsed.data.contractId },
      data: { reconductionAuto: parsed.data.actif },
    });
    revalidatePath("/contrats");
    revalidatePath(`/contrats/${parsed.data.contractId}`);
    revalidatePath(`/prospects/${c.prospectId}`);
    return { ok: true, contractId: parsed.data.contractId };
  } catch (err) {
    return prismaErrorToResult(err);
  }
}

// markPaymentEncaisse a été déplacé dans app/(app)/paiements/actions.ts
// (logique plus complète : marque aussi ClientInvoice PAYEE).

// ===========================================================================
// SIGNER UN DEAL EN RDV CLIENT (Sophie autonome)
// ===========================================================================
//
// Use-case : Sophie est en RDV face client, le client est OK pour signer.
// Elle clique "Signer en direct" sur le panneau du deal → l'action :
//   1. Crée le contrat à partir du deal (réutilise productsProposes, défauts
//      raisonnables pour modalité/durée/date)
//   2. Crée immédiatement une Signature avec token unique
//   3. Renvoie le token → l'UI ouvre /sign/{token} dans un nouvel onglet
//   4. Sophie tend la tablette au client
//
// Si un contrat existe déjà pour ce deal (signature interrompue, relance),
// on le réutilise au lieu d'en créer un nouveau.

const SignDealInPersonSchema = z.object({
  dealId: z.string().min(1),
  modalitePaiement: z
    .enum(["CINQUANTE_CINQUANTE", "CENT_AU_SIGNING", "MENSUEL", "ONESHOT_PUIS_MENSUEL"])
    .default("CINQUANTE_CINQUANTE"),
  dureeMois: z.coerce.number().int().min(1).max(60).default(12),
  dateDebut: z.coerce.date().optional(),
});

export interface SignDealInPersonResult {
  ok: boolean;
  contractId?: string;
  numero?: string;
  lienSignature?: string;
  error?: string;
}

export async function signDealInPerson(
  input: unknown,
): Promise<SignDealInPersonResult> {
  const user = await requireUser();
  const parsed = SignDealInPersonSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Paramètres invalides." };
  }

  // Charge le deal avec son contexte
  const deal = await prisma.deal.findUnique({
    where: { id: parsed.data.dealId },
    include: {
      productsProposes: { select: { id: true } },
      contracts: {
        select: { id: true, numero: true },
        take: 1,
      },
    },
  });
  // productNotes est stocké en Json
  const dealNotes =
    (deal?.productNotes as Record<string, string> | null) ?? {};
  if (!deal) return { ok: false, error: "Deal introuvable." };
  if (user.role !== "ADMIN" && deal.assigneAId !== user.id) {
    return { ok: false, error: "Ce deal ne t'appartient pas." };
  }

  let contractId: string;
  let numero: string | undefined;

  // Cas 1 : un contrat existe déjà → on le réutilise (signature relancée)
  if (deal.contracts.length > 0) {
    contractId = deal.contracts[0].id;
    numero = deal.contracts[0].numero;
  } else {
    // Cas 2 : on crée le contrat depuis le deal
    if (deal.productsProposes.length === 0) {
      return {
        ok: false,
        error:
          "Le deal n'a aucun produit. Ajoute au moins un produit avant de signer.",
      };
    }
    const today = parsed.data.dateDebut ?? new Date();
    const res = await createContractFromDeal({
      prospectId: deal.prospectId,
      dealId: deal.id,
      dateSignature: today,
      dateDebut: today,
      dureeMois: parsed.data.dureeMois,
      modalitePaiement: parsed.data.modalitePaiement,
      lines: deal.productsProposes.map((p) => ({
        productId: p.id,
        quantite: 1,
        note: dealNotes[p.id] ?? undefined,
      })),
    });
    if (!res.ok || !res.contractId) {
      return {
        ok: false,
        error: res.error ?? "Échec de la création du contrat.",
      };
    }
    contractId = res.contractId;
    numero = res.numero;
  }

  // Crée (ou récupère) la signature et le token
  const sigRes = await createSignatureRequest(contractId);
  if (!sigRes.ok || !sigRes.lienSignature) {
    return {
      ok: false,
      contractId,
      numero,
      error: sigRes.error ?? "Échec de la création du lien de signature.",
    };
  }

  // TODO (étape mail) : envoyer à l'admin un récap "Sophie a déclenché une
  // signature RDV chez {prospect}" via lib/email.ts dès que Resend est câblé.
  console.log(
    `[signDealInPerson] ${user.name} déclenche une signature RDV deal=${deal.id} contract=${contractId}`,
  );

  revalidatePath("/pipeline");
  revalidatePath("/contrats");
  revalidatePath(`/contrats/${contractId}`);

  return {
    ok: true,
    contractId,
    numero,
    lienSignature: sigRes.lienSignature,
  };
}

// ===========================================================================
// ENVOYER LE LIEN DE SIGNATURE PAR EMAIL
// ===========================================================================
//
// Variante "à distance" de signDealInPerson : on prépare le contrat + le
// lien de signature et on envoie un mail au prospect. Le client clique sur
// le lien quand il veut, signe sur son téléphone/PC, on récupère tout.
//
// V1 : on enregistre l'Email en DB (table Email) et on log côté serveur.
// V2 : intégration Resend réelle (cf. /emails/actions.ts).

const SendSignatureByEmailSchema = z.object({
  dealId: z.string().min(1),
  modalitePaiement: z
    .enum(["CINQUANTE_CINQUANTE", "CENT_AU_SIGNING", "MENSUEL", "ONESHOT_PUIS_MENSUEL"])
    .default("CINQUANTE_CINQUANTE"),
  dureeMois: z.coerce.number().int().min(1).max(60).default(12),
  dateDebut: z.coerce.date().optional(),
});

export interface SendSignatureByEmailResult {
  ok: boolean;
  contractId?: string;
  numero?: string;
  lienSignature?: string;
  emailDest?: string;
  dryRun?: boolean;
  error?: string;
}

export async function sendSignatureByEmail(
  input: unknown,
): Promise<SendSignatureByEmailResult> {
  const user = await requireUser();
  const parsed = SendSignatureByEmailSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Paramètres invalides." };

  // Réutilise signDealInPerson pour créer contrat + signature
  const inPersonRes = await signDealInPerson(parsed.data);
  if (!inPersonRes.ok || !inPersonRes.lienSignature || !inPersonRes.contractId) {
    return { ok: false, error: inPersonRes.error ?? "Échec." };
  }

  // Charge le prospect pour avoir l'email
  const contract = await prisma.contract.findUnique({
    where: { id: inPersonRes.contractId },
    select: {
      numero: true,
      valeurAn1: true,
      montantOneShot: true,
      montantMensuel: true,
      dureeMois: true,
      devise: true,
      prospect: {
        select: {
          id: true,
          email: true,
          raisonSociale: true,
          contactPrenom: true,
          contactNom: true,
        },
      },
    },
  });
  if (!contract) return { ok: false, error: "Contrat introuvable." };
  if (!contract.prospect.email) {
    return {
      ok: false,
      error:
        "Pas d'email connu pour ce prospect. Ajoute-le sur sa fiche avant d'envoyer.",
    };
  }

  // Construction de l'email
  const appUrl = await appBaseUrl();
  const signUrl = `${appUrl}/sign/${inPersonRes.lienSignature}`;
  const pdfUrl = `${appUrl}/api/contrats/${inPersonRes.contractId}/pdf?token=${inPersonRes.lienSignature}`;
  const greeting = contract.prospect.contactPrenom
    ? `Bonjour ${contract.prospect.contactPrenom},`
    : `Bonjour,`;
  const objet = `Votre contrat ${contract.numero} - Make Your Com`;
  const contenuTexte = [
    greeting,
    "",
    `Merci pour notre échange. Vous trouverez ci-joint le récapitulatif de votre contrat (${contract.numero}, ${valeurContratLabel(contract)}).`,
    "",
    "Pour le signer en ligne en 2 minutes :",
    signUrl,
    "",
    "Vous pouvez aussi télécharger le PDF du contrat ici :",
    pdfUrl,
    "",
    "Si vous préférez l'imprimer, le signer à la main et nous le renvoyer scanné, c'est tout à fait possible - répondez simplement à cet email avec le PDF signé.",
    "",
    "Bien cordialement,",
    user.name,
    "ACLR Sàrl - Make Your Com",
  ].join("\n");
  const contenuHtml = `
    <p>${greeting}</p>
    <p>Merci pour notre échange. Vous trouverez ci-joint le récapitulatif de votre contrat <strong>${contract.numero}</strong> (${valeurContratLabel(contract)}).</p>
    <p><strong>Pour le signer en ligne en 2 minutes :</strong><br>
    <a href="${signUrl}" style="display:inline-block;background:#0E1936;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;margin-top:8px;">Signer le contrat</a></p>
    <p>Vous pouvez aussi <a href="${pdfUrl}">télécharger le PDF du contrat</a> pour le consulter, l'imprimer, le signer à la main et nous le renvoyer scanné par retour d'email.</p>
    <p>Bien cordialement,<br>
    ${user.name}<br>
    <em>ACLR Sàrl - Make Your Com</em></p>
  `;

  // Récupère l'email expéditeur
  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });

  const { randomBytes } = await import("node:crypto");
  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
  const threadId = randomBytes(8).toString("hex");

  // Envoi RÉEL via Resend (From = domaine makeyourcom.ch, Reply-To = commercial).
  const { from, replyTo, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });
  const sig = await contractSignatureParts(user.id);
  const sendResult = await sendMail({
    from,
    fromName,
    to: contract.prospect.email,
    subject: objet,
    html: contenuHtml + sig.html,
    text: contenuTexte + sig.text,
    replyTo,
    messageId,
  });
  const isDryRun = sendResult.dryRun;
  if (!sendResult.ok && !isDryRun) {
    return { ok: false, error: sendResult.error ?? "Échec de l'envoi via Resend." };
  }

  // Enregistre l'email
  await prisma.email.create({
    data: {
      prospectId: contract.prospect.id,
      userId: user.id,
      direction: "SORTANT",
      threadId,
      messageId,
      expediteurEmail: userFull?.email ?? "noreply@aclr.ch",
      expediteurNom: userFull?.name ?? "",
      destinataireEmail: contract.prospect.email,
      objet,
      contenuHtml: contenuHtml + sig.html,
      contenuTexte: contenuTexte + sig.text,
      statut: "ENVOYE",
      envoyeLe: new Date(),
      labels: ["signature"],
    },
  });

  // Activity
  await prisma.activity.create({
    data: {
      prospectId: contract.prospect.id,
      userId: user.id,
      type: "EMAIL_ENVOYE",
      date: new Date(),
      sujet: `Lien de signature contrat ${contract.numero}`,
      contenu: `Lien envoyé à ${contract.prospect.email}`,
      statut: "FAIT",
    },
  });

  revalidatePath(`/prospects/${contract.prospect.id}`);
  revalidatePath(`/contrats/${inPersonRes.contractId}`);

  return {
    ok: true,
    contractId: inPersonRes.contractId,
    numero: inPersonRes.numero,
    lienSignature: inPersonRes.lienSignature,
    emailDest: contract.prospect.email,
    dryRun: isDryRun,
  };
}

/**
 * Envoie par email le lien de signature d'un contrat DÉJÀ créé (depuis le
 * wizard). Réutilise une demande de signature en cours ou en crée une, puis
 * envoie/enregistre l'email au client (même logique que sendSignatureByEmail).
 */
export async function sendContractSignatureEmail(
  contractId: string,
): Promise<{ ok: boolean; error?: string; dryRun?: boolean }> {
  const user = await requireUser();
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: {
      id: true,
      numero: true,
      valeurAn1: true,
      montantOneShot: true,
      montantMensuel: true,
      dureeMois: true,
      devise: true,
      assigneAId: true,
      prospect: {
        select: {
          id: true,
          email: true,
          contactPrenom: true,
        },
      },
      signatures: {
        where: { signeParClient: false },
        select: { lienSignature: true, expireA: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!contract) return { ok: false, error: "Contrat introuvable." };
  if (user.role !== "ADMIN" && contract.assigneAId !== user.id) {
    return { ok: false, error: "Accès refusé à ce contrat." };
  }
  if (!contract.prospect.email) {
    return {
      ok: false,
      error:
        "Pas d'email connu pour ce client. Ajoute-le sur sa fiche avant d'envoyer.",
    };
  }

  // Réutilise une demande de signature valide, sinon en crée une.
  const now = new Date();
  let token =
    contract.signatures.find((s) => s.expireA > now)?.lienSignature ?? null;
  if (!token) {
    const sig = await createSignatureRequest(contractId);
    if (!sig.ok || !sig.lienSignature) {
      return { ok: false, error: sig.error ?? "Échec de la demande de signature." };
    }
    token = sig.lienSignature;
  }

  const appUrl = await appBaseUrl();
  const signUrl = `${appUrl}/sign/${token}`;
  const pdfUrl = `${appUrl}/api/contrats/${contractId}/pdf?token=${token}`;
  const greeting = contract.prospect.contactPrenom
    ? `Bonjour ${contract.prospect.contactPrenom},`
    : "Bonjour,";
  const objet = `Votre contrat ${contract.numero} - Make Your Com`;
  const contenuTexte = [
    greeting,
    "",
    `Merci pour notre échange. Vous trouverez ci-joint le récapitulatif de votre contrat (${contract.numero}, ${valeurContratLabel(contract)}).`,
    "",
    "Pour le signer en ligne en 2 minutes :",
    signUrl,
    "",
    "Vous pouvez aussi télécharger le PDF du contrat ici :",
    pdfUrl,
    "",
    "Bien cordialement,",
    user.name,
    "ACLR Sàrl - Make Your Com",
  ].join("\n");
  const contenuHtml = `
    <p>${greeting}</p>
    <p>Merci pour notre échange. Vous trouverez ci-joint le récapitulatif de votre contrat <strong>${contract.numero}</strong> (${valeurContratLabel(contract)}).</p>
    <p><strong>Pour le signer en ligne en 2 minutes :</strong><br>
    <a href="${signUrl}" style="display:inline-block;background:#0E1936;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;margin-top:8px;">Signer le contrat</a></p>
    <p>Vous pouvez aussi <a href="${pdfUrl}">télécharger le PDF du contrat</a> pour le consulter, l'imprimer, le signer à la main et nous le renvoyer scanné par retour d'email.</p>
    <p>Bien cordialement,<br>${user.name}<br><em>ACLR Sàrl - Make Your Com</em></p>
  `;

  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });
  const { randomBytes } = await import("node:crypto");
  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
  const threadId = randomBytes(8).toString("hex");
  const { from, replyTo, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });
  const sig = await contractSignatureParts(user.id);
  const sendResult = await sendMail({
    from,
    fromName,
    to: contract.prospect.email,
    subject: objet,
    html: contenuHtml + sig.html,
    text: contenuTexte + sig.text,
    replyTo,
    messageId,
  });
  const isDryRun = sendResult.dryRun;
  if (!sendResult.ok && !isDryRun) {
    return { ok: false, error: sendResult.error ?? "Échec de l'envoi via Resend." };
  }

  await prisma.email.create({
    data: {
      prospectId: contract.prospect.id,
      userId: user.id,
      direction: "SORTANT",
      threadId,
      messageId,
      expediteurEmail: userFull?.email ?? "noreply@aclr.ch",
      expediteurNom: userFull?.name ?? "",
      destinataireEmail: contract.prospect.email,
      objet,
      contenuHtml: contenuHtml + sig.html,
      contenuTexte: contenuTexte + sig.text,
      statut: "ENVOYE",
      envoyeLe: new Date(),
      labels: ["signature"],
    },
  });
  await prisma.activity.create({
    data: {
      prospectId: contract.prospect.id,
      userId: user.id,
      type: "EMAIL_ENVOYE",
      date: new Date(),
      sujet: `Lien de signature contrat ${contract.numero}`,
      contenu: `Lien envoyé à ${contract.prospect.email}`,
      statut: "FAIT",
    },
  });

  revalidatePath("/emails");
  revalidatePath(`/prospects/${contract.prospect.id}`);
  revalidatePath(`/contrats/${contractId}`);
  return { ok: true, dryRun: isDryRun };
}

/**
 * Prépare l'envoi d'un email de signature : garantit qu'une demande de
 * signature existe, et renvoie l'email du client + un sujet/message par défaut
 * (modifiables ensuite dans l'éditeur). Les liens (signature / PDF) sont
 * ajoutés à l'envoi selon les cases cochées.
 */
export async function prepareContractEmail(contractId: string): Promise<{
  ok: boolean;
  error?: string;
  data?: {
    to: string;
    numero: string;
    defaultSubject: string;
    defaultBody: string;
  };
}> {
  const user = await requireUser();
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: {
      numero: true,
      valeurAn1: true,
      montantOneShot: true,
      montantMensuel: true,
      dureeMois: true,
      devise: true,
      assigneAId: true,
      prospect: { select: { email: true, contactPrenom: true } },
      signatures: {
        where: { signeParClient: false },
        select: { lienSignature: true, expireA: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!contract) return { ok: false, error: "Contrat introuvable." };
  if (user.role !== "ADMIN" && contract.assigneAId !== user.id) {
    return { ok: false, error: "Accès refusé à ce contrat." };
  }
  if (!contract.prospect.email) {
    return {
      ok: false,
      error: "Pas d'email connu pour ce client. Ajoute-le sur sa fiche.",
    };
  }
  // Garantit une demande de signature valide.
  const hasValid = contract.signatures.some((s) => s.expireA > new Date());
  if (!hasValid) {
    const sig = await createSignatureRequest(contractId);
    if (!sig.ok) return { ok: false, error: sig.error ?? "Échec." };
  }

  const greeting = contract.prospect.contactPrenom
    ? `Bonjour ${contract.prospect.contactPrenom},`
    : "Bonjour,";
  const defaultBody = [
    greeting,
    "",
    `Merci pour notre échange. Veuillez trouver votre contrat ${contract.numero} (${valeurContratLabel(contract)}).`,
    "",
    "Bien cordialement,",
    user.name,
    "ACLR Sàrl - Make Your Com",
  ].join("\n");

  return {
    ok: true,
    data: {
      to: contract.prospect.email,
      numero: contract.numero,
      defaultSubject: `Votre contrat ${contract.numero} - Make Your Com`,
      defaultBody,
    },
  };
}

const SendContractEmailSchema = z.object({
  contractId: z.string().min(1),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20000),
  includeSignLink: z.boolean(),
  includePdf: z.boolean(),
});

/**
 * Envoie l'email de signature avec le message rédigé par l'utilisateur, en y
 * ajoutant (selon les options) le lien de signature en ligne et/ou le lien du
 * PDF (à imprimer / signer à la main). Enregistré dans le module Emails.
 */
export async function sendContractEmailCustom(
  input: unknown,
): Promise<{ ok: boolean; error?: string; dryRun?: boolean }> {
  const user = await requireUser();
  const parsed = SendContractEmailSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalide." };
  }
  const { contractId, subject, body, includeSignLink, includePdf } = parsed.data;

  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: {
      numero: true,
      assigneAId: true,
      prospect: { select: { id: true, email: true } },
      signatures: {
        where: { signeParClient: false },
        select: { lienSignature: true, expireA: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!contract) return { ok: false, error: "Contrat introuvable." };
  if (user.role !== "ADMIN" && contract.assigneAId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  if (!contract.prospect.email) {
    return { ok: false, error: "Pas d'email connu pour ce client." };
  }

  let token =
    contract.signatures.find((s) => s.expireA > new Date())?.lienSignature ??
    null;
  if (!token && (includeSignLink || includePdf)) {
    const sig = await createSignatureRequest(contractId);
    if (!sig.ok || !sig.lienSignature) {
      return { ok: false, error: sig.error ?? "Échec de la demande de signature." };
    }
    token = sig.lienSignature;
  }

  const appUrl = await appBaseUrl();
  const signUrl = `${appUrl}/sign/${token}`;
  const pdfUrl = `${appUrl}/api/contrats/${contractId}/pdf?token=${token}`;

  // Corps texte (saisi) + blocs optionnels.
  const txtParts = [body.trim()];
  if (includeSignLink) {
    txtParts.push("", "Pour signer en ligne en 2 minutes :", signUrl);
  }
  if (includePdf) {
    txtParts.push(
      "",
      "Télécharger le PDF du contrat (à imprimer / signer à la main) :",
      pdfUrl,
    );
  }
  const contenuTexte = txtParts.join("\n");

  const bodyHtml = body
    .trim()
    .split("\n")
    .map((l) => (l.trim() === "" ? "<br/>" : `<p>${escapeHtml(l)}</p>`))
    .join("");
  let contenuHtml = bodyHtml;
  if (includeSignLink) {
    contenuHtml += `<p style="margin-top:14px;"><a href="${signUrl}" style="display:inline-block;background:#0E1936;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;">Signer le contrat en ligne</a></p>`;
  }
  if (includePdf) {
    contenuHtml += `<p style="margin-top:10px;"><a href="${pdfUrl}">Télécharger le PDF du contrat</a> (à imprimer / signer à la main et renvoyer scanné par retour d'email).</p>`;
  }

  const userFull = await prisma.user.findUnique({
    where: { id: user.id },
    select: { email: true, name: true },
  });
  const { randomBytes } = await import("node:crypto");
  const messageId = `<${randomBytes(8).toString("hex")}.${Date.now()}@makeyourcom.ch>`;
  const threadId = randomBytes(8).toString("hex");
  const { from, replyTo, fromName } = resolveFromAddress({
    email: userFull?.email ?? "contact@makeyourcom.ch",
    name: userFull?.name ?? null,
  });
  const sig = await contractSignatureParts(user.id);
  const sendResult = await sendMail({
    from,
    fromName,
    to: contract.prospect.email,
    subject,
    html: contenuHtml + sig.html,
    text: contenuTexte + sig.text,
    replyTo,
    messageId,
  });
  const isDryRun = sendResult.dryRun;
  if (!sendResult.ok && !isDryRun) {
    return { ok: false, error: sendResult.error ?? "Échec de l'envoi via Resend." };
  }

  await prisma.email.create({
    data: {
      prospectId: contract.prospect.id,
      userId: user.id,
      direction: "SORTANT",
      threadId,
      messageId,
      expediteurEmail: userFull?.email ?? "noreply@aclr.ch",
      expediteurNom: userFull?.name ?? "",
      destinataireEmail: contract.prospect.email,
      objet: subject,
      contenuHtml: contenuHtml + sig.html,
      contenuTexte: contenuTexte + sig.text,
      statut: "ENVOYE",
      envoyeLe: new Date(),
      labels: ["signature"],
    },
  });
  await prisma.activity.create({
    data: {
      prospectId: contract.prospect.id,
      userId: user.id,
      type: "EMAIL_ENVOYE",
      date: new Date(),
      sujet: `Contrat ${contract.numero} envoyé par email`,
      contenu: `À ${contract.prospect.email}`,
      statut: "FAIT",
    },
  });

  revalidatePath("/emails");
  revalidatePath(`/prospects/${contract.prospect.id}`);
  revalidatePath(`/contrats/${contractId}`);
  return { ok: true, dryRun: isDryRun };
}

/** Échappe le HTML pour insérer du texte utilisateur sans risque d'injection. */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ===========================================================================
// UPLOAD MANUEL DU CONTRAT SIGNÉ (PDF retourné par le client)
// ===========================================================================
//
// Workflow papier / signature manuscrite scannée :
//   1. Sophie envoie le PDF par mail au client
//   2. Le client imprime, signe à la main, scanne, renvoie le PDF signé
//   3. Sophie (ou Arthur) clique "Joindre le PDF signé" sur la page contrat
//   4. Le PDF est stocké, la signature passe en SIGNEE_CLIENT type=MANUEL,
//      et la cascade habituelle se déclenche (deal SIGNE, prospect SIGNE).

const UploadSignedContractSchema = z.object({
  contractId: z.string().min(1),
  /** URL Vercel Blob du contrat signé, uploadé DIRECTEMENT depuis le navigateur
   *  (contourne la limite ~4.5 MB du corps des Server Actions Vercel). Seule
   *  l'URL transite ici, jamais le fichier. Doit pointer sur notre blob store,
   *  sous le préfixe signed-contracts/ (garanti par la route de token). */
  fileUrl: z
    .string()
    .url()
    .refine(
      (v) =>
        v.includes("blob.vercel-storage.com") &&
        v.includes("/signed-contracts/"),
      { message: "URL de fichier invalide." },
    ),
  /** Nom du fichier d'origine (pour traçabilité). */
  fileName: z.string().trim().max(200).optional(),
  /** Nom du client signataire (audit légal). */
  nomClient: z.string().trim().min(2).max(200),
});

export interface UploadSignedContractResult {
  ok: boolean;
  signatureId?: string;
  error?: string;
}

export async function uploadSignedContract(
  input: unknown,
): Promise<UploadSignedContractResult> {
  const user = await requireUser();
  const parsed = UploadSignedContractSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalide." };
  }

  // Vérification d'accès au contrat
  const contract = await prisma.contract.findUnique({
    where: { id: parsed.data.contractId },
    select: {
      id: true,
      numero: true,
      assigneAId: true,
      dealId: true,
      prospectId: true,
      statut: true,
    },
  });
  if (!contract) return { ok: false, error: "Contrat introuvable." };
  if (user.role !== "ADMIN" && contract.assigneAId !== user.id) {
    return { ok: false, error: "Pas d'accès à ce contrat." };
  }

  // Le fichier a déjà été uploadé DIRECTEMENT vers Vercel Blob par le navigateur
  // (route /api/blob/upload, préfixe signed-contracts/). On n'enregistre ici que
  // son URL : aucun binaire ne traverse le Server Action, ce qui contourne la
  // limite ~4.5 MB du corps des requêtes Vercel (d'où l'ancienne erreur sur les
  // scans de 8+ pages). Sécurité : l'URL est validée (blob store + préfixe) par
  // le schéma Zod, et l'accès au contrat est vérifié ci-dessus.
  const publicUrl = parsed.data.fileUrl;

  // Trouve la signature existante ou en crée une nouvelle pour ce contrat
  const existingSig = await prisma.signature.findFirst({
    where: { contractId: contract.id, signeParClient: false },
    orderBy: { createdAt: "desc" },
  });

  // ÉTAPE FUSIONNÉE : enregistrer le PDF signé du client VAUT contre-signature
  // ACLR par la personne qui l'upload (le·la commercial·e a le contrat signé en
  // main = elle valide). La signature est donc COMPLÉTÉE (client + ACLR) en une
  // seule action, et le contrat est routé vers la validation finale.
  const now = new Date();
  const sigData = {
    type: "SIGNATURE_MANUELLE_PDF" as const,
    statut: "COMPLETEE" as const,
    signeParClient: true,
    dateSignatureClient: now,
    nomClient: parsed.data.nomClient,
    documentSigneUrl: publicUrl,
    // Contre-signature ACLR fusionnée
    signeParAclr: true,
    dateSignatureAclr: now,
    signeParAclrUserId: user.id,
  };

  // Route le statut du contrat — seulement depuis ATTENTE_SIGNATURE_CLIENT (un
  // contrat déjà ACTIF auquel on rattache une copie signée ne redescend pas).
  // Même routage pour tous (admin comme commercial) : la validation finale reste
  // la même porte → ATTENTE_VALIDATION_ADMIN, où l'admin valide d'un clic (étape
  // qui génère les factures, source unique).
  const routeToValidation = contract.statut === "ATTENTE_SIGNATURE_CLIENT";

  let signatureId: string;
  await prisma.$transaction(async (tx) => {
    if (existingSig) {
      const updated = await tx.signature.update({
        where: { id: existingSig.id },
        data: sigData,
      });
      signatureId = updated.id;
    } else {
      const { randomBytes } = await import("node:crypto");
      const created = await tx.signature.create({
        data: {
          contractId: contract.id,
          ...sigData,
          // Champs requis pour une signature manuelle (pas de lien public)
          lienSignature: randomBytes(16).toString("base64url"),
          documentPdfUrl: `/api/contrats/${contract.id}/pdf`,
          expireA: new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()),
        },
      });
      signatureId = created.id;
    }

    // Cascade : deal → SIGNE + prospect → SIGNE (idem signature digitale)
    if (contract.dealId) {
      await tx.deal.update({
        where: { id: contract.dealId },
        data: { stage: "SIGNE", probabilite: 100, closeReelLe: now },
      });
    }
    await tx.prospect.update({
      where: { id: contract.prospectId },
      data: { statut: "SIGNE" },
    });

    if (routeToValidation) {
      await tx.contract.update({
        where: { id: contract.id },
        data: { statut: "ATTENTE_VALIDATION_ADMIN" },
      });
    }
  });

  revalidatePath("/");
  revalidatePath("/pipeline");
  revalidatePath("/contrats");
  revalidatePath(`/contrats/${contract.id}`);
  revalidatePath("/signatures");

  return { ok: true, signatureId: signatureId! };
}

// ===========================================================================
// HELPERS
// ===========================================================================

interface InvoiceLineDraft {
  designation: string;
  quantite: number;
  prixUnitaire: number;
  montantHT: number;
  productId: string | null;
}

interface InvoiceDraft {
  dateEmission: Date;
  dateEcheance: Date;
  type: "ACOMPTE" | "SOLDE" | "MENSUALITE" | "ANNUELLE" | "PONCTUELLE";
  periodeMoisDebut?: Date;
  periodeMoisFin?: Date;
  sousTotalCents: number;
  lines: InvoiceLineDraft[];
}

function addDays(d: Date, days: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + days);
  return x;
}

/**
 * Génère le planning des factures clients selon la modalité de paiement.
 */
function buildClientInvoicesForContract(params: {
  modalite:
    | "CINQUANTE_CINQUANTE"
    | "CENT_AU_SIGNING"
    | "MENSUEL"
    | "ONESHOT_PUIS_MENSUEL";
  dateSignature: Date;
  dateDebut: Date;
  dureeMois: number;
  oneShotCents: number;
  mensuelCents: number;
  lines: Array<{
    productId: string;
    nom: string;
    quantite: number;
    oneShotUnit: number;
    mensuelUnit: number;
    lineOneShot: number;
    lineMensuel: number;
  }>;
  /** Rabais promo (cents) par mois, index 0 = 1er mois récurrent. Appliqué aux
   *  mensualités des N premiers mois (remise récurrente bornée). */
  promoScheduleCents?: number[];
  /** Si renseigné, chaque MENSUALITÉ est regroupée en UNE ligne portant ce
   *  libellé (+ « pour le mois de … »). Ex. « Suivi et référencement ». */
  libelleFactureUnique?: string | null;
  /** Si renseigné, les lignes RÉCURRENTES (mensuel) portent ce libellé au lieu
   *  du nom du produit, sans fusionner ni toucher à l'amortissement du setup. */
  libelleRecurrent?: string | null;
}): InvoiceDraft[] {
  const invoices: InvoiceDraft[] = [];
  const echeance = (from: Date) =>
    addDays(from, FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT);
  const promo = params.promoScheduleCents ?? [];
  const promoAt = (monthIndex: number) =>
    monthIndex >= 0 && monthIndex < promo.length ? promo[monthIndex]! : 0;
  /** Applique le rabais promo du mois `i` à une mensualité (réduit le sous-total
   *  et ajoute une ligne « Remise promotionnelle » négative). */
  const applyPromo = (
    i: number,
    sousTotalCents: number,
    lines: InvoiceLineDraft[],
  ): number => {
    const red = Math.min(promoAt(i), sousTotalCents);
    if (red <= 0) return sousTotalCents;
    lines.push({
      designation: "Remise promotionnelle",
      quantite: 1,
      prixUnitaire: -centsToChf(red),
      montantHT: -centsToChf(red),
      productId: null,
    });
    return sousTotalCents - red;
  };
  /** Total du rabais promo sur toute sa durée (pour la facture unique). */
  const promoTotalCents = promo.reduce((s, v) => s + (v || 0), 0);

  if (params.modalite === "CENT_AU_SIGNING") {
    // « 100 % à la signature » = TOUT le contrat, donc sur sa durée réelle.
    // C'était figé à × 12 : un contrat de 6 mois à 59/mois facturait 708 CHF
    // au client au lieu de 354 — surfacturation (corrigé le 22.07.2026).
    const mois = params.dureeMois > 0 ? params.dureeMois : 12;
    const brutCents = params.oneShotCents + params.mensuelCents * mois;
    const lumpLines: InvoiceLineDraft[] = params.lines
      .filter((l) => l.lineOneShot > 0 || l.lineMensuel > 0)
      .map((l) => ({
        designation: l.lineMensuel > 0 ? `${l.nom} - ${mois} mois` : l.nom,
        quantite: l.quantite,
        prixUnitaire: l.oneShotUnit + l.mensuelUnit * mois,
        montantHT: centsToChf(l.lineOneShot + l.lineMensuel * mois),
        productId: l.productId,
      }));
    // Le contrat étant facturé en une fois, la promo (rabais des N premiers
    // mois) est déduite en bloc de ce total unique.
    const redCents = Math.min(promoTotalCents, brutCents);
    if (redCents > 0) {
      lumpLines.push({
        designation: "Remise promotionnelle",
        quantite: 1,
        prixUnitaire: -centsToChf(redCents),
        montantHT: -centsToChf(redCents),
        productId: null,
      });
    }
    invoices.push({
      dateEmission: params.dateSignature,
      dateEcheance: echeance(params.dateSignature),
      type: "PONCTUELLE",
      sousTotalCents: brutCents - Math.max(0, redCents),
      lines: lumpLines,
    });
  } else if (params.modalite === "CINQUANTE_CINQUANTE") {
    // Acompte 50% du oneShot à la signature
    if (params.oneShotCents > 0) {
      const acompteCents = Math.round(params.oneShotCents / 2);
      const soldeCents = params.oneShotCents - acompteCents;
      invoices.push({
        dateEmission: params.dateSignature,
        dateEcheance: echeance(params.dateSignature),
        type: "ACOMPTE",
        sousTotalCents: acompteCents,
        lines: params.lines
          .filter((l) => l.lineOneShot > 0)
          .map((l) => ({
            designation: `${l.nom} - acompte 50%`,
            quantite: l.quantite,
            prixUnitaire: l.oneShotUnit / 2,
            montantHT: centsToChf(Math.round(l.lineOneShot / 2)),
            productId: l.productId,
          })),
      });
      // Solde 50% à la livraison (= dateDebut)
      invoices.push({
        dateEmission: params.dateDebut,
        dateEcheance: echeance(params.dateDebut),
        type: "SOLDE",
        sousTotalCents: soldeCents,
        lines: params.lines
          .filter((l) => l.lineOneShot > 0)
          .map((l) => ({
            designation: `${l.nom} - solde 50%`,
            quantite: l.quantite,
            prixUnitaire: l.oneShotUnit / 2,
            montantHT: centsToChf(l.lineOneShot - Math.round(l.lineOneShot / 2)),
            productId: l.productId,
          })),
      });
    }
    // Mensualités 12 mois
    if (params.mensuelCents > 0) {
      for (let i = 0; i < 12; i++) {
        const dateEmission = addMonthsKeepEndOfMonth(params.dateDebut, i);
        const periodeFin = new Date(dateEmission);
        periodeFin.setMonth(periodeFin.getMonth() + 1);
        periodeFin.setDate(periodeFin.getDate() - 1);
        const monthLines: InvoiceLineDraft[] = params.lines
          .filter((l) => l.lineMensuel > 0)
          .map((l) => ({
            designation: `${params.libelleRecurrent?.trim() || l.nom} ${moisFacturationLabel(dateEmission)}`,
            quantite: l.quantite,
            prixUnitaire: l.mensuelUnit,
            montantHT: centsToChf(l.lineMensuel),
            productId: l.productId,
          }));
        const sous = applyPromo(i, params.mensuelCents, monthLines);
        invoices.push({
          dateEmission,
          dateEcheance: echeance(dateEmission),
          type: "MENSUALITE",
          periodeMoisDebut: dateEmission,
          periodeMoisFin: periodeFin,
          sousTotalCents: sous,
          lines: monthLines,
        });
      }
    }
  } else if (params.modalite === "ONESHOT_PUIS_MENSUEL") {
    // One-shot payé en UNE fois à la signature (facture ponctuelle du setup),
    // PUIS le récurrent facturé mois par mois. Le renouvellement (mois 13+) est
    // pris en charge par le filet ci-dessous (modalité ≠ CENT_AU_SIGNING).
    if (params.oneShotCents > 0) {
      invoices.push({
        dateEmission: params.dateSignature,
        dateEcheance: echeance(params.dateSignature),
        type: "PONCTUELLE",
        sousTotalCents: params.oneShotCents,
        lines: params.lines
          .filter((l) => l.lineOneShot > 0)
          .map((l) => ({
            designation: l.nom,
            quantite: l.quantite,
            prixUnitaire: l.oneShotUnit,
            montantHT: centsToChf(l.lineOneShot),
            productId: l.productId,
          })),
      });
    }
    if (params.mensuelCents > 0) {
      for (let i = 0; i < 12; i++) {
        const dateEmission = addMonthsKeepEndOfMonth(params.dateDebut, i);
        const periodeFin = new Date(dateEmission);
        periodeFin.setMonth(periodeFin.getMonth() + 1);
        periodeFin.setDate(periodeFin.getDate() - 1);
        const monthLines: InvoiceLineDraft[] = params.lines
          .filter((l) => l.lineMensuel > 0)
          .map((l) => ({
            designation: `${params.libelleRecurrent?.trim() || l.nom} ${moisFacturationLabel(dateEmission)}`,
            quantite: l.quantite,
            prixUnitaire: l.mensuelUnit,
            montantHT: centsToChf(l.lineMensuel),
            productId: l.productId,
          }));
        const sous = applyPromo(i, params.mensuelCents, monthLines);
        invoices.push({
          dateEmission,
          dateEcheance: echeance(dateEmission),
          type: "MENSUALITE",
          periodeMoisDebut: dateEmission,
          periodeMoisFin: periodeFin,
          sousTotalCents: sous,
          lines: monthLines,
        });
      }
    }
  } else if (params.modalite === "MENSUEL") {
    // Tout en mensuel — LISSAGE :
    //   - oneShot étalé en 12 parts égales sur les 12 mois
    //   - mensuel récurrent ajouté à chaque mois
    //   - Mois 13+ (renouvellement) : SEUL le mensuel récurrent est dû
    //     (le setup est amorti sur l'année 1)
    //
    // Précision centimes : on calcule la part de setup par mois (entière)
    // et on attribue le reste (modulo 12) au DERNIER mois pour que la
    // somme des 12 factures égale exactement le total contrat.
    const setupParCents = Math.floor(params.oneShotCents / 12);
    const setupReste = params.oneShotCents - setupParCents * 12;
    // Par ligne, on calcule aussi la fraction mensuelle de setup
    const linesSetupParCents: Record<string, number> = {};
    const linesSetupReste: Record<string, number> = {};
    for (const l of params.lines) {
      const part = Math.floor(l.lineOneShot / 12);
      linesSetupParCents[l.productId ?? l.nom] = part;
      linesSetupReste[l.productId ?? l.nom] = l.lineOneShot - part * 12;
    }

    for (let i = 0; i < 12; i++) {
      const dateEmission = addMonthsKeepEndOfMonth(params.dateDebut, i);
      const periodeFin = new Date(dateEmission);
      periodeFin.setMonth(periodeFin.getMonth() + 1);
      periodeFin.setDate(periodeFin.getDate() - 1);

      const isLastMonth = i === 11;
      const lineMonth: InvoiceLineDraft[] = [];

      // Lignes mensuel récurrent
      for (const l of params.lines) {
        if (l.lineMensuel > 0) {
          lineMonth.push({
            designation: `${params.libelleRecurrent?.trim() || l.nom} ${moisFacturationLabel(dateEmission)}`,
            quantite: l.quantite,
            prixUnitaire: l.mensuelUnit,
            montantHT: centsToChf(l.lineMensuel),
            productId: l.productId ?? null,
          });
        }
      }
      // Lignes setup amorti (1/12 de l'one-shot — uniquement année 1)
      for (const l of params.lines) {
        if (l.lineOneShot > 0) {
          const key = l.productId ?? l.nom;
          const partCents =
            linesSetupParCents[key] + (isLastMonth ? linesSetupReste[key] : 0);
          if (partCents > 0) {
            lineMonth.unshift({
              designation: `${l.nom} - setup amorti ${i + 1}/12`,
              quantite: 1,
              prixUnitaire: centsToChf(partCents),
              montantHT: centsToChf(partCents),
              productId: l.productId ?? null,
            });
          }
        }
      }

      const monthCents =
        params.mensuelCents +
        setupParCents +
        (isLastMonth ? setupReste : 0);

      const sous = applyPromo(i, monthCents, lineMonth);
      invoices.push({
        dateEmission,
        dateEcheance: echeance(dateEmission),
        type: "MENSUALITE",
        periodeMoisDebut: dateEmission,
        periodeMoisFin: periodeFin,
        sousTotalCents: sous,
        lines: lineMonth,
      });
    }
  }

  // Regroupement « une seule ligne » : si le contrat a un libellé de facture
  // unique, chaque MENSUALITÉ est condensée en UNE ligne au montant du mois,
  // libellée « <libellé> pour le mois de … ». N'affecte pas les totaux.
  if (params.libelleFactureUnique && params.libelleFactureUnique.trim()) {
    const libelle = params.libelleFactureUnique.trim();
    for (const inv of invoices) {
      if (inv.type !== "MENSUALITE") continue;
      const montant = centsToChf(inv.sousTotalCents);
      inv.lines = [
        {
          designation: `${libelle} ${moisFacturationLabel(inv.dateEmission)}`,
          quantite: 1,
          prixUnitaire: montant,
          montantHT: montant,
          productId: inv.lines[0]?.productId ?? null,
        },
      ];
    }
  }

  return invoices;
}

function zodErrorToResult(err: import("zod").ZodError): ContractActionResult {
  const fieldErrors: Record<string, string> = {};
  for (const issue of err.issues) {
    const p = issue.path.join(".");
    if (p && !fieldErrors[p]) fieldErrors[p] = issue.message;
  }
  return { ok: false, error: "Formulaire invalide.", fieldErrors };
}

/**
 * Supprime une facture client.
 * RLS : admin OR commercial assigné au contrat.
 * Bloqué si statut = PAYEE (préservation comptable) — utiliser un avoir
 * à la place. Si tu veux quand même supprimer une payée, utilise l'UI admin
 * directe via DB (volontairement absent du CRM).
 */
export async function deleteClientInvoice(
  invoiceId: string,
): Promise<ContractActionResult> {
  const user = await requireUser();
  try {
    const inv = await prisma.clientInvoice.findUnique({
      where: { id: invoiceId },
      select: {
        id: true,
        statut: true,
        contractId: true,
        contract: { select: { assigneAId: true } },
        payments: { select: { id: true } },
      },
    });
    if (!inv) return { ok: false, error: "Facture introuvable." };
    if (user.role !== "ADMIN" && inv.contract.assigneAId !== user.id) {
      return { ok: false, error: "Accès refusé." };
    }
    if (inv.statut === "PAYEE" || inv.payments.length > 0) {
      return {
        ok: false,
        error:
          "Impossible de supprimer une facture payée. Créé un avoir si nécessaire.",
      };
    }
    await prisma.clientInvoice.delete({ where: { id: invoiceId } });
    revalidatePath("/factures-clients");
    revalidatePath(`/contrats/${inv.contractId}`);
    return { ok: true, contractId: inv.contractId };
  } catch (err) {
    return prismaErrorToResult(err);
  }
}

/**
 * Supprime complètement un contrat (uniquement avant signature client).
 * Bloqué si le contrat est ACTIF / SUSPENDU / RESILIE / EXPIRE → utiliser
 * resilierContract() à la place.
 * RLS : admin OR commercial assigné.
 */
export async function deleteContract(
  contractId: string,
): Promise<ContractActionResult> {
  const user = await requireUser();
  try {
    const c = await prisma.contract.findUnique({
      where: { id: contractId },
      select: {
        statut: true,
        assigneAId: true,
        prospectId: true,
        dealId: true,
        signatures: { select: { signeParClient: true } },
        clientInvoices: {
          select: { statut: true, payments: { select: { id: true } } },
        },
      },
    });
    if (!c) return { ok: false, error: "Contrat introuvable." };
    if (user.role !== "ADMIN" && c.assigneAId !== user.id) {
      return { ok: false, error: "Accès refusé." };
    }
    // Un contrat signé par le client reste ANNULABLE par l'ADMIN tant qu'il
    // n'est pas exécutoire (pas encore validé → statut ATTENTE_*). C'est un
    // refus/annulation avant activation. Sinon (actif, ou non-admin) → Résilier.
    const clientSigned = c.signatures.some((s) => s.signeParClient);
    const isPreActive =
      c.statut === "ATTENTE_SIGNATURE_CLIENT" ||
      c.statut === "ATTENTE_VALIDATION_ADMIN";
    if (clientSigned && !(user.role === "ADMIN" && isPreActive)) {
      return {
        ok: false,
        error:
          "Impossible de supprimer : contrat signé par le client. Utilise 'Résilier' (seul l'admin peut l'annuler avant validation).",
      };
    }
    // Bloque si une facture est déjà PAYEE
    const hasPayedInvoice = c.clientInvoices.some(
      (inv) => inv.statut === "PAYEE" || inv.payments.length > 0,
    );
    if (hasPayedInvoice) {
      return {
        ok: false,
        error: "Impossible de supprimer : au moins une facture est payée.",
      };
    }
    // Suppression en cascade : signatures + factures brouillons
    await prisma.$transaction(async (tx) => {
      await tx.signature.deleteMany({ where: { contractId } });
      await tx.clientInvoice.deleteMany({ where: { contractId } });
      // Annulation d'un contrat déjà signé par le client : on remet le deal et
      // le prospect dans le pipeline (ils avaient été passés en SIGNE lors de la
      // signature client), pour ne pas les laisser « signés » sans contrat.
      if (clientSigned) {
        if (c.dealId) {
          await tx.deal.update({
            where: { id: c.dealId },
            data: { stage: "PROPOSITION", probabilite: 50, closeReelLe: null },
          });
        }
        await tx.prospect.update({
          where: { id: c.prospectId },
          data: { statut: "PROPOSITION_ENVOYEE" },
        });
      }
      await tx.contract.delete({ where: { id: contractId } });
    });
    revalidatePath("/contrats");
    revalidatePath("/pipeline");
    revalidatePath(`/prospects/${c.prospectId}`);
    return { ok: true, contractId };
  } catch (err) {
    return prismaErrorToResult(err);
  }
}

/**
 * Validation finale par l'admin : passe un contrat de
 * ATTENTE_VALIDATION_ADMIN à ACTIF.
 *
 * Le contrat doit avoir été signé par le client au préalable
 * (statut = ATTENTE_VALIDATION_ADMIN).
 *
 * Réservé aux ADMIN.
 */
export async function validateContract(
  contractId: string,
): Promise<ContractActionResult> {
  const user = await requireUser();
  if (user.role !== "ADMIN") {
    return {
      ok: false,
      error: "Seul l'admin peut valider un contrat.",
    };
  }
  try {
    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      select: {
        id: true,
        statut: true,
        numero: true,
        modalitePaiement: true,
        dateSignature: true,
        dateDebut: true,
        dureeMois: true,
        devise: true,
        facturationReprendLe: true,
        libelleFactureUnique: true,
        libelleRecurrent: true,
        montantOneShot: true,
        montantMensuel: true,
        lignesMeta: true,
        products: {
          select: { id: true, nom: true, prixOneShot: true, prixMensuel: true },
        },
        clientInvoices: {
          select: { periodeMoisDebut: true, type: true, dateEmission: true },
        },
      },
    });
    if (!contract) return { ok: false, error: "Contrat introuvable." };
    if (contract.statut !== "ATTENTE_VALIDATION_ADMIN") {
      return {
        ok: false,
        error: `Le contrat ne peut pas être validé (statut actuel : ${contract.statut}). Il doit être en ATTENTE_VALIDATION_ADMIN.`,
      };
    }

    const billing = reconstructContractBilling(contract);
    let invoicesCreated = 0;
    await prisma.$transaction(async (tx) => {
      await tx.contract.update({
        where: { id: contractId },
        data: {
          statut: "ACTIF",
          valideParAdminId: user.id,
          valideALe: new Date(),
        },
      });
      // Génération des factures ÉCHUES à l'activation : le contrat est
      // désormais signé + validé, on peut facturer. One-shot (acompte / solde /
      // ponctuelle) + mensualité(s) échues jusqu'au mois courant. Les mois
      // suivants sont générés par le cron. Dédup interne → aucun doublon même
      // si l'activation est rejouée.
      invoicesCreated = await createDueInvoicesForContract(
        tx,
        contract,
        billing,
        {
          includeOneShot: true,
          floorMonth: null,
          cutoff: endOfMonth(new Date()),
        },
      );
    });

    // Son client apparaît dans la Production, prêt à être réglé.
    await productionApresActivation(contractId);
    revalidatePath("/planner/clients");
    revalidatePath("/contrats");
    revalidatePath(`/contrats/${contractId}`);
    revalidatePath("/pipeline");
    console.info(
      `[validateContract] ${user.name} valide ${contract.numero} → ACTIF (${invoicesCreated} facture(s) générée(s))`,
    );
    return { ok: true, contractId };
  } catch (err) {
    return prismaErrorToResult(err);
  }
}

/**
 * Change la devise (CHF / EUR) d'un contrat non encore signé par le client.
 * Admin ou commerciale assignée uniquement.
 */
export async function updateContractDevise(
  contractId: string,
  devise: string,
): Promise<ContractActionResult> {
  const user = await requireUser();
  const cur = devise.toUpperCase();
  if (cur !== "CHF" && cur !== "EUR") {
    return { ok: false, error: "Devise non supportée (CHF / EUR uniquement)." };
  }
  try {
    const contract = await prisma.contract.findUnique({
      where: { id: contractId },
      select: {
        assigneAId: true,
        signatures: { select: { dateSignatureClient: true } },
      },
    });
    if (!contract) return { ok: false, error: "Contrat introuvable." };
    if (user.role !== "ADMIN" && contract.assigneAId !== user.id) {
      return { ok: false, error: "Accès refusé." };
    }
    const signedByClient = contract.signatures.some(
      (s) => s.dateSignatureClient !== null,
    );
    if (signedByClient) {
      return {
        ok: false,
        error:
          "Impossible de modifier la devise : le contrat est déjà signé par le client.",
      };
    }
    await prisma.contract.update({
      where: { id: contractId },
      data: { devise: cur },
    });
    revalidatePath(`/contrats/${contractId}`);
    revalidatePath("/pipeline");
    return { ok: true, contractId };
  } catch (err) {
    return prismaErrorToResult(err);
  }
}

function prismaErrorToResult(err: unknown): ContractActionResult {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    console.error("[contract action] Prisma error", {
      code: err.code,
      message: err.message,
      meta: err.meta,
    });
    return {
      ok: false,
      error: `Erreur base de données (${err.code}). ${err.message.slice(0, 200)}`,
    };
  }
  if (err instanceof ForbiddenError) {
    return { ok: false, error: err.message };
  }
  console.error("[contract action] erreur inattendue", err);
  return { ok: false, error: "Erreur serveur inattendue." };
}

/**
 * Reconstruit les montants (en cents) et les lignes de facturation d'un
 * contrat. Depuis `lignesMeta` si présent (prix/offert/remise d'origine),
 * sinon repli sur les montants AUTORITAIRES du contrat (contrats anciens /
 * importés sans meta). Partagé par l'activation et le cron mensuel.
 */
function reconstructContractBilling(c: {
  montantOneShot: Prisma.Decimal | number;
  montantMensuel: Prisma.Decimal | number;
  lignesMeta: Prisma.JsonValue | null;
  /** Durée du contrat, pour borner l'échéancier de promo. Défaut sûr : 60. */
  dureeMois?: number;
  products: Array<{
    id: string;
    nom: string;
    prixOneShot: Prisma.Decimal | null;
    prixMensuel: Prisma.Decimal | null;
  }>;
}): {
  oneShotCents: number;
  mensuelCents: number;
  lines: Parameters<typeof buildClientInvoicesForContract>[0]["lines"];
  /** Rabais promo (cents) par mois, index 0 = 1er mois. [] = aucune promo. */
  promoScheduleCents: number[];
} {
  const meta = Array.isArray(c.lignesMeta)
    ? (c.lignesMeta as Array<Record<string, unknown>>)
    : [];
  const prodById = new Map(c.products.map((p) => [p.id, p]));
  let oneShotCents = 0;
  let mensuelCents = 0;
  const lines: Parameters<typeof buildClientInvoicesForContract>[0]["lines"] =
    [];
  const promoInputs: Parameters<typeof buildPromoScheduleCents>[0] = [];

  if (meta.length > 0) {
    // Chemin normal : reconstruction ligne par ligne depuis lignesMeta.
    for (const m of meta) {
      const prod = prodById.get(String(m.productId));
      if (!prod) continue;
      const baseOneShot = Number(
        m.prixOneShotOriginal ??
          (prod.prixOneShot ? Number(prod.prixOneShot) : 0),
      );
      const baseMensuel = Number(
        m.prixMensuelOriginal ??
          (prod.prixMensuel ? Number(prod.prixMensuel) : 0),
      );
      const remiseDureeMois = Number(m.remiseDureeMois ?? 0);
      const eff = effectiveUnitPrices(baseOneShot, baseMensuel, {
        offert: Boolean(m.offert),
        offertCible: (m.offertCible as never) ?? null,
        remiseType: (m.remiseType as never) ?? null,
        remiseValeur: Number(m.remiseValeur ?? 0),
        remiseCible: (m.remiseCible as never) ?? null,
        remiseDureeMois,
      });
      const qte = Number(m.quantite ?? 1);
      promoInputs.push({
        baseMensuel,
        quantite: qte,
        offert: Boolean(m.offert),
        remiseType: (m.remiseType as never) ?? undefined,
        remiseValeur: Number(m.remiseValeur ?? 0),
        remiseCible: (m.remiseCible as never) ?? undefined,
        remiseDureeMois,
      });
      const lineOneShot = chfToCents(eff.oneShot * qte);
      const lineMensuel = chfToCents(eff.mensuel * qte);
      oneShotCents += lineOneShot;
      mensuelCents += lineMensuel;
      lines.push({
        productId: String(m.productId),
        // Libellé personnalisé par ligne (lignesMeta.libelle) sinon nom du produit.
        nom:
          typeof m.libelle === "string" && m.libelle.trim()
            ? m.libelle.trim()
            : prod.nom,
        quantite: qte,
        oneShotUnit: eff.oneShot,
        mensuelUnit: eff.mensuel,
        lineOneShot,
        lineMensuel,
      });
    }
  } else {
    // Repli — contrats SANS lignesMeta (anciens / importés). On facture les
    // montants AUTORITAIRES du contrat via une ligne synthétique (désignation =
    // produits liés). Sans ce repli, ces contrats ne seraient jamais facturés.
    oneShotCents = chfToCents(Number(c.montantOneShot));
    mensuelCents = chfToCents(Number(c.montantMensuel));
    const designation = c.products.length
      ? c.products.map((prod) => prod.nom).join(" + ")
      : "Prestation mensuelle";
    lines.push({
      productId: c.products[0]?.id ?? "",
      nom: designation,
      quantite: 1,
      oneShotUnit: centsToChf(oneShotCents),
      mensuelUnit: centsToChf(mensuelCents),
      lineOneShot: oneShotCents,
      lineMensuel: mensuelCents,
    });
  }
  const promoScheduleCents = buildPromoScheduleCents(
    promoInputs,
    c.dureeMois ?? 60,
  );
  return { oneShotCents, mensuelCents, lines, promoScheduleCents };
}

/**
 * Crée en BROUILLON les factures ÉCHUES d'UN contrat qui n'existent pas encore.
 * Partagé par l'activation (validateContract → includeOneShot=true) et le cron
 * mensuel (generateDueClientInvoices → includeOneShot=false + plancher mois).
 *
 * Dédup stricte (jamais de doublon) : MENSUALITE par période (YYYY-MM),
 * one-shot par (type + date d'émission). Ne crée jamais au-delà de `cutoff`
 * (fin du mois courant) → jamais de factures d'avance.
 */
async function createDueInvoicesForContract(
  client: Prisma.TransactionClient,
  c: {
    id: string;
    modalitePaiement: string;
    dateSignature: Date;
    dateDebut: Date;
    dureeMois: number;
    devise: string;
    facturationReprendLe: Date | null;
    libelleFactureUnique?: string | null;
    libelleRecurrent?: string | null;
    clientInvoices: Array<{
      periodeMoisDebut: Date | null;
      type: string;
      dateEmission: Date;
    }>;
  },
  billing: {
    oneShotCents: number;
    mensuelCents: number;
    lines: Parameters<typeof buildClientInvoicesForContract>[0]["lines"];
    promoScheduleCents?: number[];
  },
  opts: { includeOneShot: boolean; floorMonth: Date | null; cutoff: Date },
): Promise<number> {
  const schedule = buildClientInvoicesForContract({
    modalite: c.modalitePaiement as never,
    dateSignature: c.dateSignature,
    dateDebut: c.dateDebut,
    dureeMois: c.dureeMois,
    oneShotCents: billing.oneShotCents,
    mensuelCents: billing.mensuelCents,
    lines: billing.lines,
    promoScheduleCents: billing.promoScheduleCents,
    libelleFactureUnique: c.libelleFactureUnique ?? null,
    libelleRecurrent: c.libelleRecurrent ?? null,
  });

  const existingPeriods = new Set(
    c.clientInvoices
      .filter((i) => i.periodeMoisDebut)
      .map((i) => moisKeyLocal(i.periodeMoisDebut!)),
  );
  const existingOneShot = new Set(
    c.clientInvoices
      .filter((i) => i.type !== "MENSUALITE")
      .map((i) => `${i.type}|${i.dateEmission.toISOString().slice(0, 10)}`),
  );

  // Pause de facturation : si le mois courant (floorMonth) est AVANT le mois de
  // reprise, on ne crée AUCUNE mensualité pour ce contrat (ni via le planning,
  // ni via le filet renouvellement). Comparaison par clé de mois locale pour
  // éviter le piège fuseau/DST au mois de reprise. N'affecte que le cron
  // (floorMonth défini) ; les one-shots ne sont pas concernés.
  const facturationEnPause = !!(
    opts.floorMonth &&
    c.facturationReprendLe &&
    moisKeyLocal(opts.floorMonth) < moisKeyLocal(c.facturationReprendLe)
  );

  let created = 0;
  for (const inv of schedule) {
    if (inv.dateEmission > opts.cutoff) continue; // jamais d'avance
    if (inv.type === "MENSUALITE") {
      if (facturationEnPause) continue; // forfait en pause ce mois-ci
      if (opts.floorMonth && inv.dateEmission < opts.floorMonth) continue;
      const key = moisKeyLocal(inv.periodeMoisDebut ?? inv.dateEmission);
      if (existingPeriods.has(key)) continue; // déjà générée ce mois
      existingPeriods.add(key);
    } else {
      if (!opts.includeOneShot) continue; // one-shot créé à l'activation
      const key = `${inv.type}|${inv.dateEmission.toISOString().slice(0, 10)}`;
      if (existingOneShot.has(key)) continue; // acompte/solde déjà émis
      existingOneShot.add(key);
    }

    const annee = inv.dateEmission.getFullYear();
    const counter = await client.counter.upsert({
      where: { scope_year: { scope: "client_invoice", year: annee } },
      create: { scope: "client_invoice", year: annee, value: 1 },
      update: { value: { increment: 1 } },
    });
    const facNumero = `${PREFIX_FACTURE_CLIENT}-${annee}-${String(counter.value).padStart(4, "0")}`;

    await client.clientInvoice.create({
      data: {
        contractId: c.id,
        numero: facNumero,
        dateEmission: inv.dateEmission,
        dateEcheance: inv.dateEcheance,
        type: inv.type,
        // Normalise la période au 1er du mois LOCAL, stocké en UTC-minuit
        // (évite les dates décalées type 2026-06-30T23:00Z pour "juillet").
        periodeMoisDebut: inv.periodeMoisDebut
          ? firstOfMonthUTC(inv.periodeMoisDebut)
          : null,
        periodeMoisFin: inv.periodeMoisFin ?? null,
        devise: c.devise ?? "CHF",
        sousTotal: centsToChf(inv.sousTotalCents),
        totalTVA: 0,
        total: centsToChf(inv.sousTotalCents),
        statut: "BROUILLON",
        lignes: {
          create: inv.lines.map((l, idx) => ({
            designation: l.designation,
            quantite: l.quantite,
            prixUnitaire: l.prixUnitaire,
            montantHT: l.montantHT,
            tauxTVA: 0,
            ordre: idx,
            productId: l.productId || null,
          })),
        },
      },
    });
    created++;
  }

  // ── Filet RENOUVELLEMENT ──────────────────────────────────────────────────
  // Les contrats auto-renouvelés dépassent leur planning initial de 12 mois :
  // le `schedule` (ancré sur dateDebut, 12 mois) ne couvre alors PAS le mois
  // courant. Si le contrat est actif ce mois-ci et qu'AUCUNE mensualité du mois
  // courant n'existe (ni générée ci-dessus, ni déjà en base), on crée la
  // mensualité RÉCURRENTE seule (sans setup — amorti en année 1). Ne s'exécute
  // qu'en mode cron mensuel (floorMonth défini), pas à l'activation.
  if (
    opts.floorMonth &&
    billing.mensuelCents > 0 &&
    !facturationEnPause && // forfait en pause → pas de mensualité de renouvellement
    // Exclut UNIQUEMENT le 100%-à-la-signature (mensuel facturé d'avance dans la
    // ponctuelle). MENSUEL et 50/50 ont un récurrent facturé mois par mois, qui
    // doit continuer au renouvellement (ex. forfait site 29.90 après un site
    // payé en 50/50).
    c.modalitePaiement !== "CENT_AU_SIGNING"
  ) {
    const curKey = moisKeyLocal(opts.floorMonth);
    if (!existingPeriods.has(curKey)) {
      const emission = firstOfMonthUTC(opts.floorMonth);
      const echeance = new Date(emission);
      echeance.setDate(echeance.getDate() + FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT);
      const periodeFin = new Date(
        Date.UTC(emission.getUTCFullYear(), emission.getUTCMonth() + 1, 0),
      );
      const lignes = billing.lines
        .filter((l) => l.lineMensuel > 0)
        .map((l, idx) => ({
          designation: `${l.nom} ${moisFacturationLabel(emission)}`,
          quantite: l.quantite,
          prixUnitaire: l.mensuelUnit,
          montantHT: centsToChf(l.lineMensuel),
          tauxTVA: 0,
          ordre: idx,
          productId: l.productId || null,
        }));
      const annee = emission.getUTCFullYear();
      const counter = await client.counter.upsert({
        where: { scope_year: { scope: "client_invoice", year: annee } },
        create: { scope: "client_invoice", year: annee, value: 1 },
        update: { value: { increment: 1 } },
      });
      const facNumero = `${PREFIX_FACTURE_CLIENT}-${annee}-${String(counter.value).padStart(4, "0")}`;
      await client.clientInvoice.create({
        data: {
          contractId: c.id,
          numero: facNumero,
          dateEmission: emission,
          dateEcheance: echeance,
          type: "MENSUALITE",
          periodeMoisDebut: emission,
          periodeMoisFin: periodeFin,
          devise: c.devise ?? "CHF",
          sousTotal: centsToChf(billing.mensuelCents),
          totalTVA: 0,
          total: centsToChf(billing.mensuelCents),
          statut: "BROUILLON",
          lignes: { create: lignes },
        },
      });
      existingPeriods.add(curKey);
      created++;
    }
  }

  return created;
}

/**
 * Générateur MENSUEL des factures clients (appelé par le cron nocturne).
 *
 * Pour chaque contrat ACTIF, rejoue EXACTEMENT le même calcul que la création
 * (buildClientInvoicesForContract, params reconstruits depuis lignesMeta), et
 * crée en BROUILLON les mensualités ÉCHUES qui manquent (dateEmission ≤ fin du
 * mois courant), sans jamais dépasser le mois courant ni créer de doublon
 * (dédup par période mois). Idempotent : peut tourner chaque nuit sans risque.
 *
 * Résultat : une facture par mois par contrat, générée au fil de l'eau — plus
 * jamais 12 mois d'avance.
 */
export async function generateDueClientInvoices(): Promise<{
  ok: boolean;
  created: number;
  error?: string;
}> {
  // Lot financier : réservé au cron nocturne (contexte posé par /api/cron) ou
  // à un admin. Un commercial connecté ne peut pas déclencher la génération
  // globale des factures via un appel direct de cette Server Action.
  if (!isCronContext()) await requireAdmin();
  try {
    const now = new Date();
    const cutoff = endOfMonth(now);
    // Plancher = 1er du mois courant : on ne génère QUE le mois courant (pas de
    // backfill des mois passés — évite de recréer d'anciennes factures).
    const floorMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const contracts = await prisma.contract.findMany({
      // Les contrats à jour fixe (facturationJourMois) sont facturés
      // EXCLUSIVEMENT par generateAnticipatedInvoices (sur le jour configuré) :
      // on les exclut ici pour que le filet ne crée pas le mois courant avant
      // ce jour-là. Les contrats à facturation périodique groupée
      // (facturationPeriodiciteMois, ex. bimestrielle) sont facturés
      // EXCLUSIVEMENT par generateGroupedPeriodicInvoices : on les exclut aussi
      // pour que le filet ne crée pas de mensualités mois par mois.
      where: {
        statut: "ACTIF",
        facturationJourMois: null,
        facturationPeriodiciteMois: null,
        facturationCycleJour: null,
      },
      select: {
        id: true,
        modalitePaiement: true,
        dateSignature: true,
        dateDebut: true,
        dureeMois: true,
        devise: true,
        facturationReprendLe: true,
        libelleFactureUnique: true,
        libelleRecurrent: true,
        montantOneShot: true,
        montantMensuel: true,
        lignesMeta: true,
        products: {
          select: { id: true, nom: true, prixOneShot: true, prixMensuel: true },
        },
        clientInvoices: {
          select: { periodeMoisDebut: true, type: true, dateEmission: true },
        },
      },
    });

    let created = 0;
    for (const c of contracts) {
      const billing = reconstructContractBilling(c);
      if (billing.mensuelCents === 0) continue; // pas de récurrent → rien
      created += await prisma.$transaction((tx) =>
        createDueInvoicesForContract(tx, c, billing, {
          includeOneShot: false, // one-shot créé à l'activation, pas ici
          floorMonth, // mois courant uniquement (pas de backfill)
          cutoff,
        }),
      );
    }

    // ── Renouvellements ANNUELS ─────────────────────────────────────────────
    // Contrats payés en une fois par an (montantOneShot, ex. Coiffure 1800/an,
    // CENT_AU_SIGNING donc exclus du renouvellement mensuel). Quand le mois
    // courant atteint le mois de renouvellement, on crée une PONCTUELLE de
    // montantOneShot puis on avance renouvellementAnnuelLe de +12 mois
    // (l'avancement fait la dédup : un 2e passage le même mois voit la date
    // désormais dans le futur → skip). Comparaison par clé de mois locale.
    const MOIS_FR = [
      "janvier", "février", "mars", "avril", "mai", "juin",
      "juillet", "août", "septembre", "octobre", "novembre", "décembre",
    ];
    const annualContracts = await prisma.contract.findMany({
      where: { statut: "ACTIF", renouvellementAnnuelLe: { not: null } },
      select: {
        id: true,
        devise: true,
        montantOneShot: true,
        renouvellementAnnuelLe: true,
      },
    });
    for (const c of annualContracts) {
      const due = c.renouvellementAnnuelLe!;
      if (moisKeyLocal(due) > moisKeyLocal(floorMonth)) continue; // pas encore
      const montant = Number(c.montantOneShot);
      if (montant <= 0) continue;
      created += await prisma.$transaction(async (tx) => {
        // Émission au JOUR EXACT du renouvellement annuel (ex. 15 octobre),
        // pas au 1er du mois : certaines dates d'anniversaire sont contractuelles
        // (ex. Créer Ma Société, tous les 15 octobre). Le dédup reste mensuel
        // (moisKeyLocal) + avancement +12 mois, donc insensible au jour.
        const emission = new Date(
          Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()),
        );
        const echeance = new Date(emission);
        echeance.setDate(echeance.getDate() + FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT);
        const periodeFin = new Date(
          Date.UTC(emission.getUTCFullYear() + 1, emission.getUTCMonth(), 0),
        );
        const debutLbl = `${MOIS_FR[emission.getUTCMonth()]} ${emission.getUTCFullYear()}`;
        const finLbl = `${MOIS_FR[periodeFin.getUTCMonth()]} ${periodeFin.getUTCFullYear()}`;
        const annee = emission.getUTCFullYear();
        const counter = await tx.counter.upsert({
          where: { scope_year: { scope: "client_invoice", year: annee } },
          create: { scope: "client_invoice", year: annee, value: 1 },
          update: { value: { increment: 1 } },
        });
        const facNumero = `${PREFIX_FACTURE_CLIENT}-${annee}-${String(counter.value).padStart(4, "0")}`;
        await tx.clientInvoice.create({
          data: {
            contractId: c.id,
            numero: facNumero,
            dateEmission: emission,
            dateEcheance: echeance,
            type: "PONCTUELLE",
            periodeMoisDebut: emission,
            periodeMoisFin: periodeFin,
            devise: c.devise ?? "CHF",
            sousTotal: montant,
            totalTVA: 0,
            total: montant,
            statut: "BROUILLON",
            lignes: {
              create: [
                {
                  designation: `Forfait annuel - renouvellement (${debutLbl} à ${finLbl})`,
                  quantite: 1,
                  prixUnitaire: montant,
                  montantHT: montant,
                  tauxTVA: 0,
                  ordre: 0,
                },
              ],
            },
          },
        });
        const next = new Date(due);
        next.setFullYear(next.getFullYear() + 1);
        await tx.contract.update({
          where: { id: c.id },
          data: { renouvellementAnnuelLe: next },
        });
        return 1;
      });
    }
    return { ok: true, created };
  } catch (e) {
    console.error("[generateDueClientInvoices]", e);
    return {
      ok: false,
      created: 0,
      error: e instanceof Error ? e.message : "Erreur",
    };
  }
}

/**
 * Générateur des factures ANTICIPÉES (facturation d'avance).
 *
 * Pour chaque contrat ACTIF ayant `facturationJourMois`, dès que le jour du
 * mois courant atteint cette valeur, crée EN BROUILLON la mensualité du MOIS
 * SUIVANT (le client paie d'avance). Émise le jour configuré, échéance +30j,
 * période = mois suivant. Dédup par période (idempotent : tourne chaque nuit
 * sans risque, et la passe mensuelle normale ne recréera pas ce mois-là car
 * il existe déjà). Respecte la pause de facturation.
 */
export async function generateAnticipatedInvoices(): Promise<{
  ok: boolean;
  created: number;
  error?: string;
}> {
  if (!isCronContext()) await requireAdmin();
  try {
    const now = new Date();
    const day = now.getUTCDate();
    const contracts = await prisma.contract.findMany({
      where: {
        statut: "ACTIF",
        facturationJourMois: { not: null },
        // Les contrats à facturation périodique groupée ou à cycle décalé ont
        // leur propre générateur : jamais ici.
        facturationPeriodiciteMois: null,
        facturationCycleJour: null,
      },
      select: {
        id: true,
        modalitePaiement: true,
        dateSignature: true,
        dateDebut: true,
        dureeMois: true,
        devise: true,
        facturationReprendLe: true,
        facturationJourMois: true,
        facturationAnticipee: true,
        montantOneShot: true,
        montantMensuel: true,
        lignesMeta: true,
        products: {
          select: { id: true, nom: true, prixOneShot: true, prixMensuel: true },
        },
        clientInvoices: { select: { periodeMoisDebut: true } },
      },
    });

    let created = 0;
    for (const c of contracts) {
      const jour = c.facturationJourMois ?? 0;
      if (jour < 1 || day < jour) continue; // le jour de facturation n'est pas encore atteint

      const billing = reconstructContractBilling(c);
      if (billing.mensuelCents === 0) continue;

      // Mois cible = mois SUIVANT (facturation d'avance) ou mois EN COURS
      // (facturationAnticipee = false), 1er UTC.
      const target = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth() + (c.facturationAnticipee ? 1 : 0),
          1,
        ),
      );
      const targetKey = moisKeyLocal(target);

      // Pause de facturation couvrant le mois cible → on saute.
      if (
        c.facturationReprendLe &&
        targetKey < moisKeyLocal(c.facturationReprendLe)
      ) {
        continue;
      }
      // Dédup : mensualité du mois cible déjà présente.
      const exists = c.clientInvoices.some(
        (i) => i.periodeMoisDebut && moisKeyLocal(i.periodeMoisDebut) === targetKey,
      );
      if (exists) continue;

      created += await prisma.$transaction(async (tx) => {
        // Émission = le jour de facturation du mois courant (ex. 20.09).
        const emission = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), jour),
        );
        const echeance = new Date(emission);
        echeance.setUTCDate(
          echeance.getUTCDate() + FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT,
        );
        const periodeFin = new Date(
          Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
        );
        const lignes = billing.lines
          .filter((l) => l.lineMensuel > 0)
          .map((l, idx) => ({
            designation: `${l.nom} ${moisFacturationLabel(target)}`,
            quantite: l.quantite,
            prixUnitaire: l.mensuelUnit,
            montantHT: centsToChf(l.lineMensuel),
            tauxTVA: 0,
            ordre: idx,
            productId: l.productId || null,
          }));
        const annee = emission.getUTCFullYear();
        const counter = await tx.counter.upsert({
          where: { scope_year: { scope: "client_invoice", year: annee } },
          create: { scope: "client_invoice", year: annee, value: 1 },
          update: { value: { increment: 1 } },
        });
        const facNumero = `${PREFIX_FACTURE_CLIENT}-${annee}-${String(counter.value).padStart(4, "0")}`;
        await tx.clientInvoice.create({
          data: {
            contractId: c.id,
            numero: facNumero,
            dateEmission: emission,
            dateEcheance: echeance,
            type: "MENSUALITE",
            periodeMoisDebut: target,
            periodeMoisFin: periodeFin,
            devise: c.devise ?? "CHF",
            sousTotal: centsToChf(billing.mensuelCents),
            totalTVA: 0,
            total: centsToChf(billing.mensuelCents),
            statut: "BROUILLON",
            lignes: { create: lignes },
          },
        });
        return 1;
      });
    }
    return { ok: true, created };
  } catch (e) {
    console.error("[generateAnticipatedInvoices]", e);
    return {
      ok: false,
      created: 0,
      error: e instanceof Error ? e.message : "Erreur",
    };
  }
}

/**
 * Générateur des factures PÉRIODIQUES GROUPÉES (ex. bimestrielle, trimestrielle).
 *
 * Pour chaque contrat ACTIF ayant `facturationPeriodiciteMois = n` (≥ 2), on
 * facture UNE fois tous les n mois une facture couvrant n mois =
 * `montantMensuel × n`. Les mois-frontières sont calés sur `dateDebut` :
 * on facture quand (mois écoulés depuis dateDebut) est un multiple de n.
 * Période = [mois courant, mois courant + n − 1]. Émise le 1er du mois,
 * échéance +30 j. Dédup par mois de début de période (idempotent : un 2e
 * passage le même mois voit la facture déjà présente → skip). Respecte la
 * pause de facturation (`facturationReprendLe`). Ces contrats sont exclus des
 * deux générateurs mensuels, donc aucune mensualité mois par mois n'est créée.
 */
export async function generateGroupedPeriodicInvoices(): Promise<{
  ok: boolean;
  created: number;
  error?: string;
}> {
  if (!isCronContext()) await requireAdmin();
  const MOIS_FR = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
  ];
  try {
    const now = new Date();
    const floorMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const contracts = await prisma.contract.findMany({
      where: { statut: "ACTIF", facturationPeriodiciteMois: { not: null } },
      select: {
        id: true,
        dateDebut: true,
        dureeMois: true,
        reconductible: true,
        devise: true,
        facturationReprendLe: true,
        facturationPeriodiciteMois: true,
        libelleFactureUnique: true,
        montantOneShot: true,
        montantMensuel: true,
        lignesMeta: true,
        products: {
          select: { id: true, nom: true, prixOneShot: true, prixMensuel: true },
        },
        clientInvoices: { select: { periodeMoisDebut: true } },
      },
    });

    let created = 0;
    for (const c of contracts) {
      const n = c.facturationPeriodiciteMois ?? 1;
      if (n < 2) continue; // 1 (ou null) = mensuel normal, pas ici

      const billing = reconstructContractBilling(c);
      if (billing.mensuelCents === 0) continue; // pas de récurrent → rien

      // Mois écoulés depuis le début (composants locaux, cohérent avec le reste
      // du moteur ; le cron tourne en UTC sur Vercel → local == UTC).
      const monthsSinceStart =
        (floorMonth.getFullYear() - c.dateDebut.getFullYear()) * 12 +
        (floorMonth.getMonth() - c.dateDebut.getMonth());
      if (monthsSinceStart < 0) continue; // pas encore commencé
      if (monthsSinceStart % n !== 0) continue; // pas un mois-frontière
      // Contrat non reconduit : rien au-delà de sa durée ferme (ex. LaPochette,
      // 6 mois août 2026 - janvier 2027, pas de renouvellement).
      if (c.reconductible === false && monthsSinceStart >= c.dureeMois) continue;

      const periodStart = firstOfMonthUTC(floorMonth);
      const periodeFin = new Date(
        Date.UTC(periodStart.getUTCFullYear(), periodStart.getUTCMonth() + n, 0),
      );
      const targetKey = moisKeyLocal(periodStart);

      // Pause de facturation couvrant le mois courant → on saute.
      if (
        c.facturationReprendLe &&
        moisKeyLocal(floorMonth) < moisKeyLocal(c.facturationReprendLe)
      ) {
        continue;
      }
      // Dédup : facture de cette période déjà présente.
      const exists = c.clientInvoices.some(
        (i) => i.periodeMoisDebut && moisKeyLocal(i.periodeMoisDebut) === targetKey,
      );
      if (exists) continue;

      // Libellé de période (ex. « novembre à décembre 2026 »).
      const finMois = new Date(
        Date.UTC(periodStart.getUTCFullYear(), periodStart.getUTCMonth() + n - 1, 1),
      );
      const periodeLabel =
        finMois.getUTCFullYear() === periodStart.getUTCFullYear()
          ? `${MOIS_FR[periodStart.getUTCMonth()]} à ${MOIS_FR[finMois.getUTCMonth()]} ${finMois.getUTCFullYear()}`
          : `${MOIS_FR[periodStart.getUTCMonth()]} ${periodStart.getUTCFullYear()} à ${MOIS_FR[finMois.getUTCMonth()]} ${finMois.getUTCFullYear()}`;

      created += await prisma.$transaction(async (tx) => {
        const emission = periodStart;
        const echeance = new Date(emission);
        echeance.setUTCDate(
          echeance.getUTCDate() + FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT,
        );
        const libelleUnique = c.libelleFactureUnique?.trim();
        const lignes = libelleUnique
          ? // Libellé unique par contrat : UNE ligne « <libellé> - <période> (n mois) »
            [
              {
                designation: `${libelleUnique} - ${periodeLabel} (${n} mois)`,
                quantite: n,
                prixUnitaire: centsToChf(billing.mensuelCents),
                montantHT: centsToChf(billing.mensuelCents * n),
                tauxTVA: 0,
                ordre: 0,
                productId: billing.lines[0]?.productId || null,
              },
            ]
          : billing.lines
              .filter((l) => l.lineMensuel > 0)
              .map((l, idx) => ({
                designation: `${l.nom} - ${periodeLabel} (${n} mois)`,
                quantite: n,
                prixUnitaire: centsToChf(l.lineMensuel),
                montantHT: centsToChf(l.lineMensuel * n),
                tauxTVA: 0,
                ordre: idx,
                productId: l.productId || null,
              }));
        let totalCents = billing.mensuelCents * n;
        // Promo (remise récurrente bornée) : déduire le rabais des mois couverts
        // par cette période groupée (index = mois depuis le début).
        let promoCouvert = 0;
        for (let k = 0; k < n; k++) {
          promoCouvert += billing.promoScheduleCents[monthsSinceStart + k] ?? 0;
        }
        promoCouvert = Math.min(promoCouvert, totalCents);
        if (promoCouvert > 0) {
          lignes.push({
            designation: "Remise promotionnelle",
            quantite: 1,
            prixUnitaire: -centsToChf(promoCouvert),
            montantHT: -centsToChf(promoCouvert),
            tauxTVA: 0,
            ordre: lignes.length,
            productId: null,
          });
          totalCents -= promoCouvert;
        }
        const annee = emission.getUTCFullYear();
        const counter = await tx.counter.upsert({
          where: { scope_year: { scope: "client_invoice", year: annee } },
          create: { scope: "client_invoice", year: annee, value: 1 },
          update: { value: { increment: 1 } },
        });
        const facNumero = `${PREFIX_FACTURE_CLIENT}-${annee}-${String(counter.value).padStart(4, "0")}`;
        await tx.clientInvoice.create({
          data: {
            contractId: c.id,
            numero: facNumero,
            dateEmission: emission,
            dateEcheance: echeance,
            type: "MENSUALITE",
            periodeMoisDebut: periodStart,
            periodeMoisFin: periodeFin,
            devise: c.devise ?? "CHF",
            sousTotal: centsToChf(totalCents),
            totalTVA: 0,
            total: centsToChf(totalCents),
            statut: "BROUILLON",
            lignes: { create: lignes },
          },
        });
        return 1;
      });
    }
    return { ok: true, created };
  } catch (e) {
    console.error("[generateGroupedPeriodicInvoices]", e);
    return {
      ok: false,
      created: 0,
      error: e instanceof Error ? e.message : "Erreur",
    };
  }
}

/**
 * Générateur des factures à CYCLE DÉCALÉ « du N au N » (ex. Roch SA, le 15).
 *
 * Pour chaque contrat ACTIF ayant `facturationCycleJour = N`, dès que le jour du
 * mois atteint N, crée EN BROUILLON la facture du cycle qui démarre le N du mois
 * courant et court jusqu'au N du mois suivant (montant = montantMensuel). Émise
 * le N, échéance +30 j. Libellé « <produit> - du N <mois> au N <mois+1> <année> »
 * (ou le libellé unique du contrat s'il est défini). Dédup par date de début de
 * cycle (idempotent). Respecte la pause de facturation. Ces contrats sont exclus
 * des générateurs mensuels.
 */
export async function generateCycleInvoices(): Promise<{
  ok: boolean;
  created: number;
  error?: string;
}> {
  if (!isCronContext()) await requireAdmin();
  const MOIS_FR = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
  ];
  try {
    const now = new Date();
    const day = now.getUTCDate();
    const contracts = await prisma.contract.findMany({
      where: { statut: "ACTIF", facturationCycleJour: { not: null } },
      select: {
        id: true,
        dateDebut: true,
        devise: true,
        facturationReprendLe: true,
        facturationCycleJour: true,
        libelleFactureUnique: true,
        montantOneShot: true,
        montantMensuel: true,
        lignesMeta: true,
        products: {
          select: { id: true, nom: true, prixOneShot: true, prixMensuel: true },
        },
        clientInvoices: { select: { periodeMoisDebut: true } },
      },
    });

    let created = 0;
    for (const c of contracts) {
      const N = c.facturationCycleJour ?? 15;
      if (N < 1 || day < N) continue; // cycle du mois courant pas encore commencé

      const billing = reconstructContractBilling(c);
      if (billing.mensuelCents === 0) continue;

      const cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), N));
      const cycleEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, N));

      // Pause de facturation couvrant le mois de début de cycle → on saute.
      if (
        c.facturationReprendLe &&
        moisKeyLocal(cycleStart) < moisKeyLocal(c.facturationReprendLe)
      ) {
        continue;
      }
      // Dédup : facture de ce cycle (même date de début) déjà présente.
      const startKey = cycleStart.toISOString().slice(0, 10);
      const exists = c.clientInvoices.some(
        (i) => i.periodeMoisDebut && i.periodeMoisDebut.toISOString().slice(0, 10) === startKey,
      );
      if (exists) continue;

      const sameYear = cycleStart.getUTCFullYear() === cycleEnd.getUTCFullYear();
      const label = sameYear
        ? `du ${N} ${MOIS_FR[cycleStart.getUTCMonth()]} au ${N} ${MOIS_FR[cycleEnd.getUTCMonth()]} ${cycleEnd.getUTCFullYear()}`
        : `du ${N} ${MOIS_FR[cycleStart.getUTCMonth()]} ${cycleStart.getUTCFullYear()} au ${N} ${MOIS_FR[cycleEnd.getUTCMonth()]} ${cycleEnd.getUTCFullYear()}`;

      created += await prisma.$transaction(async (tx) => {
        const emission = cycleStart;
        const echeance = new Date(emission);
        echeance.setUTCDate(echeance.getUTCDate() + FACTURE_CLIENT_ECHEANCE_JOURS_DEFAULT);

        const libelleUnique = c.libelleFactureUnique?.trim();
        const lignes = libelleUnique
          ? [
              {
                designation: `${libelleUnique} - ${label}`,
                quantite: 1,
                prixUnitaire: centsToChf(billing.mensuelCents),
                montantHT: centsToChf(billing.mensuelCents),
                tauxTVA: 0,
                ordre: 0,
                productId: billing.lines[0]?.productId || null,
              },
            ]
          : billing.lines
              .filter((l) => l.lineMensuel > 0)
              .map((l, idx) => ({
                designation: `${l.nom} - ${label}`,
                quantite: l.quantite,
                prixUnitaire: l.mensuelUnit,
                montantHT: centsToChf(l.lineMensuel),
                tauxTVA: 0,
                ordre: idx,
                productId: l.productId || null,
              }));

        const annee = emission.getUTCFullYear();
        const counter = await tx.counter.upsert({
          where: { scope_year: { scope: "client_invoice", year: annee } },
          create: { scope: "client_invoice", year: annee, value: 1 },
          update: { value: { increment: 1 } },
        });
        const facNumero = `${PREFIX_FACTURE_CLIENT}-${annee}-${String(counter.value).padStart(4, "0")}`;
        await tx.clientInvoice.create({
          data: {
            contractId: c.id,
            numero: facNumero,
            dateEmission: emission,
            dateEcheance: echeance,
            type: "MENSUALITE",
            periodeMoisDebut: cycleStart,
            periodeMoisFin: cycleEnd,
            devise: c.devise ?? "CHF",
            sousTotal: centsToChf(billing.mensuelCents),
            totalTVA: 0,
            total: centsToChf(billing.mensuelCents),
            statut: "BROUILLON",
            lignes: { create: lignes },
          },
        });
        return 1;
      });
    }
    return { ok: true, created };
  } catch (e) {
    console.error("[generateCycleInvoices]", e);
    return {
      ok: false,
      created: 0,
      error: e instanceof Error ? e.message : "Erreur",
    };
  }
}
