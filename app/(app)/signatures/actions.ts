"use server";

import { randomBytes } from "node:crypto";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";
import { productionApresActivation } from "@/lib/production/contrat";
import { SIGNATURE_EXPIRATION_JOURS_DEFAULT } from "@/lib/constants";
import { requireUser } from "@/lib/session";

export interface SignatureActionResult {
  ok: boolean;
  signatureId?: string;
  lienSignature?: string;
  error?: string;
}

/**
 * Crée une demande de signature pour un contrat.
 * Génère un token aléatoire 32 chars et l'URL publique /sign/{token}.
 */
export async function createSignatureRequest(
  contractId: string,
): Promise<SignatureActionResult> {
  const user = await requireUser();
  const contract = await prisma.contract.findUnique({
    where: { id: contractId },
    select: { assigneAId: true },
  });
  if (!contract) return { ok: false, error: "Contrat introuvable." };
  if (user.role !== "ADMIN" && contract.assigneAId !== user.id) {
    return { ok: false, error: "Ce contrat ne t'appartient pas." };
  }

  const token = randomBytes(24).toString("base64url");
  const expireA = new Date();
  expireA.setDate(
    expireA.getDate() + SIGNATURE_EXPIRATION_JOURS_DEFAULT,
  );

  const sig = await prisma.signature.create({
    data: {
      contractId,
      type: "SIGNATURE_ELECTRONIQUE",
      statut: "ENVOYEE",
      lienSignature: token,
      documentPdfUrl: `/api/contrats/${contractId}/pdf`,
      expireA,
    },
  });
  revalidatePath("/signatures");
  revalidatePath(`/contrats/${contractId}`);
  return {
    ok: true,
    signatureId: sig.id,
    lienSignature: token,
  };
}

/**
 * Action de signature côté client (page publique).
 * Vérifie le token, marque signed-by-client, capture nom + signature
 * manuscrite + IP.
 *
 * @param input.nomClient        nom complet tapé par le client (audit)
 * @param input.signatureDataUrl PNG base64 du tracé manuscrit (souris/doigt)
 */
export async function signByClient(
  token: string,
  input: { nomClient: string; signatureDataUrl: string; ipClient?: string },
): Promise<SignatureActionResult> {
  // Pas d'auth — c'est la page publique
  const sig = await prisma.signature.findUnique({
    where: { lienSignature: token },
  });
  if (!sig) return { ok: false, error: "Lien invalide." };
  if (sig.expireA < new Date()) {
    return { ok: false, error: "Lien expiré." };
  }
  if (sig.signeParClient) {
    return { ok: false, error: "Déjà signé par le client." };
  }
  if (!input.nomClient || input.nomClient.trim().length < 3) {
    return { ok: false, error: "Nom complet requis (min 3 caractères)." };
  }
  if (
    !input.signatureDataUrl ||
    !input.signatureDataUrl.startsWith("data:image/")
  ) {
    return { ok: false, error: "Signature manuscrite manquante." };
  }
  // Garde-fou taille (évite les abus, ~150 KB max)
  if (input.signatureDataUrl.length > 200_000) {
    return { ok: false, error: "Signature trop volumineuse." };
  }

  // Transaction : signature + propagation du statut (deal → SIGNE,
  // prospect → SIGNE). C'est l'acte de signature client qui déclenche
  // ces changements, PAS la création du contrat.
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.signature.update({
      where: { id: sig.id },
      data: {
        signeParClient: true,
        dateSignatureClient: now,
        nomClient: input.nomClient.trim(),
        signatureClientDataUrl: input.signatureDataUrl,
        ipClient: input.ipClient ?? null,
        statut: sig.signeParAclr ? "COMPLETEE" : "SIGNEE_CLIENT",
      },
    });

    // Charge le contrat pour récupérer le deal + prospect
    const contract = await tx.contract.findUnique({
      where: { id: sig.contractId },
      select: { dealId: true, prospectId: true, statut: true },
    });
    if (contract) {
      // Contrat : passe en attente de validation admin (pas encore actif).
      // L'admin doit explicitement valider via validateContract() pour
      // que le contrat devienne exécutoire.
      if (contract.statut === "ATTENTE_SIGNATURE_CLIENT") {
        await tx.contract.update({
          where: { id: sig.contractId },
          data: { statut: "ATTENTE_VALIDATION_ADMIN" },
        });
      }
      // Deal → SIGNE + 100% + closeReelLe (si rattaché)
      if (contract.dealId) {
        await tx.deal.update({
          where: { id: contract.dealId },
          data: {
            stage: "SIGNE",
            probabilite: 100,
            closeReelLe: now,
          },
        });
      }
      // Prospect → SIGNE (sortira de /prospects, rejoindra /contrats)
      await tx.prospect.update({
        where: { id: contract.prospectId },
        data: { statut: "SIGNE" },
      });
    }
  });

  revalidatePath("/signatures");
  revalidatePath("/pipeline");
  revalidatePath("/prospects");
  revalidatePath("/contrats");
  revalidatePath(`/contrats/${sig.contractId}`);
  return { ok: true, signatureId: sig.id };
}

/**
 * Contre-signature côté ACLR (vendeur).
 *
 * Règle métier (refonte Contrat) : le vendeur peut être l'admin OU le
 * commercial assigné (ex. Sophie). Le routage du statut dépend de QUI signe :
 *   - Admin contre-signe (client a signé)   → contrat ACTIF directement
 *     (la signature admin vaut validation, il entre dans l'espace Contrats).
 *   - Non-admin (Sophie) contre-signe         → contrat ATTENTE_VALIDATION_ADMIN
 *     (un admin doit encore valider avant qu'il devienne actif).
 * Si le client n'a pas encore signé, on enregistre seulement la signature
 * vendeur ; le statut du contrat ne bouge pas tant que les deux manquent.
 */
export async function signByAclr(
  signatureId: string,
): Promise<SignatureActionResult> {
  const user = await requireUser();
  const sig = await prisma.signature.findUnique({
    where: { id: signatureId },
  });
  if (!sig) return { ok: false, error: "Signature introuvable." };
  if (sig.signeParAclr) {
    return { ok: false, error: "Déjà contre-signé." };
  }

  const contract = await prisma.contract.findUnique({
    where: { id: sig.contractId },
    select: { id: true, assigneAId: true, statut: true },
  });
  if (!contract) return { ok: false, error: "Contrat introuvable." };

  // Vendeur autorisé : admin OU le·la commercial·e assigné·e au contrat.
  const isAdmin = user.role === "ADMIN";
  if (!isAdmin && contract.assigneAId !== user.id) {
    return {
      ok: false,
      error: "Seuls l'admin ou le commercial assigné peuvent contre-signer.",
    };
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.signature.update({
      where: { id: sig.id },
      data: {
        signeParAclr: true,
        dateSignatureAclr: now,
        signeParAclrUserId: user.id,
        statut: sig.signeParClient ? "COMPLETEE" : "SIGNEE_ACLR",
      },
    });

    // Routage du statut du contrat — uniquement si le client a déjà signé.
    if (sig.signeParClient) {
      if (isAdmin) {
        // Admin = vendeur ET validateur : actif directement.
        await tx.contract.update({
          where: { id: contract.id },
          data: { statut: "ACTIF", valideParAdminId: user.id, valideALe: now },
        });
      } else {
        // Sophie a contre-signé : reste en attente de validation admin.
        await tx.contract.update({
          where: { id: contract.id },
          data: { statut: "ATTENTE_VALIDATION_ADMIN" },
        });
      }
    }
  });

  // Contrat actif : son client apparaît dans la Production, prêt à être réglé.
  if (sig.signeParClient && isAdmin) {
    await productionApresActivation(contract.id);
    revalidatePath("/planner/clients");
  }

  // La contre-signature fait sortir le deal du pipeline (filtre dans
  // lib/queries/deals.ts). On rafraîchit les routes concernées.
  revalidatePath("/signatures");
  revalidatePath("/pipeline");
  revalidatePath("/contrats");
  revalidatePath(`/contrats/${sig.contractId}`);
  return { ok: true, signatureId: sig.id };
}

/**
 * Contre-signature VENDEUR via le QR code (page publique /sign/{token}/aclr).
 *
 * Pas d'auth (la personne signe au doigt sur son téléphone après avoir scanné
 * le QR). L'identité du vendeur = le·la commercial·e assigné·e au contrat
 * (`contract.assigneAId`). On capture sa signature manuscrite + nom + IP.
 *
 * Le statut du contrat n'est PAS passé en ACTIF ici : une fois les deux
 * signatures posées, le contrat reste en ATTENTE_VALIDATION_ADMIN (c'est
 * l'étape de signature client qui l'y place) et l'admin valide toujours à la
 * fin via validateContract().
 */
export async function signByAclrOnline(
  token: string,
  input: { signatureDataUrl: string; nomAclr?: string; ipAclr?: string },
): Promise<SignatureActionResult> {
  const sig = await prisma.signature.findUnique({
    where: { lienSignature: token },
  });
  if (!sig) return { ok: false, error: "Lien invalide." };
  if (sig.expireA < new Date()) return { ok: false, error: "Lien expiré." };
  if (sig.signeParAclr) {
    return { ok: false, error: "Déjà signé par le commercial." };
  }
  if (
    !input.signatureDataUrl ||
    !input.signatureDataUrl.startsWith("data:image/")
  ) {
    return { ok: false, error: "Signature manuscrite manquante." };
  }
  if (input.signatureDataUrl.length > 200_000) {
    return { ok: false, error: "Signature trop volumineuse." };
  }

  const contract = await prisma.contract.findUnique({
    where: { id: sig.contractId },
    select: { id: true, assigneAId: true },
  });
  if (!contract) return { ok: false, error: "Contrat introuvable." };
  const signer = await prisma.user.findUnique({
    where: { id: contract.assigneAId },
    select: { id: true, name: true },
  });

  const now = new Date();
  await prisma.signature.update({
    where: { id: sig.id },
    data: {
      signeParAclr: true,
      dateSignatureAclr: now,
      signeParAclrUserId: contract.assigneAId,
      signatureAclrDataUrl: input.signatureDataUrl,
      nomAclr: input.nomAclr?.trim() || signer?.name || "Commercial ACLR",
      ipAclr: input.ipAclr ?? null,
      statut: sig.signeParClient ? "COMPLETEE" : "SIGNEE_ACLR",
    },
  });

  revalidatePath("/signatures");
  revalidatePath("/contrats");
  revalidatePath(`/contrats/${sig.contractId}`);
  return { ok: true, signatureId: sig.id };
}

/**
 * Statut live d'une signature — pour le rafraîchissement automatique du
 * panneau QR côté CRM (polling). Admin ou commercial assigné.
 */
export async function getSignatureLiveStatus(signatureId: string): Promise<{
  ok: boolean;
  error?: string;
  signeParClient?: boolean;
  signeParAclr?: boolean;
  nomClient?: string | null;
  nomAclr?: string | null;
  dateSignatureClient?: string | null;
  dateSignatureAclr?: string | null;
  signatureClientDataUrl?: string | null;
  signatureAclrDataUrl?: string | null;
  statut?: string;
  contractStatut?: string;
}> {
  const user = await requireUser();
  const sig = await prisma.signature.findUnique({
    where: { id: signatureId },
    select: {
      signeParClient: true,
      signeParAclr: true,
      nomClient: true,
      nomAclr: true,
      dateSignatureClient: true,
      dateSignatureAclr: true,
      signatureClientDataUrl: true,
      signatureAclrDataUrl: true,
      statut: true,
      contract: { select: { assigneAId: true, statut: true } },
    },
  });
  if (!sig) return { ok: false, error: "Signature introuvable." };
  if (user.role !== "ADMIN" && sig.contract.assigneAId !== user.id) {
    return { ok: false, error: "Accès refusé." };
  }
  return {
    ok: true,
    signeParClient: sig.signeParClient,
    signeParAclr: sig.signeParAclr,
    nomClient: sig.nomClient,
    nomAclr: sig.nomAclr,
    dateSignatureClient: sig.dateSignatureClient?.toISOString() ?? null,
    dateSignatureAclr: sig.dateSignatureAclr?.toISOString() ?? null,
    signatureClientDataUrl: sig.signatureClientDataUrl,
    signatureAclrDataUrl: sig.signatureAclrDataUrl,
    statut: sig.statut,
    contractStatut: sig.contract.statut,
  };
}

/**
 * Supprime une demande de signature (link, draft, échue).
 * RLS : ADMIN uniquement — la signature est juridique, sa suppression
 * ne doit pas être autorisée à tous les commerciaux.
 *
 * Si la signature est déjà signée par le client (signeParClient = true),
 * la suppression est bloquée pour préserver la traçabilité juridique.
 */
export async function deleteSignature(
  signatureId: string,
): Promise<SignatureActionResult> {
  const user = await requireUser();
  if (user.role !== "ADMIN") {
    return { ok: false, error: "Seul l'admin peut supprimer une signature." };
  }
  const sig = await prisma.signature.findUnique({
    where: { id: signatureId },
    select: { id: true, signeParClient: true, contractId: true },
  });
  if (!sig) return { ok: false, error: "Signature introuvable." };
  if (sig.signeParClient) {
    return {
      ok: false,
      error:
        "Impossible de supprimer : signature déjà apposée par le client. Trace juridique préservée.",
    };
  }
  await prisma.signature.delete({ where: { id: signatureId } });
  revalidatePath("/signatures");
  revalidatePath("/pipeline");
  revalidatePath(`/contrats/${sig.contractId}`);
  return { ok: true, signatureId };
}
