/**
 * Meilleurs moments (contrat, section 26) : à quelles heures de la semaine
 * l'audience d'un compte est en ligne. Fichier pur, lu par le serveur et par
 * le calendrier.
 *
 * Une grille a 7 lignes (lundi = 0 … dimanche = 6) de 24 heures (0 h … 23 h),
 * dans le fuseau du client. Les valeurs gardées sont des moyennes de personnes
 * en ligne ; l'écran les montre en pourcentage de l'heure la plus chargée de la
 * semaine (100 %).
 */
import { z } from "zod";

import { utcVersLocal } from "@planner/lib/dates";

export const JOURS_PAR_SEMAINE = 7;
export const HEURES_PAR_JOUR = 24;

/** `grille[jour][heure]`, lundi = 0. */
export type GrilleMoments = number[][];

/** D'où viennent les heures : la connexion officielle Meta, ou la fenêtre connectée du compte. */
export const SOURCES_MOMENTS = ["META", "FENETRE"] as const;
export type SourceMoments = (typeof SOURCES_MOMENTS)[number];

export const SchemaMoments = z.object({
  source: z.enum(SOURCES_MOMENTS),
  /** Fuseau dans lequel la grille est rangée. */
  fuseau: z.string().min(1).max(60),
  /** Instant du relevé (ISO). */
  releveLe: z.string().min(1).max(40),
  /** Nombre de jours de mesures réunis dans la grille. */
  jours: z.number().int().min(1).max(366),
  grille: z.array(z.array(z.number().min(0)).length(HEURES_PAR_JOUR)).length(JOURS_PAR_SEMAINE),
});
export type MomentsGardes = z.infer<typeof SchemaMoments>;

/** Clé du réglage qui garde la grille d'un compte (table `Reglage`). */
export const PREFIXE_CLE_MOMENTS = "moments_audience:";
export function cleMoments(canalId: string): string {
  return `${PREFIXE_CLE_MOMENTS}${canalId}`;
}

/** Une mesure : tant de personnes en ligne pendant l'heure qui commence à `instant`. */
export interface MesureHoraire {
  instant: Date;
  valeur: number;
}

/**
 * Réunit des mesures horaires en une grille de semaine, dans le fuseau donné :
 * chaque case est la moyenne des mesures tombées sur ce jour et cette heure.
 * Rend null s'il n'y a aucune mesure au-dessus de zéro.
 */
export function grilleDepuisMesures(
  mesures: readonly MesureHoraire[],
  fuseau: string,
): { grille: GrilleMoments; jours: number } | null {
  const sommes = Array.from({ length: JOURS_PAR_SEMAINE }, () => new Array<number>(HEURES_PAR_JOUR).fill(0));
  const nombres = Array.from({ length: JOURS_PAR_SEMAINE }, () => new Array<number>(HEURES_PAR_JOUR).fill(0));
  const jours = new Set<string>();
  let maximum = 0;
  for (const mesure of mesures) {
    if (!Number.isFinite(mesure.valeur) || mesure.valeur < 0 || Number.isNaN(mesure.instant.getTime())) continue;
    const local = utcVersLocal(mesure.instant, fuseau);
    const [annee, mois, jour] = local.slice(0, 10).split("-").map(Number);
    const heure = Number(local.slice(11, 13));
    // getUTCDay : dimanche = 0. Ici lundi = 0.
    const jourSemaine = (new Date(Date.UTC(annee, mois - 1, jour)).getUTCDay() + 6) % 7;
    sommes[jourSemaine][heure] += mesure.valeur;
    nombres[jourSemaine][heure] += 1;
    jours.add(local.slice(0, 10));
    maximum = Math.max(maximum, mesure.valeur);
  }
  if (maximum <= 0) return null;
  const grille = sommes.map((ligne, j) =>
    ligne.map((somme, h) => (nombres[j][h] > 0 ? Math.round((somme / nombres[j][h]) * 100) / 100 : 0)),
  );
  return { grille, jours: jours.size };
}

/** La grille en pourcentages entiers : 100 = l'heure la plus chargée de la semaine. Null si elle est vide. */
export function enPourcentages(grille: GrilleMoments): number[][] | null {
  const maximum = Math.max(0, ...grille.flat());
  if (maximum <= 0) return null;
  return grille.map((ligne) => ligne.map((valeur) => Math.round((valeur / maximum) * 100)));
}

/** Lit une grille gardée ; null si elle est illisible. */
export function lireMoments(valeur: string | null | undefined): MomentsGardes | null {
  if (!valeur) return null;
  try {
    const lu = SchemaMoments.safeParse(JSON.parse(valeur));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}
