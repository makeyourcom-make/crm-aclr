"use server";

/**
 * Actions de la page « Équipe » (administrateur uniquement).
 *
 * Fines enveloppes : forme de la saisie, session, appel à `lib/comptes` (qui
 * revérifie le rôle et applique les règles), rafraîchissement de la page.
 */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  debloquerCompte,
  definirActif,
  definirClientsContact,
  ErreurEnvoi,
  inviterContactSurClients,
  inviterMembre,
  modifierMembre,
  renvoyerInvitation,
} from "@planner/lib/comptes";
import { ouvrirApercu } from "@planner/lib/comptes/apercu";
import { ACCUEIL_CLIENT, ACCUEIL_EQUIPE, COOKIE_APERCU_VISIBLE } from "@planner/lib/constants";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { estAdmin, type ActeurUtilisateur } from "@planner/lib/permissions";
import {
  acteurCourant,
  apercuCourant,
  COOKIE_APERCU,
  COOKIE_RETOUR_APERCU,
  DUREE_APERCU_SECONDES,
  messageSansSession,
} from "@planner/lib/session";

const RESERVE = "Cette page est réservée à l'administrateur.";
const INTROUVABLE = "Ce compte est introuvable. Recharge la page.";
const SAISIE_ILLISIBLE = "Les informations envoyées ne sont pas lisibles. Recharge la page et réessaie.";

const Identifiant = z.string().trim().min(1).max(80);

// La forme seulement : les règles (nom, adresse, rôle, clients) sont dans lib/comptes.
const SaisieInvitation = z.object({
  nom: z.string().max(500),
  email: z.string().max(500),
  role: z.enum(["ADMIN", "COLLABORATEUR"]),
  toutesLesMarques: z.boolean(),
  marqueIds: z.array(Identifiant).max(500),
});

const SaisieInvitationClient = z.object({
  nom: z.string().max(500),
  email: z.string().max(500),
  droit: z.enum(["VALIDATION", "LECTURE"]),
  marqueIds: z.array(Identifiant).max(500),
});

const SaisieModification = z.object({
  userId: Identifiant,
  nom: z.string().max(500),
  role: z.enum(["ADMIN", "COLLABORATEUR"]),
  toutesLesMarques: z.boolean(),
  marqueIds: z.array(Identifiant).max(500),
});

const SaisieClientsMembre = z.object({
  userId: Identifiant,
  toutesLesMarques: z.boolean(),
  marqueIds: z.array(Identifiant).max(500),
});

const SaisieClientsContact = z.object({
  userId: Identifiant,
  clients: z
    .array(z.object({ marqueId: Identifiant, droit: z.enum(["VALIDATION", "LECTURE"]) }))
    .max(500),
});

const SaisieActivation = z.object({ userId: Identifiant, actif: z.boolean() });
const SaisieCompte = z.object({ userId: Identifiant });
const SaisieApercu = z.object({
  userId: Identifiant,
  marqueId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/).optional(),
});

async function administrateur(): Promise<
  { ok: true; acteur: ActeurUtilisateur } | { ok: false; erreur: string }
> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (!estAdmin(acteur)) return { ok: false, erreur: RESERVE };
  return { ok: true, acteur };
}

/** Traduit une erreur en message ; une `ErreurEnvoi` a quand même changé la base. */
function echec(nom: string, erreur: unknown): { ok: false; erreur: string } {
  if (erreur instanceof ErreurEnvoi) revalidatePath("/planner/equipe");
  if (!(erreur instanceof ErreurMetier)) console.error(`[${nom}]`, erreur);
  return { ok: false, erreur: messageErreur(erreur) };
}

export async function inviterUnMembre(saisie: unknown): Promise<ResultatAction<{ email: string }>> {
  const lu = SaisieInvitation.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  const session = await administrateur();
  if (!session.ok) return session;

  try {
    const compte = await inviterMembre(session.acteur, lu.data);
    revalidatePath("/planner/equipe");
    return { ok: true, email: compte.email };
  } catch (erreur) {
    return echec("inviterUnMembre", erreur);
  }
}

/**
 * Invite un contact de client depuis la page « Équipe » (rôle Client) : un
 * compte sans mot de passe, rattaché aux clients cochés, avec le même droit.
 */
export async function inviterUnClient(
  saisie: unknown,
): Promise<ResultatAction<{ email: string; clients: number; dejaSuivis: number }>> {
  const lu = SaisieInvitationClient.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  const session = await administrateur();
  if (!session.ok) return session;

  try {
    const contact = await inviterContactSurClients(session.acteur, lu.data);
    revalidatePath("/planner/equipe");
    for (const client of contact.clients) revalidatePath(`/planner/clients/${client.id}`);
    return {
      ok: true,
      email: contact.email,
      clients: contact.clients.length,
      dejaSuivis: contact.dejaSuivis,
    };
  } catch (erreur) {
    // Le contact est ajouté même si l'e-mail n'est pas parti : les fiches des clients changent.
    if (erreur instanceof ErreurEnvoi) revalidatePath("/planner/clients/[id]", "page");
    return echec("inviterUnClient", erreur);
  }
}

export async function modifierUnMembre(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieModification.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  const session = await administrateur();
  if (!session.ok) return session;

  const { userId, ...donnees } = lu.data;
  try {
    await modifierMembre(session.acteur, userId, donnees);
    revalidatePath("/planner/equipe");
    return { ok: true };
  } catch (erreur) {
    return echec("modifierUnMembre", erreur);
  }
}

/**
 * Bouton « Clients » d'un collaborateur : tous les clients, ou seulement ceux
 * cochés. Ne touche ni au nom ni au rôle.
 */
export async function definirClientsDuMembre(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieClientsMembre.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  const session = await administrateur();
  if (!session.ok) return session;

  const { userId, toutesLesMarques, marqueIds } = lu.data;
  try {
    await modifierMembre(session.acteur, userId, {
      toutesLesMarques,
      marqueIds: toutesLesMarques ? [] : marqueIds,
    });
    revalidatePath("/planner/equipe");
    return { ok: true };
  } catch (erreur) {
    return echec("definirClientsDuMembre", erreur);
  }
}

/**
 * Bouton « Clients » d'un contact : les entreprises qu'il suit et son droit
 * sur chacune, réglés d'un coup. Ce qui n'est pas dans la liste est retiré.
 */
export async function definirClientsDuContact(
  saisie: unknown,
): Promise<ResultatAction<{ ajoutes: number; retires: number; droitsModifies: number }>> {
  const lu = SaisieClientsContact.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  const session = await administrateur();
  if (!session.ok) return session;

  try {
    const bilan = await definirClientsContact(session.acteur, lu.data);
    revalidatePath("/planner/equipe");
    revalidatePath("/planner/clients/[id]", "page");
    return { ok: true, ...bilan };
  } catch (erreur) {
    return echec("definirClientsDuContact", erreur);
  }
}

export async function activerOuDesactiver(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieActivation.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  const session = await administrateur();
  if (!session.ok) return session;

  try {
    await definirActif(session.acteur, lu.data.userId, lu.data.actif);
    revalidatePath("/planner/equipe");
    return { ok: true };
  } catch (erreur) {
    return echec("activerOuDesactiver", erreur);
  }
}

export async function debloquer(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCompte.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  const session = await administrateur();
  if (!session.ok) return session;

  try {
    await debloquerCompte(session.acteur, lu.data.userId);
    revalidatePath("/planner/equipe");
    return { ok: true };
  } catch (erreur) {
    return echec("debloquer", erreur);
  }
}

/** Renvoie l'invitation, ou envoie un lien de nouveau mot de passe à un compte déjà activé. */
export async function envoyerUnLien(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCompte.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  const session = await administrateur();
  if (!session.ok) return session;

  try {
    await renvoyerInvitation(session.acteur, lu.data.userId);
    revalidatePath("/planner/equipe");
    return { ok: true };
  } catch (erreur) {
    return echec("envoyerUnLien", erreur);
  }
}

// ───────────────────────── Aperçu « Voir comme » ─────────────────────────

/**
 * Ouvre l'aperçu : l'administrateur voit le Planner comme ce compte, en
 * lecture seule (lib/session.ts), puis arrive sur la page d'accueil de ce
 * compte. Depuis la fiche d'un client (`marqueId`), un contact s'ouvre sur
 * l'espace de ce client. Ne rend un résultat qu'en cas de refus.
 */
export async function voirComme(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieApercu.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  const session = await administrateur();
  if (!session.ok) return session;

  let accueil: string;
  try {
    const compte = await ouvrirApercu(session.acteur, lu.data.userId);
    const { marqueId } = lu.data;
    const temoins = await cookies();
    const options = {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: DUREE_APERCU_SECONDES,
    } as const;
    temoins.set(COOKIE_APERCU, compte.id, options);
    temoins.set(COOKIE_APERCU_VISIBLE, compte.id, { ...options, httpOnly: false });
    if (marqueId) temoins.set(COOKIE_RETOUR_APERCU, marqueId, options);
    else temoins.delete(COOKIE_RETOUR_APERCU);
    accueil = compte.role !== "CLIENT" ? ACCUEIL_EQUIPE : marqueId ? `/planner/espace/${marqueId}` : ACCUEIL_CLIENT;
  } catch (erreur) {
    return echec("voirComme", erreur);
  }
  redirect(accueil);
}

/** Ferme l'aperçu et ramène l'administrateur d'où il est parti : la fiche du client, sinon la page « Équipe ». */
export async function quitterApercu(): Promise<void> {
  // Pendant un aperçu, `acteurCourant()` ne rend personne à une action : on lit l'aperçu lui-même.
  const temoins = await cookies();
  const marqueId = temoins.get(COOKIE_RETOUR_APERCU)?.value;
  if (await apercuCourant()) temoins.delete(COOKIE_APERCU);
  temoins.delete(COOKIE_APERCU_VISIBLE);
  temoins.delete(COOKIE_RETOUR_APERCU);
  redirect(marqueId && /^[A-Za-z0-9_-]{1,80}$/.test(marqueId) ? `/planner/clients/${marqueId}?onglet=reglages` : "/planner/equipe");
}
