/**
 * Calculs de l'écran « Statistiques » (contrat, section 19). Fonctions pures :
 * ni base ni réseau, tout se teste sans décor.
 *
 * Un jour est une clé « 2026-12-08 » (jour en heure suisse). Une série est une
 * liste de valeurs alignée sur une liste de jours ; `null` = pas de chiffre.
 */
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { utcVersLocal } from "@planner/lib/dates";

/** Les contenus comptés dans les « interactions » sont ceux des 28 derniers jours. */
export const FENETRE_INTERACTIONS_JOURS = 28;

export type Mesure = "abonnes" | "vuesTotales" | "interactions" | "contenus" | "vuesJour" | "portee";

export interface Releve {
  jour: string;
  abonnes: number | null;
  vuesTotales: number | null;
  interactions: number | null;
  contenus: number | null;
  /** Vues de ce jour-là (ne se reporte pas au lendemain). */
  vuesJour: number | null;
  /** Comptes touchés ce jour-là (ne se reporte pas, ne s'additionne pas d'un jour à l'autre). */
  portee: number | null;
}

export interface Point {
  /** Le jour, ou le premier jour d'une tranche (semaine, mois). */
  jour: string;
  valeur: number | null;
  /** Dernier jour de la tranche, quand le point couvre plusieurs jours. */
  fin?: string;
}

/** Ce que couvre une colonne d'un graphique. */
export type Pas = "jour" | "semaine" | "mois";

/** Jour (heure suisse) d'un instant : « 2026-12-08 ». */
export function cleDuJour(date: Date, fuseau: string = FUSEAU_PAR_DEFAUT): string {
  return utcVersLocal(date, fuseau).slice(0, 10);
}

/** La clé d'un jour, rangée comme une date (minuit UTC) : forme de la colonne `jour`. */
export function dateDeCle(cle: string): Date {
  return new Date(`${cle}T00:00:00.000Z`);
}

export function cleDeDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function decalerJour(cle: string, jours: number): string {
  const date = dateDeCle(cle);
  date.setUTCDate(date.getUTCDate() + jours);
  return cleDeDate(date);
}

/** Les `nombre` jours qui finissent à `fin` (compris), du plus ancien au plus récent. */
export function joursDeLaPeriode(fin: string, nombre: number): string[] {
  return Array.from({ length: nombre }, (_, i) => decalerJour(fin, i - (nombre - 1)));
}

/**
 * Valeur connue chaque jour : celle du dernier relevé à ce jour (un relevé
 * manqué ne fait pas un trou). Avant le premier relevé : `null`, ou, avec
 * `rembourrer`, la valeur du premier relevé (pour qu'un compte qui arrive en
 * cours de période ne fasse pas un saut dans un total).
 *
 * `releves` est trié du plus ancien au plus récent et peut commencer avant `jours[0]`.
 */
export function serieReportee(
  jours: readonly string[],
  releves: readonly Releve[],
  mesure: Mesure,
  rembourrer = false,
): (number | null)[] {
  const connus = releves.filter((r) => r[mesure] !== null);
  if (connus.length === 0) return jours.map(() => null);
  let curseur = 0;
  let courante: number | null = null;
  return jours.map((jour) => {
    while (curseur < connus.length && connus[curseur].jour <= jour) {
      courante = connus[curseur][mesure];
      curseur++;
    }
    if (courante !== null) return courante;
    return rembourrer ? connus[0][mesure] : null;
  });
}

/**
 * Valeur propre à chaque jour (vues du jour, portée du jour) : celle du relevé
 * de ce jour-là, `null` s'il n'y en a pas. Rien n'est reporté d'un jour à l'autre.
 */
export function serieDuJour(jours: readonly string[], releves: readonly Releve[], mesure: Mesure): (number | null)[] {
  const parJour = new Map(releves.map((r) => [r.jour, r[mesure]]));
  return jours.map((jour) => parJour.get(jour) ?? null);
}

/** Moyenne des jours qui ont un chiffre, arrondie ; `null` si aucun n'en a. */
export function moyenne(serie: readonly (number | null)[]): number | null {
  const connus = serie.filter((v): v is number => v !== null);
  return connus.length === 0 ? null : Math.round(connus.reduce((a, b) => a + b, 0) / connus.length);
}

/** Écart entre la dernière et la première valeur connues ; `null` s'il n'y a pas deux jours de chiffres. */
export function evolution(serie: readonly (number | null)[]): number | null {
  const premier = serie.findIndex((v) => v !== null);
  if (premier === -1) return null;
  let dernier = premier;
  for (let i = serie.length - 1; i > premier; i--) {
    if (serie[i] !== null) {
      dernier = i;
      break;
    }
  }
  if (dernier === premier) return null;
  return (serie[dernier] as number) - (serie[premier] as number);
}

/** Dernière valeur connue de la série. */
export function derniereValeur(serie: readonly (number | null)[]): number | null {
  for (let i = serie.length - 1; i >= 0; i--) if (serie[i] !== null) return serie[i];
  return null;
}

/**
 * Gain de chaque jour pour un compteur qui ne fait que monter (vues totales) :
 * écart avec la veille. `null` si l'un des deux jours manque ; jamais négatif
 * (une plateforme qui retire des vues ne fait pas un jour « à moins 12 »).
 */
export function gainsParJour(serie: readonly (number | null)[]): (number | null)[] {
  return serie.map((valeur, i) => {
    const veille = i > 0 ? serie[i - 1] : null;
    if (valeur === null || veille === null) return null;
    return Math.max(0, valeur - veille);
  });
}

/** Somme, jour par jour, de plusieurs séries ; `null` les jours où aucune n'a de chiffre. */
export function additionner(series: readonly (readonly (number | null)[])[], longueur: number): (number | null)[] {
  return Array.from({ length: longueur }, (_, i) => {
    let somme: number | null = null;
    for (const serie of series) {
      const v = serie[i];
      if (v !== null && v !== undefined) somme = (somme ?? 0) + v;
    }
    return somme;
  });
}

/** Somme d'une série ; `null` si elle ne contient aucun chiffre. */
export function somme(serie: readonly (number | null)[]): number | null {
  let total: number | null = null;
  for (const v of serie) if (v !== null) total = (total ?? 0) + v;
  return total;
}

/** Le pas des colonnes d'un graphique : au-delà de trois mois, une colonne par jour ne se lit plus. */
export function pasPour(nombreJours: number): Pas {
  if (nombreJours <= 92) return "jour";
  return nombreJours <= 190 ? "semaine" : "mois";
}

/**
 * Regroupe des points par semaine (sept jours, comptés depuis la fin : seule la
 * première tranche peut être plus courte) ou par mois du calendrier. « somme »
 * pour ce qui se compte (vues, publications), « moyenne » pour ce qui ne
 * s'additionne pas d'un jour à l'autre (portée). Une tranche sans aucun chiffre
 * reste `null`.
 */
export function regrouper(points: readonly Point[], pas: Pas, mode: "somme" | "moyenne"): Point[] {
  if (pas === "jour" || points.length === 0) return points.map((p) => ({ ...p }));
  const tranches: Point[][] = [];
  if (pas === "semaine") {
    const premiere = points.length % 7;
    if (premiere > 0) tranches.push(points.slice(0, premiere));
    for (let i = premiere; i < points.length; i += 7) tranches.push(points.slice(i, i + 7));
  } else {
    for (const point of points) {
      const derniere = tranches[tranches.length - 1];
      if (derniere && derniere[0].jour.slice(0, 7) === point.jour.slice(0, 7)) derniere.push(point);
      else tranches.push([point]);
    }
  }
  return tranches.map((tranche) => {
    const valeurs = tranche.map((p) => p.valeur);
    return {
      jour: tranche[0].jour,
      fin: tranche[tranche.length - 1].jour,
      valeur: mode === "somme" ? somme(valeurs) : moyenne(valeurs),
    };
  });
}

/** Écart en pour cent entre deux chiffres, arrondi ; `null` si le chiffre de départ est nul ou manque. */
export function variation(actuel: number | null, avant: number | null): number | null {
  if (actuel === null || avant === null || avant === 0) return null;
  return Math.round(((actuel - avant) / avant) * 100);
}

/**
 * « chiffres sur 55 des 365 jours comparés » quand une série jour par jour ne
 * couvre qu'une partie de sa période (l'historique d'une plateforme ne remonte
 * pas assez loin) : une somme sur 55 jours ne se compare pas à une somme sur
 * 365. `null` si la série couvre sa période, à un dixième près.
 */
export function couverturePartielle(points: readonly Point[]): string | null {
  const connus = points.filter((p) => p.valeur !== null).length;
  if (points.length === 0 || connus >= points.length * 0.9) return null;
  return `chiffres sur ${connus} des ${points.length} jours comparés`;
}

export function enPoints(jours: readonly string[], serie: readonly (number | null)[]): Point[] {
  return jours.map((jour, i) => ({ jour, valeur: serie[i] ?? null }));
}

/** « +12 », « -3 », « 0 » : un écart avec son signe, au format suisse. */
export function formatEcart(ecart: number): string {
  const absolu = new Intl.NumberFormat("de-CH").format(Math.abs(ecart)).replace(/[’‘]/g, "'");
  if (ecart > 0) return `+${absolu}`;
  if (ecart < 0) return `-${absolu}`;
  return "0";
}
