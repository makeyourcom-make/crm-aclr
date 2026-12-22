"use server";

/**
 * Actions ADMIN pour gérer l'accès d'une entreprise à l'espace client.
 * L'admin invite depuis la fiche entreprise ; le client reçoit un e-mail et
 * choisit lui-même son mot de passe (l'admin ne le voit jamais).
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { appBaseUrl } from "@/lib/google-calendar";
import { audit } from "@/lib/audit";
import { sendMail } from "@/lib/mailer";
import { generateToken, hashToken, INVITE_TTL_MS } from "@/lib/portal-auth";
import {
  clearPortalPreview,
  createPortalPreview,
} from "@/lib/portal-session";
import { prisma } from "@/lib/db";
import { mailInvitation, mailNouveauLien, MODELE_ID } from "@/lib/portal-invitation";
import { contenuInvitation } from "@/lib/portal-lien";
import { entreprisesDuGroupe, reunirEntreprises, sortirDuGroupe } from "@/lib/portal-groupe";
import { effacerApercuPlanner } from "@/lib/apercu-cookies";
import { requireAdmin } from "@/lib/session";

const PORTAL_FROM = "contact@makeyourcom.ch";

export interface PortalActionResult {
  ok?: boolean;
  error?: string;
}

/** Invite (ou ré-invite) l'entreprise : (re)génère un lien d'activation + e-mail. */
export async function inviteClientAccount(
  prospectId: string,
): Promise<PortalActionResult> {
  const admin = await requireAdmin();

  const prospect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: { id: true, email: true, raisonSociale: true, mergedIntoId: true },
  });
  if (!prospect) return { error: "Entreprise introuvable." };
  if (prospect.mergedIntoId) return { error: "Fiche fusionnée : invitez la fiche maître." };
  const email = prospect.email?.toLowerCase().trim();
  if (!email) {
    return { error: "Renseignez d'abord un e-mail sur la fiche entreprise." };
  }

  const dejaActif = !!(await prisma.clientAccount.findUnique({ where: { prospectId }, select: { passwordHash: true } }))?.passwordHash;
  const raw = generateToken();
  const payload = {
    email,
    inviteTokenHash: hashToken(raw),
    inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
    isActive: true,
    invitedById: admin.id,
  };

  try {
    await prisma.clientAccount.upsert({
      where: { prospectId },
      create: { prospectId, ...payload },
      // Ré-invitation : nouveau token, on NE touche PAS au passwordHash existant.
      update: payload,
    });
  } catch {
    return { error: "Cet e-mail est déjà associé à un autre espace client." };
  }

  const url = `${appBaseUrl()}/espace-client/activation/${raw}`;
  // Le texte vient du modèle « Invitation à l'espace client » (Templates emails).
  const modele = await prisma.emailTemplate.findFirst({ where: { id: MODELE_ID, isActive: true }, select: { objet: true, contenu: true } });
  const mail = dejaActif ? mailNouveauLien(url) : mailInvitation({ ...(await contenuInvitation(prospectId)), url }, modele ?? undefined);
  const res = await sendMail({
    from: PORTAL_FROM,
    fromName: "MakeYourCom",
    to: email,
    ...mail,
  });
  if (!res.ok) return { error: res.error ?? "Échec de l'envoi de l'e-mail." };

  revalidatePath(`/prospects/${prospectId}`);
  return { ok: true };
}

/** Désactive l'accès (le client ne peut plus se connecter ; réversible). */
export async function revokeClientAccess(
  prospectId: string,
): Promise<PortalActionResult> {
  await requireAdmin();
  const acc = await prisma.clientAccount.findUnique({
    where: { prospectId },
    select: { id: true },
  });
  if (!acc) return { error: "Aucun accès à désactiver." };
  await prisma.clientAccount.update({
    where: { id: acc.id },
    data: { isActive: false },
  });
  revalidatePath(`/prospects/${prospectId}`);
  return { ok: true };
}

/** Réactive un accès précédemment désactivé. */
export async function reactivateClientAccess(
  prospectId: string,
): Promise<PortalActionResult> {
  await requireAdmin();
  const acc = await prisma.clientAccount.findUnique({
    where: { prospectId },
    select: { id: true },
  });
  if (!acc) return { error: "Aucun accès à réactiver." };
  await prisma.clientAccount.update({
    where: { id: acc.id },
    data: { isActive: true },
  });
  revalidatePath(`/prospects/${prospectId}`);
  return { ok: true };
}

/** Réunit deux sociétés d'un même client dans un seul espace client. */
export async function reunirEspacesAction(prospectId: string, autreId: string): Promise<PortalActionResult> {
  const admin = await requireAdmin();
  const r = await reunirEntreprises(prospectId, autreId);
  if (!r.ok) return { error: r.erreur };
  await audit("portal.groupe.reunir", { userId: admin.id, entity: "Prospect", entityId: prospectId, metadata: { autreId } });
  for (const e of await entreprisesDuGroupe(prospectId)) revalidatePath(`/prospects/${e.id}`);
  return { ok: true };
}

/** Sort une société de l'espace commun : elle retrouve le sien, rien n'est supprimé. */
export async function sortirEspaceAction(prospectId: string, autreId: string): Promise<PortalActionResult> {
  const admin = await requireAdmin();
  const avant = await entreprisesDuGroupe(prospectId);
  if (!avant.some((e) => e.id === autreId)) return { error: "Cette société n'est plus dans l'espace commun." };
  await sortirDuGroupe(autreId);
  await audit("portal.groupe.sortir", { userId: admin.id, entity: "Prospect", entityId: prospectId, metadata: { autreId } });
  for (const e of avant) revalidatePath(`/prospects/${e.id}`);
  return { ok: true };
}

/**
 * « Voir en tant que » client : l'admin ouvre un APERÇU (lecture seule) de
 * l'espace client, pour l'aider/l'aiguiller. Pose un cookie d'aperçu signé et
 * redirige vers le portail. L'aperçu n'est honoré que tant que la session staff
 * ADMIN est présente (cf. getPortalClient).
 */
export async function previewClientPortal(prospectId: string): Promise<void> {
  await requireAdmin();
  const prospect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: { id: true },
  });
  if (!prospect) redirect("/prospects");
  // Une seule vue à la fois ; l'espace peut ne pas être encore ouvert.
  await effacerApercuPlanner();
  await createPortalPreview(prospect.id, `/prospects/${prospect.id}`);
  redirect("/espace-client");
}

/** Quitte l'aperçu admin et revient à la page du CRM d'où il a été ouvert. */
export async function stopClientPortalPreview(): Promise<void> {
  redirect(await clearPortalPreview());
}
