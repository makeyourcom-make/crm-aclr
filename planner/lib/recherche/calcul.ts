/**
 * Calculs sur les chiffres de recherche Google d'un site (contrat, section 23).
 * Fonctions pures : ni base ni réseau.
 *
 *   clics        nombre de clics sur un résultat de Google qui mène au site
 *   impressions  nombre de fois où le site est apparu dans les résultats
 *   taux de clic clics ÷ impressions, en pour cent
 *   position     place moyenne dans les résultats (1 = tout en haut) ; sur
 *                plusieurs jours, chaque jour pèse selon ses impressions
 */
import type { ChiffresRecherche, JourRecherche } from "@planner/lib/recherche/api";
import type { Point } from "@planner/lib/statistiques/calcul";

export interface TotauxRecherche {
  clics: number;
  impressions: number;
  /** En pour cent, à une décimale ; null sans impression. */
  tauxDeClic: number | null;
  /** À une décimale ; null sans impression. */
  position: number | null;
  /** Jours pour lesquels Google a rendu des chiffres. */
  jours: number;
}

/** Clics ÷ impressions, en pour cent à une décimale ; null sans impression. */
export function tauxDeClic(clics: number, impressions: number): number | null {
  if (impressions <= 0) return null;
  return Math.round((clics / impressions) * 1000) / 10;
}

/** Totaux d'une suite de jours (ou de lignes). La position est pondérée par les impressions. */
export function totauxRecherche(lignes: readonly ChiffresRecherche[]): TotauxRecherche {
  let clics = 0;
  let impressions = 0;
  let poids = 0;
  let sommePositions = 0;
  for (const ligne of lignes) {
    clics += ligne.clics;
    impressions += ligne.impressions;
    if (ligne.position !== null && ligne.impressions > 0) {
      poids += ligne.impressions;
      sommePositions += ligne.position * ligne.impressions;
    }
  }
  return {
    clics,
    impressions,
    tauxDeClic: tauxDeClic(clics, impressions),
    position: poids > 0 ? Math.round((sommePositions / poids) * 10) / 10 : null,
    jours: lignes.length,
  };
}

export interface SeriesRecherche {
  clics: Point[];
  impressions: Point[];
  position: Point[];
}

/**
 * Les chiffres alignés sur les jours d'une période. Un jour que Google ne rend
 * pas vaut zéro s'il est entouré de jours connus (le site n'est pas apparu ce
 * jour-là) et `null` après le dernier jour connu (Google n'a pas encore fini de
 * compter) ou avant le premier.
 */
export function seriesRecherche(jours: readonly string[], lus: readonly JourRecherche[]): SeriesRecherche {
  const parJour = new Map(lus.map((j) => [j.jour, j]));
  const premier = lus.length > 0 ? lus[0].jour : null;
  const dernier = lus.length > 0 ? lus[lus.length - 1].jour : null;
  const dans = (jour: string) => premier !== null && dernier !== null && jour >= premier && jour <= dernier;
  return {
    clics: jours.map((jour) => ({ jour, valeur: parJour.get(jour)?.clics ?? (dans(jour) ? 0 : null) })),
    impressions: jours.map((jour) => ({ jour, valeur: parJour.get(jour)?.impressions ?? (dans(jour) ? 0 : null) })),
    position: jours.map((jour) => ({ jour, valeur: parJour.get(jour)?.position ?? null })),
  };
}

/** « 3,4 % » ; tiret sans chiffre. */
export function formatTaux(taux: number | null): string {
  return taux === null ? "-" : `${taux.toFixed(1).replace(".", ",")} %`;
}

/** « 12,3 » ; tiret sans chiffre. */
export function formatPosition(position: number | null): string {
  return position === null ? "-" : position.toFixed(1).replace(".", ",");
}

/**
 * Chemin lisible d'une page pour un tableau : « /actualites/mon-article/ » au
 * lieu de l'adresse entière. Une adresse illisible est rendue telle quelle.
 */
export function cheminDePage(adresse: string): string {
  try {
    const lue = new URL(adresse);
    return `${decodeURI(lue.pathname)}${lue.search}` || "/";
  } catch {
    return adresse;
  }
}
