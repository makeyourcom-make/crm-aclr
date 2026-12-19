/**
 * Clé du connecteur Claude (contrat, section 20).
 *
 *   etatCleConnecteur(acteur)      la clé du compte existe-t-elle, depuis quand, dernier usage
 *   creerCleConnecteur(acteur)     crée la clé (et remplace l'ancienne) ; la valeur n'est rendue qu'ici
 *   revoquerCleConnecteur(acteur)  supprime la clé : le connecteur est coupé tout de suite
 *   acteurDepuisCle(valeur)        à chaque appel du connecteur : la clé → la personne qui agit
 *
 * La clé ouvre le Planner au nom de la personne qui l'a créée, avec ses droits
 * du moment (relus en base à chaque appel). Elle est gardée sous forme
 * d'empreinte dans la table `Reglage` (clé `connecteur_cle:<empreinte>`) : la
 * valeur n'est montrée qu'une fois, à la création, et ne peut plus être relue.
 * Une seule clé par compte ; en créer une nouvelle coupe l'ancienne.
 *
 * Réservé à l'administrateur. Rien de la clé ne va dans le journal d'activité.
 */
import { audit } from "@planner/lib/audit";
import { genererJeton, hacherJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces } from "@planner/lib/erreurs";
import { estAdmin, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

/** Début de toute clé : la reconnaître d'un coup d'œil, et écarter le reste sans lire la base. */
export const PREFIXE_CLE = "myc_";
const PREFIXE_REGLAGE = "connecteur_cle:";
const FORME_CLE = /^myc_[A-Za-z0-9_-]{43}$/;
/** L'heure du dernier usage n'est réécrite qu'une fois par tranche de cinq minutes. */
const PAS_DERNIER_USAGE_MS = 5 * 60 * 1000;
/** Ajouté au nom de la personne dans l'historique des publications. */
export const SUFFIXE_NOM = " (via Claude)";

interface FicheCle {
  userId: string;
  /** Quatre derniers caractères, pour reconnaître la clé à l'écran. */
  fin: string;
  creeLe: string;
  dernierUsageLe: string | null;
}

export interface EtatCleConnecteur {
  existe: boolean;
  fin: string | null;
  creeLe: string | null;
  dernierUsageLe: string | null;
}

function exigerAdministrateur(acteur: Acteur): asserts acteur is ActeurUtilisateur {
  if (!estAdmin(acteur)) {
    throw new ErreurAcces("interdit", "La clé du connecteur est réservée à l'administrateur.");
  }
}

function lireFiche(valeur: string): FicheCle | null {
  try {
    const lu: unknown = JSON.parse(valeur);
    if (typeof lu !== "object" || lu === null) return null;
    const f = lu as Record<string, unknown>;
    if (typeof f.userId !== "string" || typeof f.fin !== "string" || typeof f.creeLe !== "string") return null;
    return {
      userId: f.userId,
      fin: f.fin,
      creeLe: f.creeLe,
      dernierUsageLe: typeof f.dernierUsageLe === "string" ? f.dernierUsageLe : null,
    };
  } catch {
    return null;
  }
}

async function fichesDuCompte(userId: string): Promise<{ cle: string; fiche: FicheCle }[]> {
  const lignes = await prisma.reglage.findMany({
    where: { cle: { startsWith: PREFIXE_REGLAGE } },
    select: { cle: true, valeur: true },
  });
  return lignes
    .map((ligne) => ({ cle: ligne.cle, fiche: lireFiche(ligne.valeur) }))
    .filter((l): l is { cle: string; fiche: FicheCle } => l.fiche !== null && l.fiche.userId === userId);
}

/** État de la clé du compte, sans jamais rendre sa valeur. */
export async function etatCleConnecteur(acteur: Acteur): Promise<EtatCleConnecteur> {
  exigerAdministrateur(acteur);
  const [premiere] = await fichesDuCompte(acteur.id);
  if (!premiere) return { existe: false, fin: null, creeLe: null, dernierUsageLe: null };
  const { fiche } = premiere;
  return { existe: true, fin: fiche.fin, creeLe: fiche.creeLe, dernierUsageLe: fiche.dernierUsageLe };
}

/**
 * Crée la clé du compte et rend sa valeur, une seule fois. Une clé déjà
 * existante est remplacée : l'ancienne cesse de fonctionner aussitôt.
 */
export async function creerCleConnecteur(
  acteur: Acteur,
  maintenant: Date = new Date(),
): Promise<{ valeur: string; etat: EtatCleConnecteur }> {
  exigerAdministrateur(acteur);
  const valeur = `${PREFIXE_CLE}${genererJeton()}`;
  const fiche: FicheCle = {
    userId: acteur.id,
    fin: valeur.slice(-4),
    creeLe: maintenant.toISOString(),
    dernierUsageLe: null,
  };
  const anciennes = await fichesDuCompte(acteur.id);
  await prisma.$transaction([
    prisma.reglage.deleteMany({ where: { cle: { in: anciennes.map((a) => a.cle) } } }),
    prisma.reglage.create({
      data: {
        cle: `${PREFIXE_REGLAGE}${hacherJeton(valeur)}`,
        valeur: JSON.stringify(fiche),
        majParId: acteur.id,
      },
    }),
  ]);
  await audit(anciennes.length > 0 ? "connecteur.cle_remplacee" : "connecteur.cle_creee", {
    userId: acteur.id,
    entite: "Reglage",
    entiteId: "connecteur_cle",
  });
  return {
    valeur,
    etat: { existe: true, fin: fiche.fin, creeLe: fiche.creeLe, dernierUsageLe: null },
  };
}

/** Supprime la clé du compte. Vrai si une clé existait. */
export async function revoquerCleConnecteur(acteur: Acteur): Promise<boolean> {
  exigerAdministrateur(acteur);
  const anciennes = await fichesDuCompte(acteur.id);
  if (anciennes.length === 0) return false;
  await prisma.reglage.deleteMany({ where: { cle: { in: anciennes.map((a) => a.cle) } } });
  await audit("connecteur.cle_supprimee", {
    userId: acteur.id,
    entite: "Reglage",
    entiteId: "connecteur_cle",
  });
  return true;
}

/** Valeur portée par l'en-tête `Authorization: Bearer …` ; null si l'en-tête n'a pas cette forme. */
export function cleDepuisEnTete(enTete: string | null | undefined): string | null {
  const lu = /^Bearer\s+(\S+)$/i.exec((enTete ?? "").trim());
  return lu ? lu[1] : null;
}

/**
 * La personne qui agit derrière une clé, ou null si la clé n'ouvre rien
 * (forme inconnue, clé supprimée, compte désactivé ou qui n'est plus
 * administrateur). Les droits sont ceux du compte au moment de l'appel.
 *
 * La recherche se fait sur l'empreinte de la clé, qui est la clé primaire de
 * la ligne : aucune comparaison de secret caractère par caractère.
 */
export async function acteurDepuisCle(
  valeur: string | null | undefined,
  maintenant: Date = new Date(),
): Promise<ActeurUtilisateur | null> {
  if (!valeur || !FORME_CLE.test(valeur)) return null;
  const cle = `${PREFIXE_REGLAGE}${hacherJeton(valeur)}`;
  const ligne = await prisma.reglage.findUnique({ where: { cle }, select: { valeur: true } });
  const fiche = ligne ? lireFiche(ligne.valeur) : null;
  if (!fiche) return null;

  const user = await prisma.user.findUnique({
    where: { id: fiche.userId },
    select: { id: true, nom: true, role: true, toutesLesMarques: true, actif: true },
  });
  if (!user || !user.actif || user.role !== "ADMIN") return null;

  const dernier = fiche.dernierUsageLe ? Date.parse(fiche.dernierUsageLe) : 0;
  if (!Number.isFinite(dernier) || maintenant.getTime() - dernier >= PAS_DERNIER_USAGE_MS) {
    // Simple repère pour l'écran : son échec ne doit pas faire échouer l'appel.
    await prisma.reglage
      .update({
        where: { cle },
        data: { valeur: JSON.stringify({ ...fiche, dernierUsageLe: maintenant.toISOString() }) },
      })
      .catch(() => undefined);
  }

  return {
    type: "utilisateur",
    id: user.id,
    nom: `${user.nom}${SUFFIXE_NOM}`,
    role: user.role,
    toutesLesMarques: user.toutesLesMarques,
  };
}
