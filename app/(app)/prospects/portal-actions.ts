"use server";

/**
 * Actions ADMIN pour gérer l'accès d'une entreprise à l'espace client.
 * L'admin ajoute des personnes depuis la fiche entreprise, puis les invite :
 * chacune reçoit son e-mail et choisit elle-même son mot de passe (l'admin ne
 * le voit jamais). Toutes ouvrent le même espace.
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
import { lirePersonne } from "@/lib/portal-personnes";
import { entreprisesDuGroupe, reunirEntreprises, sortirDuGroupe } from "@/lib/portal-groupe";
import { lireChoixMarques } from "@/lib/portal-groupe-regles";
import { marquesDuClient } from "@/lib/portal-statistiques";
import { effacerApercuPlanner } from "@/lib/apercu-cookies";
import { requireAdmin } from "@/lib/session";

const PORTAL_FROM = "contact@makeyourcom.ch";

export interface PortalActionResult {
  ok?: boolean;
  error?: string;
}

/** Prépare l'accès d'une personne. Aucun mail ne part : l'invitation est un geste à part. */
export async function ajouterPersonneAction(prospectId: string, nom: string, email: string, marques: string[]): Promise<PortalActionResult> {
  const admin = await requireAdmin();
  const lu = lirePersonne(nom, email);
  if (!lu.ok) return { error: lu.erreur };
  const prospect = await prisma.prospect.findUnique({ where: { id: prospectId }, select: { mergedIntoId: true } });
  if (!prospect) return { error: "Entreprise introuvable." };
  if (prospect.mergedIntoId) return { error: "Fiche fusionnée : ajoute la personne sur la fiche maître." };
  const choix = lireChoixMarques(marques, await marquesDuClient(await entreprisesDuGroupe(prospectId)));
  if (!choix.ok) return { error: choix.erreur };
  const pris = await prisma.clientAccount.findUnique({
    where: { email: lu.email },
    select: { prospect: { select: { raisonSociale: true } } },
  });
  if (pris) return { error: `Cette adresse ouvre déjà l'espace de ${pris.prospect.raisonSociale}.` };
  try {
    const cree = await prisma.clientAccount.create({
      data: { prospectId, nom: lu.nom, email: lu.email, marqueIds: choix.marqueIds, invitedById: admin.id },
      select: { id: true },
    });
    await audit("portal.personne.ajouter", { userId: admin.id, entity: "ClientAccount", entityId: cree.id, metadata: { prospectId } });
  } catch (erreur) {
    console.error("[espace client : personne]", erreur);
    return { error: "La personne n'a pas pu être ajoutée. Réessaie." };
  }
  await actualiserFiches(prospectId);
  return { ok: true };
}

/** Envoie à chaque personne SON lien : invitation, ou nouveau lien si son accès est déjà ouvert. */
export async function inviterPersonnesAction(prospectId: string, ids: string[]): Promise<PortalActionResult> {
  const admin = await requireAdmin();
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 20) return { error: "Choisis au moins une personne." };
  const societes = (await entreprisesDuGroupe(prospectId)).map((e) => e.id);
  const personnes = await prisma.clientAccount.findMany({
    where: { id: { in: ids }, prospectId: { in: societes }, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, nom: true, email: true, marqueIds: true, passwordHash: true },
  });
  if (personnes.length !== new Set(ids).size) return { error: "Une de ces personnes n'a plus d'accès. Recharge la page." };

  // Le texte vient du modèle « Invitation à l'espace client » (Templates emails).
  const [modele, contenus] = await Promise.all([
    prisma.emailTemplate.findFirst({ where: { id: MODELE_ID, isActive: true }, select: { objet: true, contenu: true } }),
    // Tout est lu avant le premier envoi : une lecture en panne n'arrête pas les mails à moitié.
    Promise.all(personnes.map((p) => contenuInvitation(prospectId, p.marqueIds))),
  ]);
  const manques: string[] = [];
  for (const [i, personne] of personnes.entries()) {
    const raw = generateToken();
    const url = `${appBaseUrl()}/espace-client/activation/${raw}`;
    const mail = personne.passwordHash
      ? mailNouveauLien(url)
      : mailInvitation({ ...contenus[i]!, url }, modele ?? undefined);
    const res = await sendMail({ from: PORTAL_FROM, fromName: "MakeYourCom", to: personne.email, ...mail });
    if (!res.ok) {
      console.error("[espace client : invitation]", res.error);
      manques.push(personne.nom ?? personne.email);
      continue;
    }
    // Le lien ne vaut qu'une fois le mail parti ; le mot de passe existant n'est pas touché.
    await prisma.clientAccount.update({
      where: { id: personne.id },
      data: { inviteTokenHash: hashToken(raw), inviteExpiresAt: new Date(Date.now() + INVITE_TTL_MS), invitedById: admin.id },
    });
    await audit("portal.personne.inviter", { userId: admin.id, entity: "ClientAccount", entityId: personne.id, metadata: { prospectId } });
  }
  await actualiserFiches(prospectId);
  if (manques.length) return { error: `Mail non parti pour : ${manques.join(", ")}. Réessaie.` };
  return { ok: true };
}

/** Coupe ou rouvre l'accès d'UNE personne ; les autres ne sont pas touchées. */
export async function changerAccesPersonneAction(prospectId: string, id: string, actif: boolean): Promise<PortalActionResult> {
  const admin = await requireAdmin();
  const societes = (await entreprisesDuGroupe(prospectId)).map((e) => e.id);
  const r = await prisma.clientAccount.updateMany({ where: { id, prospectId: { in: societes } }, data: { isActive: actif === true } });
  if (r.count === 0) return { error: "Cette personne n'est plus dans la liste." };
  await audit(actif ? "portal.personne.reactiver" : "portal.personne.desactiver", { userId: admin.id, entity: "ClientAccount", entityId: id });
  await actualiserFiches(prospectId);
  return { ok: true };
}

/** Choisit les comptes qu'UNE personne voit. Prend effet à sa prochaine page. */
export async function changerMarquesPersonneAction(prospectId: string, id: string, marques: string[]): Promise<PortalActionResult> {
  const admin = await requireAdmin();
  const groupe = await entreprisesDuGroupe(prospectId);
  const choix = lireChoixMarques(marques, await marquesDuClient(groupe));
  if (!choix.ok) return { error: choix.erreur };
  const r = await prisma.clientAccount.updateMany({
    where: { id, prospectId: { in: groupe.map((e) => e.id) } },
    data: { marqueIds: choix.marqueIds },
  });
  if (r.count === 0) return { error: "Cette personne n'est plus dans la liste." };
  await audit("portal.personne.comptes", { userId: admin.id, entity: "ClientAccount", entityId: id, metadata: { marqueIds: choix.marqueIds } });
  await actualiserFiches(prospectId);
  return { ok: true };
}

/** Retire une personne jamais connectée. Ensuite, on désactive : ses demandes et ses messages restent. */
export async function retirerPersonneAction(prospectId: string, id: string): Promise<PortalActionResult> {
  const admin = await requireAdmin();
  const societes = (await entreprisesDuGroupe(prospectId)).map((e) => e.id);
  const r = await prisma.clientAccount.deleteMany({
    where: { id, prospectId: { in: societes }, passwordHash: null, lastLoginAt: null, messages: { none: {} }, resiliationRequests: { none: {} } },
  });
  if (r.count === 0) return { error: "Cette personne s'est déjà connectée : désactive plutôt son accès." };
  await audit("portal.personne.retirer", { userId: admin.id, entity: "ClientAccount", entityId: id, metadata: { prospectId } });
  await actualiserFiches(prospectId);
  return { ok: true };
}

/** L'espace est commun à toutes ses sociétés : chaque fiche montre les mêmes personnes. */
async function actualiserFiches(prospectId: string): Promise<void> {
  for (const e of await entreprisesDuGroupe(prospectId)) revalidatePath(`/prospects/${e.id}`);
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
export async function previewClientPortal(prospectId: string, personneId?: string): Promise<void> {
  await requireAdmin();
  const prospect = await prisma.prospect.findUnique({
    where: { id: prospectId },
    select: { id: true },
  });
  if (!prospect) redirect("/prospects");
  // Une seule vue à la fois ; l'espace peut ne pas être encore ouvert.
  await effacerApercuPlanner();
  await createPortalPreview(prospect.id, `/prospects/${prospect.id}`, personneId);
  redirect("/espace-client");
}

/** Quitte l'aperçu admin et revient à la page du CRM d'où il a été ouvert. */
export async function stopClientPortalPreview(): Promise<void> {
  redirect(await clearPortalPreview());
}
