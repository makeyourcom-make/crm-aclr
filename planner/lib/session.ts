/**
 * Session et gardes d'accès, pour les composants serveur, les actions et les
 * routes.
 *
 *   const acteur = await exigerEquipe();   // pages et actions de l'équipe
 *   const acteur = await exigerAdmin();    // équipe et réglages
 *   const acteur = await exigerClient();   // espace client (l'équipe y entre aussi)
 *   const acteur = await acteurCourant();  // null si personne n'est connecté
 *   const acteur = await acteurPourEcriture(); // routes qui modifient : jamais pendant un aperçu
 *   const apercu = await apercuCourant();  // aperçu « Voir comme » en cours, ou null
 *
 * La session (JWT) dit qui se présente ; le compte est relu en base à chaque
 * requête : un compte désactivé ou dont le rôle a changé perd ses accès tout
 * de suite, sans attendre l'expiration de la session.
 *
 * Aperçu « Voir comme » (contrat, section 21) : un administrateur peut regarder
 * le Planner comme un collaborateur ou un contact client. Le témoin
 * `COOKIE_APERCU` porte le compte regardé ; il n'a d'effet que si la vraie
 * session est celle d'un administrateur. Pendant l'aperçu, les pages reçoivent
 * le compte regardé (mêmes filtres, mêmes écrans que lui) et **rien ne
 * s'écrit** : une action serveur ou une route qui modifie ne reçoit personne.
 */
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@planner/auth-crm";
import { ACCUEIL_CLIENT, ACCUEIL_EQUIPE, PAGE_CONNEXION, ROUTE_DECONNEXION } from "@planner/lib/constants";
import { prisma } from "@planner/lib/db";
import type { ActeurUtilisateur } from "@planner/lib/permissions";

/** Acteur connecté, avec son adresse e-mail (pour le menu du compte). */
export type ActeurConnecte = ActeurUtilisateur & { email: string };

type EtatSession =
  | { etat: "absente" }
  // Session présente mais compte supprimé ou désactivé.
  | { etat: "perimee" }
  | { etat: "valide"; acteur: ActeurConnecte };

/** Lecture de la session, une seule fois par requête. */
const lireSession = cache(async (): Promise<EtatSession> => {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return { etat: "absente" };

  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      nom: true,
      role: true,
      toutesLesMarques: true,
      actif: true,
    },
  });
  if (!user || !user.actif) return { etat: "perimee" };

  return {
    etat: "valide",
    acteur: {
      type: "utilisateur",
      id: user.id,
      email: user.email,
      nom: user.nom,
      role: user.role,
      toutesLesMarques: user.toutesLesMarques,
    },
  };
});

/** Témoin de l'aperçu « Voir comme » : l'identifiant du compte regardé. */
export const COOKIE_APERCU = "myc_voir_comme";
/** Fiche client d'où l'aperçu a été ouvert : on y revient en le quittant. */
export const COOKIE_RETOUR_APERCU = "myc_voir_comme_retour";
/** Durée de l'aperçu : au-delà, on retrouve son propre compte sans rien faire. */
export const DUREE_APERCU_SECONDES = 2 * 60 * 60;

const SESSION_EXPIREE = "Ta session a expiré. Reconnecte-toi, puis réessaie.";

export interface Apercu {
  /** L'administrateur réellement connecté. */
  reel: ActeurConnecte;
  /** Le compte dont il regarde le Planner. */
  cible: ActeurConnecte;
}

/** Aperçu en cours, lu une seule fois par requête. */
const lireApercu = cache(async (): Promise<Apercu | null> => {
  const session = await lireSession();
  // Le témoin n'a d'effet que pour un administrateur : posé ailleurs, il est ignoré.
  if (session.etat !== "valide" || session.acteur.role !== "ADMIN") return null;
  const cibleId = (await cookies()).get(COOKIE_APERCU)?.value;
  if (!cibleId || cibleId.length > 80 || cibleId === session.acteur.id) return null;

  const user = await prisma.user.findUnique({
    where: { id: cibleId },
    select: { id: true, email: true, nom: true, role: true, toutesLesMarques: true, actif: true },
  });
  // Mêmes limites qu'à l'ouverture (lib/comptes/apercu.ts) : jamais un autre administrateur, jamais un compte désactivé.
  if (!user || !user.actif || user.role === "ADMIN") return null;
  return {
    reel: session.acteur,
    cible: {
      type: "utilisateur",
      id: user.id,
      email: user.email,
      nom: user.nom,
      role: user.role,
      toutesLesMarques: user.toutesLesMarques,
    },
  };
});

/** Aperçu « Voir comme » en cours, ou null. Pour le bandeau et pour en sortir. */
export async function apercuCourant(): Promise<Apercu | null> {
  return lireApercu();
}

/**
 * Acteur connecté, ou null. Ne redirige jamais.
 *
 * Pendant un aperçu : le compte regardé pour l'affichage d'une page ; personne
 * pour une action serveur (elles arrivent toutes avec l'en-tête `next-action`),
 * qui répond alors par `messageSansSession()`.
 */
export async function acteurCourant(): Promise<ActeurConnecte | null> {
  const session = await lireSession();
  if (session.etat !== "valide") return null;
  const apercu = await lireApercu();
  if (!apercu) return session.acteur;
  if ((await headers()).has("next-action")) return null;
  return apercu.cible;
}

/**
 * Acteur d'une route qui modifie quelque chose (envoi de fichier, connexion
 * d'un réseau) : comme `acteurCourant`, mais personne pendant un aperçu.
 */
export async function acteurPourEcriture(): Promise<ActeurConnecte | null> {
  const session = await lireSession();
  if (session.etat !== "valide") return null;
  return (await lireApercu()) ? null : session.acteur;
}

/**
 * Phrase à rendre par une action quand elle n'a reçu personne : aperçu en
 * cours (lecture seule) ou session expirée.
 */
export async function messageSansSession(): Promise<string> {
  const apercu = await lireApercu();
  return apercu
    ? `Tu regardes le Planner comme ${apercu.cible.nom} : rien ne peut être modifié. Clique sur « Revenir à mon compte » pour agir.`
    : SESSION_EXPIREE;
}

async function exigerConnexion(): Promise<ActeurConnecte> {
  const session = await lireSession();
  if (session.etat === "valide") return (await lireApercu())?.cible ?? session.acteur;
  // Session périmée : on passe par la déconnexion pour effacer le cookie
  // (sinon le proxy, qui ne voit que le cookie, renverrait vers l'accueil).
  redirect(session.etat === "perimee" ? ROUTE_DECONNEXION : PAGE_CONNEXION);
}

/**
 * Exige un membre de l'équipe. Sans session : /connexion. Un client est
 * renvoyé vers son espace.
 */
export async function exigerEquipe(): Promise<ActeurConnecte> {
  const acteur = await exigerConnexion();
  if (acteur.role === "CLIENT") redirect(ACCUEIL_CLIENT);
  return acteur;
}

/** Exige un administrateur. Un collaborateur est renvoyé au tableau de bord. */
export async function exigerAdmin(): Promise<ActeurConnecte> {
  const acteur = await exigerEquipe();
  if (acteur.role !== "ADMIN") redirect(ACCUEIL_EQUIPE);
  return acteur;
}

/**
 * Exige une personne connectée pour l'espace client. L'équipe y entre aussi
 * (pour voir ce que voit le client) : ce sont les filtres de
 * lib/permissions.ts qui décident de ce qui s'affiche.
 */
export async function exigerClient(): Promise<ActeurConnecte> {
  return exigerConnexion();
}
