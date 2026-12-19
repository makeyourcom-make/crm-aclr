/**
 * Connexion de l'équipe par e-mail et mot de passe (contrat, section 9).
 *
 * - mot de passe haché avec bcrypt ;
 * - blocage du compte 15 minutes après 5 échecs en 15 minutes ;
 * - chaque tentative laisse une trace dans le journal d'activité.
 *
 * Les contacts des clients n'ont pas de mot de passe : ils passent par un lien
 * de connexion (lib/auth/jetons.ts).
 */
import bcrypt from "bcryptjs";

import type { Role } from "@myc/planner-prisma";

import { audit } from "@planner/lib/audit";
import { normaliserEmail } from "@planner/lib/auth/schemas";
import {
  CONNEXION_BLOCAGE_MINUTES,
  CONNEXION_ECHECS_MAX,
  CONNEXION_FENETRE_MINUTES,
} from "@planner/lib/constants";
import { prisma } from "@planner/lib/db";

const MINUTE = 60_000;

/** Ce que la session retient d'un compte. */
export interface CompteConnecte {
  id: string;
  email: string;
  nom: string;
  role: Role;
  toutesLesMarques: boolean;
}

export type ResultatConnexion =
  | { ok: true; compte: CompteConnecte }
  | { ok: false; motif: "identifiants" | "bloque" };

export interface EtatEchecs {
  failedLoginCount: number;
  lastFailedAt: Date | null;
}

export interface SuiteEchec {
  failedLoginCount: number;
  lastFailedAt: Date;
  lockedUntil: Date | null;
  bloque: boolean;
}

/**
 * Calcule l'état du compte après un mot de passe faux (fonction pure).
 *
 * Les échecs se cumulent tant qu'ils se suivent à moins de 15 minutes. Au
 * cinquième, le compte est bloqué 15 minutes et le compteur repart de zéro.
 */
export function calculerEchec(etat: EtatEchecs, maintenant: Date): SuiteEchec {
  const dansLaFenetre =
    etat.lastFailedAt !== null &&
    maintenant.getTime() - etat.lastFailedAt.getTime() < CONNEXION_FENETRE_MINUTES * MINUTE;
  const compte = (dansLaFenetre ? etat.failedLoginCount : 0) + 1;
  const bloque = compte >= CONNEXION_ECHECS_MAX;
  return {
    failedLoginCount: bloque ? 0 : compte,
    lastFailedAt: maintenant,
    lockedUntil: bloque
      ? new Date(maintenant.getTime() + CONNEXION_BLOCAGE_MINUTES * MINUTE)
      : null,
    bloque,
  };
}

/** Vrai si le compte est bloqué à cet instant. */
export function estBloque(lockedUntil: Date | null, maintenant: Date): boolean {
  return lockedUntil !== null && lockedUntil.getTime() > maintenant.getTime();
}

/**
 * Enregistre un mot de passe faux, compte verrouillé le temps de l'écriture :
 * des essais envoyés en même temps comptent chacun (sans verrou, ils liraient
 * tous le même compteur et n'en feraient avancer qu'un).
 */
async function enregistrerEchec(userId: string, maintenant: Date): Promise<SuiteEchec> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const etat = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { failedLoginCount: true, lastFailedAt: true, lockedUntil: true },
    });
    // Déjà bloqué par un essai arrivé en même temps : le blocage ne bouge pas.
    if (estBloque(etat.lockedUntil, maintenant)) {
      return {
        failedLoginCount: etat.failedLoginCount,
        lastFailedAt: etat.lastFailedAt ?? maintenant,
        lockedUntil: etat.lockedUntil,
        bloque: true,
      };
    }
    const suite = calculerEchec(etat, maintenant);
    await tx.user.update({
      where: { id: userId },
      data: {
        failedLoginCount: suite.failedLoginCount,
        lastFailedAt: suite.lastFailedAt,
        lockedUntil: suite.lockedUntil,
      },
    });
    return suite;
  });
}

/**
 * Enregistre une connexion réussie, sauf si le compte vient d'être bloqué par
 * des essais simultanés : dans ce cas, même le bon mot de passe est refusé.
 */
async function enregistrerReussite(userId: string, maintenant: Date): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const etat = await tx.user.findUniqueOrThrow({
      where: { id: userId },
      select: { lockedUntil: true, actif: true },
    });
    if (!etat.actif || estBloque(etat.lockedUntil, maintenant)) return false;
    await tx.user.update({
      where: { id: userId },
      data: {
        failedLoginCount: 0,
        lastFailedAt: null,
        lockedUntil: null,
        derniereConnexionLe: maintenant,
      },
    });
    return true;
  });
}

// Hachage factice : quand le compte n'existe pas, on compare quand même, pour
// que le temps de réponse ne révèle pas quelles adresses ont un compte.
const HACHAGE_FACTICE = bcrypt.hashSync("compte-inexistant", 10);

/**
 * Vérifie un e-mail et un mot de passe.
 * Réservé à l'équipe : un contact client est refusé, même avec un mot de passe.
 */
export async function verifierMotDePasse(
  email: string,
  motDePasse: string,
  maintenant: Date = new Date(),
): Promise<ResultatConnexion> {
  const user = await prisma.user.findUnique({ where: { email: normaliserEmail(email) } });

  if (!user || !user.actif || !user.passwordHash || user.role === "CLIENT") {
    await bcrypt.compare(motDePasse, HACHAGE_FACTICE);
    return { ok: false, motif: "identifiants" };
  }

  if (estBloque(user.lockedUntil, maintenant)) {
    await audit("connexion.bloquee", { userId: user.id });
    return { ok: false, motif: "bloque" };
  }

  const correct = await bcrypt.compare(motDePasse, user.passwordHash);
  if (!correct) {
    const suite = await enregistrerEchec(user.id, maintenant);
    await audit("connexion.echec", {
      userId: user.id,
      metadata: { bloque: suite.bloque },
    });
    return { ok: false, motif: suite.bloque ? "bloque" : "identifiants" };
  }

  if (!(await enregistrerReussite(user.id, maintenant))) {
    await audit("connexion.bloquee", { userId: user.id });
    return { ok: false, motif: "bloque" };
  }
  await audit("connexion.reussie", { userId: user.id, metadata: { moyen: "mot_de_passe" } });

  return {
    ok: true,
    compte: {
      id: user.id,
      email: user.email,
      nom: user.nom,
      role: user.role,
      toutesLesMarques: user.toutesLesMarques,
    },
  };
}

/** Hache un mot de passe pour le stocker (coût 12). */
export async function hacherMotDePasse(motDePasse: string): Promise<string> {
  return bcrypt.hash(motDePasse, 12);
}
