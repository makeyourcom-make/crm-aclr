/**
 * Briques communes du module des comptes : lecture d'un compte, passage en
 * vue, gardes d'accès, verrou des opérations d'administration, fabrication
 * des liens d'invitation.
 *
 * Rien de ce qui est lu ici ne sort tel quel : `passwordHash` et `lockedUntil`
 * ne servent qu'à calculer deux booléens de la vue.
 */
import type { Prisma, TypeJeton } from "@myc/planner-prisma";

import { estBloque } from "@planner/lib/auth/connexion";
import { dureeJeton, lienDeConnexion } from "@planner/lib/auth/jetons";
import { genererJeton, hacherJeton } from "@planner/lib/chiffrement";
import { ajouterSuite } from "@planner/lib/comptes/suite";
import type { CompteEquipe, CompteVue, ContactVue } from "@planner/lib/comptes/types";
import { prisma } from "@planner/lib/db";
import type { Email } from "@planner/lib/emails";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { envoyerEmail } from "@planner/lib/mailer";
import { estEquipe, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import { modeEmailActif } from "@planner/lib/reglages";

export type Tx = Prisma.TransactionClient;

export const INTROUVABLE_COMPTE = "Ce compte est introuvable. Recharge la page.";

// ───────────────────────── Lecture ─────────────────────────

export const SELECTION_COMPTE = {
  id: true,
  nom: true,
  email: true,
  role: true,
  actif: true,
  toutesLesMarques: true,
  derniereConnexionLe: true,
  passwordHash: true,
  lockedUntil: true,
  appartenances: {
    select: { droit: true, marque: { select: { id: true, nom: true } } },
  },
  jetons: {
    where: { type: "INVITATION", utiliseLe: null },
    select: { expireLe: true },
  },
} satisfies Prisma.UserSelect;

export type CompteLu = Prisma.UserGetPayload<{ select: typeof SELECTION_COMPTE }>;

const comparer = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

/** Ordre alphabétique français, sans tenir compte des accents ni de la casse. */
export function comparerNoms(a: string, b: string): number {
  return comparer.compare(a, b);
}

/**
 * Le compte a-t-il déjà servi ? Équipe : un mot de passe a été choisi.
 * Contact client : la personne s'est connectée au moins une fois.
 */
function estActive(compte: CompteLu): boolean {
  return compte.role === "CLIENT"
    ? compte.derniereConnexionLe !== null
    : compte.passwordHash !== null;
}

/**
 * Parmi ces adresses, celles dont le dernier e-mail n'est pas parti : refusé
 * par le service d'envoi, ou simulé alors que l'envoi réel est actif
 * aujourd'hui (la personne n'a donc rien reçu).
 */
export async function adressesNonServies(adresses: string[]): Promise<Set<string>> {
  if (adresses.length === 0) return new Set();
  const [mode, derniers] = await Promise.all([
    modeEmailActif(),
    prisma.emailLog.findMany({
      where: { destinataire: { in: adresses } },
      orderBy: { createdAt: "desc" },
      distinct: ["destinataire"],
      select: { destinataire: true, ok: true, mode: true },
    }),
  ]);
  return new Set(
    derniers
      .filter((e) => !e.ok || (mode === "reel" && e.mode === "ESSAI"))
      .map((e) => e.destinataire),
  );
}

export function versCompte(
  compte: CompteLu,
  maintenant: Date = new Date(),
  nonServies: ReadonlySet<string> = new Set(),
): CompteEquipe {
  // Un compte d'équipe sans mot de passe attend forcément son invitation ; un
  // contact client n'est « invité » que si un lien d'invitation lui a été envoyé.
  const invitationEnAttente =
    !estActive(compte) && (compte.role !== "CLIENT" || compte.jetons.length > 0);
  const lienValable = compte.jetons.some((j) => j.expireLe.getTime() > maintenant.getTime());

  // Administrateur : toujours tout. Contact client : toujours ses clients.
  const toutesLesMarques =
    compte.role === "ADMIN" ? true : compte.role === "CLIENT" ? false : compte.toutesLesMarques;

  return {
    id: compte.id,
    nom: compte.nom,
    email: compte.email,
    role: compte.role,
    actif: compte.actif,
    toutesLesMarques,
    // Avec l'accès à tous les clients, la liste n'a pas de sens : elle reste vide.
    marques: toutesLesMarques
      ? []
      : compte.appartenances
          .map((a) => ({ id: a.marque.id, nom: a.marque.nom, droit: a.droit }))
          .sort((a, b) => comparerNoms(a.nom, b.nom)),
    derniereConnexionLe: compte.derniereConnexionLe?.toISOString() ?? null,
    invitationEnAttente,
    bloque: estBloque(compte.lockedUntil, maintenant),
    invitationExpiree: invitationEnAttente && !lienValable,
    invitationNonPartie: invitationEnAttente && nonServies.has(compte.email),
  };
}

export function versContact(
  compte: CompteLu,
  droit: ContactVue["droit"],
  maintenant: Date = new Date(),
  nonServies: ReadonlySet<string> = new Set(),
): ContactVue {
  const vue = versCompte(compte, maintenant, nonServies);
  return {
    userId: vue.id,
    nom: vue.nom,
    email: vue.email,
    droit,
    actif: vue.actif,
    derniereConnexionLe: vue.derniereConnexionLe,
    invitationEnAttente: vue.invitationEnAttente,
    invitationNonPartie: vue.invitationNonPartie,
  };
}

export async function lireCompte(
  client: Tx | typeof prisma,
  userId: string,
): Promise<CompteLu | null> {
  if (!userId) return null;
  return client.user.findUnique({ where: { id: userId }, select: SELECTION_COMPTE });
}

// ───────────────────────── Gardes ─────────────────────────

/** Exige un membre de l'équipe (administrateur ou collaborateur). */
export function exigerActeurEquipe(acteur: Acteur): ActeurUtilisateur {
  if (!estEquipe(acteur)) {
    throw new ErreurAcces("interdit", "Cette action est réservée à l'équipe.");
  }
  return acteur;
}

/** Exige un administrateur. */
export function exigerActeurAdmin(acteur: Acteur): ActeurUtilisateur {
  if (acteur.type !== "utilisateur" || acteur.role !== "ADMIN") {
    throw new ErreurAcces("interdit", "Seul un administrateur peut gérer les comptes.");
  }
  return acteur;
}

/**
 * Sérialise les opérations d'administration des comptes (rôle, activation,
 * mot de passe choisi) : verrou PostgreSQL tenu jusqu'à la fin de la
 * transaction. Deux administrateurs qui se désactivent l'un l'autre au même
 * instant passent l'un après l'autre, et le second est refusé.
 */
export async function verrouillerComptes(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('myc-planner.comptes'))`;
}

/**
 * Revérifie en base, sous verrou, que la personne qui agit est toujours un
 * administrateur actif (sa session peut dater d'avant un changement).
 */
export async function exigerAdminEnBase(tx: Tx, acteur: ActeurUtilisateur): Promise<void> {
  const ligne = await tx.user.findUnique({
    where: { id: acteur.id },
    select: { role: true, actif: true },
  });
  if (!ligne || !ligne.actif || ligne.role !== "ADMIN") {
    throw new ErreurAcces("interdit", "Seul un administrateur peut gérer les comptes.");
  }
}

// ───────────────────────── Vues du contrat ─────────────────────────

/** Vue du contrat, sans le champ réservé à la page « Équipe ». */
export function versVueContrat(compte: CompteEquipe): CompteVue {
  return {
    id: compte.id,
    nom: compte.nom,
    email: compte.email,
    role: compte.role,
    actif: compte.actif,
    toutesLesMarques: compte.toutesLesMarques,
    marques: compte.marques,
    derniereConnexionLe: compte.derniereConnexionLe,
    invitationEnAttente: compte.invitationEnAttente,
    bloque: compte.bloque,
  };
}

// ───────────────────────── E-mails ─────────────────────────

/**
 * L'action a réussi en base, mais l'e-mail n'a pas pu partir. Le message dit
 * ce qui est fait et ce qu'il reste à faire : l'écran doit se rafraîchir.
 */
export class ErreurEnvoi extends ErreurMetier {
  constructor(message: string) {
    super(message);
    this.name = "ErreurEnvoi";
  }
}

/** Envoie un e-mail du module ; lève `ErreurEnvoi` avec `siEchec` s'il ne part pas. */
export async function envoyerOuSignaler(
  destinataire: string,
  email: Email,
  siEchec: string,
): Promise<void> {
  const envoi = await envoyerEmail({ a: destinataire, ...email });
  if (!envoi.ok) throw new ErreurEnvoi(siEchec);
}

/** Périme les liens encore valables d'un compte (désactivation, mot de passe choisi). */
export async function perimerLiens(
  tx: Tx,
  userId: string,
  maintenant: Date,
  sauf?: string,
): Promise<void> {
  await tx.jetonConnexion.updateMany({
    where: {
      userId,
      utiliseLe: null,
      expireLe: { gt: maintenant },
      ...(sauf ? { tokenHash: { not: sauf } } : {}),
    },
    data: { expireLe: maintenant },
  });
}

// ───────────────────────── Liens ─────────────────────────

/**
 * Crée un jeton dans la transaction en cours et renvoie le lien à envoyer.
 * Même règle que `creerJeton` (lib/auth/jetons.ts) : seul le hachage est
 * stocké, le jeton en clair ne vit que dans le lien.
 */
export async function creerLien(
  tx: Tx | typeof prisma,
  userId: string,
  type: TypeJeton,
  suite: string | null,
  maintenant: Date = new Date(),
): Promise<string> {
  const jeton = genererJeton();
  await tx.jetonConnexion.create({
    data: {
      userId,
      tokenHash: hacherJeton(jeton),
      type,
      expireLe: new Date(maintenant.getTime() + dureeJeton(type)),
      createdAt: maintenant,
    },
  });
  return ajouterSuite(lienDeConnexion(jeton), suite);
}
