/**
 * Liens magiques à usage unique (contrat, section 9).
 *
 * - connexion d'un contact client : valable 30 minutes ;
 * - invitation : valable 7 jours.
 *
 * Seul le hachage SHA-256 du jeton est stocké. Le jeton en clair n'existe que
 * dans le lien envoyé par e-mail : il n'est renvoyé qu'une fois, à la création.
 */
import type { TypeJeton } from "@myc/planner-prisma";

import { audit } from "@planner/lib/audit";
import type { CompteConnecte } from "@planner/lib/auth/connexion";
import { genererJeton, hacherJeton } from "@planner/lib/chiffrement";
import { urlApplication } from "@planner/lib/config";
import { JETON_CONNEXION_MINUTES, JETON_INVITATION_JOURS } from "@planner/lib/constants";
import { prisma } from "@planner/lib/db";

const MINUTE = 60_000;

/** Durée de validité d'un jeton, en millisecondes. */
export function dureeJeton(type: TypeJeton): number {
  return type === "INVITATION"
    ? JETON_INVITATION_JOURS * 24 * 60 * MINUTE
    : JETON_CONNEXION_MINUTES * MINUTE;
}

/**
 * Crée un jeton pour un compte et renvoie le jeton EN CLAIR, une seule fois.
 * À glisser dans un lien avec `lienDeConnexion`, jamais dans un journal.
 */
export async function creerJeton(
  userId: string,
  type: TypeJeton = "CONNEXION",
  maintenant: Date = new Date(),
): Promise<{ jeton: string; expireLe: Date }> {
  const jeton = genererJeton();
  const expireLe = new Date(maintenant.getTime() + dureeJeton(type));
  await prisma.jetonConnexion.create({
    data: { userId, tokenHash: hacherJeton(jeton), type, expireLe },
  });
  return { jeton, expireLe };
}

/**
 * Lien absolu à envoyer par e-mail. Il ouvre la page de confirmation : la
 * session n'est créée qu'au clic sur « Se connecter », pour qu'un robot de
 * messagerie qui prévisualise le lien ne le consomme pas.
 */
export function lienDeConnexion(jeton: string): string {
  return `${urlApplication()}/connexion/lien?jeton=${encodeURIComponent(jeton)}`;
}

/**
 * Consomme un jeton : s'il est connu, non utilisé et non expiré, il est marqué
 * utilisé et le compte est renvoyé. Tout se passe dans une seule transaction :
 * deux clics simultanés ne peuvent pas ouvrir deux sessions.
 */
export async function consommerJeton(
  jeton: string,
  maintenant: Date = new Date(),
): Promise<CompteConnecte | null> {
  if (!jeton) return null;
  const tokenHash = hacherJeton(jeton);

  // Un membre de l'équipe invité doit d'abord choisir son mot de passe (page
  // /connexion/lien). Tant qu'il n'en a pas, son lien n'ouvre pas de session et
  // n'est pas consommé : sinon le compte resterait sans mot de passe.
  const avant = await prisma.jetonConnexion.findUnique({
    where: { tokenHash },
    select: { user: { select: { role: true, passwordHash: true } } },
  });
  if (avant && avant.user.role !== "CLIENT" && !avant.user.passwordHash) {
    await audit("connexion.lien_refuse");
    return null;
  }

  const compte = await prisma.$transaction(async (tx) => {
    // Mise à jour conditionnelle : une seule requête peut gagner.
    const marque = await tx.jetonConnexion.updateMany({
      where: { tokenHash, utiliseLe: null, expireLe: { gt: maintenant } },
      data: { utiliseLe: maintenant },
    });
    if (marque.count !== 1) return null;

    const ligne = await tx.jetonConnexion.findUnique({
      where: { tokenHash },
      select: { user: true },
    });
    const user = ligne?.user;
    if (!user || !user.actif) return null;

    await tx.user.update({
      where: { id: user.id },
      data: { derniereConnexionLe: maintenant },
    });

    return {
      id: user.id,
      email: user.email,
      nom: user.nom,
      role: user.role,
      toutesLesMarques: user.toutesLesMarques,
    } satisfies CompteConnecte;
  });

  if (compte) {
    await audit("connexion.reussie", { userId: compte.id, metadata: { moyen: "lien" } });
  } else {
    await audit("connexion.lien_refuse");
  }
  return compte;
}

/** Un jeton est-il encore utilisable ? (sans le consommer : pour la page de confirmation) */
export async function jetonUtilisable(
  jeton: string,
  maintenant: Date = new Date(),
): Promise<boolean> {
  if (!jeton) return false;
  const ligne = await prisma.jetonConnexion.findUnique({
    where: { tokenHash: hacherJeton(jeton) },
    select: { utiliseLe: true, expireLe: true, user: { select: { actif: true } } },
  });
  return (
    !!ligne &&
    ligne.utiliseLe === null &&
    ligne.expireLe.getTime() > maintenant.getTime() &&
    ligne.user.actif
  );
}
