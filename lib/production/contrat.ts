/**
 * Un contrat devient actif : son client apparaît dans la Production, dans
 * « Autres clients », relié à sa fiche du CRM et prêt à être adapté.
 *
 * Ne crée jamais de doublon : un client déjà relié est laissé tel quel
 * (restauré s'il était archivé), un client du même nom sans fiche est relié.
 * Rien ne se publie et aucun mail ne part : aucun compte n'est connecté ici.
 */
import "server-only";

import { prisma } from "@/lib/db";
import { servicesOf } from "@/lib/portal-contract";
import { auth } from "@planner/auth-crm";
import { prisma as planner } from "@planner/lib/db";
import { ajouterCanal, creerMarque, desarchiverMarque } from "@planner/lib/marques";
import { adresseCourte, normaliserAdresseWeb } from "@planner/lib/marques/regles";
import type { ActeurUtilisateur } from "@planner/lib/permissions";

import { aRelier, nomProduction, notesDuContrat, suitLeSite } from "./regles-contrat";

export type ResultatProduction = { ok: true; marqueId: string; nouveau: boolean } | { ok: false; erreur: string };

export async function creerProductionDuContrat(contractId: string): Promise<ResultatProduction> {
  const contrat = await prisma.contract.findUnique({
    where: { id: contractId },
    select: {
      numero: true, dateDebut: true, dureeMois: true, lignesMeta: true, prospectId: true,
      prospect: { select: { raisonSociale: true, ville: true, siteWeb: true } },
      products: { select: { id: true, nom: true, type: true, categorie: true } },
    },
  });
  if (!contrat?.prospect) return { ok: false, erreur: "Contrat introuvable." };

  const session = await auth();
  const compte = session
    ? await planner.user.findUnique({ where: { id: session.user.id }, select: { id: true, nom: true, role: true, toutesLesMarques: true } })
    : null;
  if (!compte) return { ok: false, erreur: "Ton compte n'a pas accès à la Production." };
  const acteur: ActeurUtilisateur = { type: "utilisateur", ...compte };

  const existants = await planner.marque.findMany({ select: { id: true, nom: true, crmProspectId: true, archive: true } });
  const relies = existants.filter((m) => m.crmProspectId === contrat.prospectId);
  if (relies.length > 0) {
    const actif = relies.find((m) => !m.archive);
    if (!actif) await desarchiverMarque(acteur, relies[0]!.id);
    return { ok: true, marqueId: (actif ?? relies[0]!).id, nouveau: false };
  }

  const { raisonSociale, ville, siteWeb } = contrat.prospect;
  const jumeau = aRelier(raisonSociale, existants);
  if (jumeau) {
    await planner.marque.update({ where: { id: jumeau.id }, data: { crmProspectId: contrat.prospectId } });
    return { ok: true, marqueId: jumeau.id, nouveau: false };
  }

  const categories = contrat.products.map((p) => p.categorie as string);
  const site = normaliserAdresseWeb(siteWeb) ?? null;
  const marque = await creerMarque(acteur, {
    nom: nomProduction(raisonSociale, ville, contrat.numero, existants),
    groupe: null,
    siteWeb: site,
    // Rien ne part sans l'accord du client tant que personne n'en décide autrement.
    validationRequise: true,
    notes: notesDuContrat({
      numero: contrat.numero,
      dateDebut: contrat.dateDebut,
      dureeMois: contrat.dureeMois,
      services: servicesOf({ lignesMeta: contrat.lignesMeta, products: contrat.products, derniereFactureLignes: [] }),
      categories,
    }),
  });
  await planner.marque.update({ where: { id: marque.id }, data: { crmProspectId: contrat.prospectId } });
  if (site && suitLeSite(categories)) {
    // Le client existe déjà : un site refusé s'ajoute à la main, il n'annule rien.
    await ajouterCanal(acteur, marque.id, { reseau: "SITE_WEB", libelle: adresseCourte(site).slice(0, 80), urlPublique: site }).catch((e) =>
      console.error("[production du contrat : site]", e),
    );
  }
  return { ok: true, marqueId: marque.id, nouveau: true };
}

/**
 * À appeler une fois le contrat actif. Un incident côté Production ne doit
 * jamais faire échouer la validation : la fiche entreprise propose alors le
 * bouton « Créer son espace Production ».
 */
export async function productionApresActivation(contractId: string): Promise<void> {
  try {
    const r = await creerProductionDuContrat(contractId);
    if (!r.ok) console.error("[production du contrat]", contractId, r.erreur);
  } catch (e) {
    console.error("[production du contrat]", contractId, e);
  }
}
