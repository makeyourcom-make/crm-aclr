/**
 * Liens de connexion : demande par un contact client, lecture d'un lien sans
 * le consommer, choix du mot de passe par un membre de l'équipe invité.
 *
 * La consommation du jeton elle-même reste dans `lib/auth/jetons.ts`
 * (`consommerJeton`, appelée par le fournisseur NextAuth « lien ») : c'est elle
 * qui garantit l'usage unique.
 */
import type { Role } from "@myc/planner-prisma";

import { audit } from "@planner/lib/audit";
import { hacherMotDePasse } from "@planner/lib/auth/connexion";
import { normaliserEmail } from "@planner/lib/auth/schemas";
import { hacherJeton } from "@planner/lib/chiffrement";
import { creerLien, perimerLiens, verrouillerComptes } from "@planner/lib/comptes/commun";
import {
  FENETRE_LIENS_MINUTES,
  LIENS_MAX_PAR_FENETRE,
  premierMessage,
  SchemaEmail,
  SchemaMotDePasse,
} from "@planner/lib/comptes/regles";
import { cheminInterne } from "@planner/lib/comptes/suite";
import type { ApercuJeton } from "@planner/lib/comptes/types";
import { JETON_CONNEXION_MINUTES } from "@planner/lib/constants";
import { prisma } from "@planner/lib/db";
import { emailLienConnexion } from "@planner/lib/emails";
import { ErreurMetier } from "@planner/lib/erreurs";
import { envoyerEmail } from "@planner/lib/mailer";

const MINUTE = 60_000;

export const LIEN_REFUSE =
  "Ce lien n'est plus valable : il a déjà servi ou il a expiré. Demande à l'administrateur de t'en renvoyer un.";

// ───────────────────────── Demande d'un lien ─────────────────────────

export type SuiteDemande = "envoye" | "ignore" | "limite";

/**
 * Envoie un lien de connexion si l'adresse est celle d'un contact client
 * actif. Dans tous les autres cas (adresse inconnue, compte d'équipe, compte
 * désactivé, trop de demandes), ne fait rien et ne lève rien : l'appelant
 * affiche toujours le même message.
 *
 * Limite : pas plus de 3 liens non utilisés par compte et par quart d'heure,
 * comptés dans la table des jetons, compte verrouillé le temps du décompte
 * (des demandes simultanées ne passent pas la limite).
 *
 * La valeur renvoyée sert aux tests et au journal ; elle ne doit jamais être
 * montrée à la personne qui demande.
 */
export async function demanderLien(
  email: string,
  suite?: string | null,
  maintenant: Date = new Date(),
): Promise<SuiteDemande> {
  const adresse = SchemaEmail.safeParse(typeof email === "string" ? normaliserEmail(email) : "");
  if (!adresse.success) return "ignore";

  const compte = await prisma.user.findUnique({
    where: { email: adresse.data },
    select: { id: true, nom: true, email: true, role: true, actif: true },
  });
  if (!compte || !compte.actif || compte.role !== "CLIENT") {
    // Pas d'adresse dans le journal : elle n'appartient peut-être à personne.
    await audit("connexion.lien_ignore");
    return "ignore";
  }

  const depuis = new Date(maintenant.getTime() - FENETRE_LIENS_MINUTES * MINUTE);
  const lien = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${compte.id} FOR UPDATE`;
    const recents = await tx.jetonConnexion.count({
      where: { userId: compte.id, type: "CONNEXION", utiliseLe: null, createdAt: { gt: depuis } },
    });
    if (recents >= LIENS_MAX_PAR_FENETRE) return null;
    return creerLien(tx, compte.id, "CONNEXION", cheminInterne(suite), maintenant);
  });

  if (!lien) {
    await audit("connexion.lien_limite", { userId: compte.id });
    return "limite";
  }

  await audit("connexion.lien_envoye", { userId: compte.id });
  // Un e-mail qui ne part pas ne se dit pas non plus : la réponse reste la même.
  await envoyerEmail({
    a: compte.email,
    ...emailLienConnexion({
      nom: compte.nom,
      lien,
      minutesValidite: JETON_CONNEXION_MINUTES,
    }),
  });
  return "envoye";
}

// ───────────────────────── Lecture d'un lien ─────────────────────────

/**
 * Dit à qui appartient un lien et s'il est encore utilisable, sans le
 * consommer : la page de confirmation l'appelle à l'affichage, un robot de
 * messagerie qui prévisualise le lien ne change donc rien.
 */
export async function apercuJetonInterne(
  jeton: string,
  maintenant: Date = new Date(),
): Promise<ApercuJeton> {
  if (!jeton) return { etat: "refuse", motif: "inconnu", equipe: null };
  const ligne = await prisma.jetonConnexion.findUnique({
    where: { tokenHash: hacherJeton(jeton) },
    select: {
      type: true,
      utiliseLe: true,
      expireLe: true,
      user: { select: { nom: true, role: true, actif: true, passwordHash: true } },
    },
  });
  if (!ligne) return { etat: "refuse", motif: "inconnu", equipe: null };

  const equipe = ligne.user.role !== "CLIENT";
  if (!ligne.user.actif) return { etat: "refuse", motif: "desactive", equipe };
  if (ligne.utiliseLe !== null) return { etat: "refuse", motif: "utilise", equipe };
  if (ligne.expireLe.getTime() <= maintenant.getTime()) {
    return { etat: "refuse", motif: "expire", equipe };
  }
  return {
    etat: "valable",
    type: ligne.type,
    nom: ligne.user.nom,
    role: ligne.user.role,
    motDePasseAChoisir: equipe && ligne.type === "INVITATION",
    premiereActivation: ligne.user.passwordHash === null,
  };
}

// ───────────────────────── Choix du mot de passe ─────────────────────────

/**
 * Enregistre le mot de passe choisi par un membre de l'équipe à partir de son
 * lien d'invitation (ou de son lien « nouveau mot de passe »).
 *
 * Le lien n'est PAS consommé ici : l'appelant ouvre la session juste après
 * avec ce même lien (fournisseur NextAuth « lien »), ce qui le consomme. Les
 * autres liens d'invitation du compte sont périmés : un ancien e-mail ne
 * permet plus de changer le mot de passe.
 *
 * Lève `ErreurMetier` si le mot de passe est trop court ou si le lien n'est
 * plus valable.
 */
export async function choisirMotDePasseInterne(
  jeton: string,
  motDePasse: string,
  maintenant: Date = new Date(),
): Promise<{ role: Role }> {
  const lu = SchemaMotDePasse.safeParse(motDePasse);
  if (!lu.success) throw new ErreurMetier(premierMessage(lu.error));

  // Premier contrôle avant le hachage (coûteux) : un lien invalide est refusé tout de suite.
  const avant = await apercuJetonInterne(jeton, maintenant);
  if (avant.etat !== "valable" || !avant.motDePasseAChoisir) throw new ErreurMetier(LIEN_REFUSE);

  const passwordHash = await hacherMotDePasse(lu.data);
  const tokenHash = hacherJeton(jeton);

  const compte = await prisma.$transaction(async (tx) => {
    await verrouillerComptes(tx);
    // Le lien est verrouillé puis relu : il peut avoir servi entre-temps.
    await tx.$queryRaw`SELECT id FROM jetons_connexion WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
    const ligne = await tx.jetonConnexion.findUnique({
      where: { tokenHash },
      select: {
        type: true,
        utiliseLe: true,
        expireLe: true,
        user: { select: { id: true, role: true, actif: true } },
      },
    });
    if (
      !ligne ||
      ligne.type !== "INVITATION" ||
      ligne.utiliseLe !== null ||
      ligne.expireLe.getTime() <= maintenant.getTime() ||
      !ligne.user.actif ||
      ligne.user.role === "CLIENT"
    ) {
      throw new ErreurMetier(LIEN_REFUSE);
    }

    await tx.user.update({
      where: { id: ligne.user.id },
      // Un nouveau mot de passe lève aussi un éventuel blocage.
      data: { passwordHash, failedLoginCount: 0, lastFailedAt: null, lockedUntil: null },
    });
    await perimerLiens(tx, ligne.user.id, maintenant, tokenHash);
    return ligne.user;
  });

  await audit("compte.mot_de_passe_choisi", {
    userId: compte.id,
    entite: "User",
    entiteId: compte.id,
  });
  return { role: compte.role };
}
