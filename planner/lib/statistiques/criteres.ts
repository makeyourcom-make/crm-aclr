/**
 * Critères de l'écran « Statistiques » : période, comparaison, client, réseau.
 * Ils vivent dans l'adresse, pour qu'une vue se garde en favori. Fichier sans
 * accès à la base : il sert aussi aux composants du navigateur.
 *
 * La période est soit un nombre de jours qui finit aujourd'hui (`jours`), soit
 * deux dates choisies au calendrier (`du`, `au`). Elle peut être comparée à une
 * autre : celle qui la précède, la même un an avant, ou deux autres dates.
 */
import type { Reseau } from "@myc/planner-prisma";

import { LISTE_RESEAUX } from "@planner/lib/reseaux";
import { dateDeCle, decalerJour } from "@planner/lib/statistiques/calcul";

export const PERIODES_STATS = [7, 30, 90, 180, 365] as const;
export type PeriodeStats = (typeof PERIODES_STATS)[number];

/** Une période au choix ne dépasse pas un an (année bissextile comprise). */
export const JOURS_MAX_PERIODE = 366;

export const COMPARAISONS_STATS = ["precedente", "annee", "choisie"] as const;
export type ComparaisonStats = (typeof COMPARAISONS_STATS)[number];

export interface ChoixPeriodeStats {
  jours: PeriodeStats;
  /** Période au choix : les deux bornes (« 2026-11-01 »), sinon `jours` s'applique. */
  du?: string | null;
  au?: string | null;
  comparer?: ComparaisonStats | null;
  /** Bornes de la période comparée quand `comparer` vaut « choisie ». */
  compareDu?: string | null;
  compareAu?: string | null;
}

export interface CriteresStats extends ChoixPeriodeStats {
  marqueId: string | null;
  reseau: Reseau | null;
}

/** Des jours qui se suivent, bornes comprises. */
export interface Periode {
  debut: string;
  fin: string;
  nombre: number;
}

type Parametres = Record<string, string | string[] | undefined>;

function un(valeur: string | string[] | undefined): string {
  return (Array.isArray(valeur) ? valeur[0] : valeur) ?? "";
}

/** « 2026-11-01 » si c'est un vrai jour du calendrier, sinon null. */
export function jourValide(valeur: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return null;
  const date = dateDeCle(valeur);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === valeur ? valeur : null;
}

/** Nombre de jours de `debut` à `fin`, bornes comprises. */
export function nombreDeJours(debut: string, fin: string): number {
  return Math.round((dateDeCle(fin).getTime() - dateDeCle(debut).getTime()) / 86_400_000) + 1;
}

function periodeEntre(a: string, b: string): Periode {
  const [debut, fin] = a <= b ? [a, b] : [b, a];
  const nombre = nombreDeJours(debut, fin);
  // Trop longue : on garde la fin, le début avance.
  if (nombre > JOURS_MAX_PERIODE) return { debut: decalerJour(fin, -(JOURS_MAX_PERIODE - 1)), fin, nombre: JOURS_MAX_PERIODE };
  return { debut, fin, nombre };
}

/** Le même jour un an plus tôt (un 29 février devient un 28). */
function unAnAvant(jour: string): string {
  const [annee, mois, quantieme] = jour.split("-");
  return jourValide(`${String(Number(annee) - 1).padStart(4, "0")}-${mois}-${quantieme}`) ?? `${Number(annee) - 1}-02-28`;
}

/** Critères lus dans l'adresse ; une valeur inconnue retombe sur le choix par défaut. */
export function lireCriteresStats(parametres: Parametres): CriteresStats {
  const jours = Number(un(parametres.jours));
  const reseau = un(parametres.reseau).toUpperCase();
  const client = un(parametres.client).trim();
  const du = jourValide(un(parametres.du));
  const au = jourValide(un(parametres.au));
  const compareDu = jourValide(un(parametres.cdu));
  const compareAu = jourValide(un(parametres.cau));
  const demande = un(parametres.comparer).toLowerCase();
  const comparer = (COMPARAISONS_STATS as readonly string[]).includes(demande) ? (demande as ComparaisonStats) : null;
  const choisie = comparer === "choisie" && compareDu !== null && compareAu !== null;
  return {
    jours: (PERIODES_STATS as readonly number[]).includes(jours) ? (jours as PeriodeStats) : 30,
    du: du && au ? du : null,
    au: du && au ? au : null,
    comparer: comparer === "choisie" && !choisie ? null : comparer,
    compareDu: choisie ? compareDu : null,
    compareAu: choisie ? compareAu : null,
    marqueId: client.length > 0 && client.length <= 80 ? client : null,
    reseau: (LISTE_RESEAUX as readonly string[]).includes(reseau) ? (reseau as Reseau) : null,
  };
}

/**
 * Adresse de l'écran pour ces critères (les choix par défaut n'y figurent pas).
 * `base` peut déjà porter un paramètre (« /espace/…?onglet=statistiques »).
 */
export function adresseStats(criteres: CriteresStats, base = "/planner/statistiques"): string {
  const p = new URLSearchParams();
  if (criteres.du && criteres.au) {
    p.set("du", criteres.du);
    p.set("au", criteres.au);
  } else if (criteres.jours !== 30) p.set("jours", String(criteres.jours));
  if (criteres.comparer === "choisie") {
    if (criteres.compareDu && criteres.compareAu) {
      p.set("comparer", "choisie");
      p.set("cdu", criteres.compareDu);
      p.set("cau", criteres.compareAu);
    }
  } else if (criteres.comparer) p.set("comparer", criteres.comparer);
  if (criteres.marqueId) p.set("client", criteres.marqueId);
  if (criteres.reseau) p.set("reseau", criteres.reseau.toLowerCase());
  const suite = p.toString();
  return suite ? `${base}${base.includes("?") ? "&" : "?"}${suite}` : base;
}

/** La période regardée. Elle ne dépasse jamais aujourd'hui (jour suisse `aujourdhui`). */
export function periodeChoisie(choix: ChoixPeriodeStats, aujourdhui: string): Periode {
  if (choix.du && choix.au) {
    const [premier, dernier] = choix.du <= choix.au ? [choix.du, choix.au] : [choix.au, choix.du];
    const fin = dernier > aujourdhui ? aujourdhui : dernier;
    return periodeEntre(premier > fin ? fin : premier, fin);
  }
  return { debut: decalerJour(aujourdhui, -(choix.jours - 1)), fin: aujourdhui, nombre: choix.jours };
}

/** La période à laquelle `periode` est comparée ; null sans comparaison. */
export function periodeComparee(choix: ChoixPeriodeStats, periode: Periode): Periode | null {
  if (choix.comparer === "precedente") {
    const fin = decalerJour(periode.debut, -1);
    return { debut: decalerJour(fin, -(periode.nombre - 1)), fin, nombre: periode.nombre };
  }
  if (choix.comparer === "annee") return periodeEntre(unAnAvant(periode.debut), unAnAvant(periode.fin));
  if (choix.comparer === "choisie" && choix.compareDu && choix.compareAu) return periodeEntre(choix.compareDu, choix.compareAu);
  return null;
}

const jourEcrit = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", timeZone: "UTC" });
const jourEcritAvecAnnee = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** « du 1 nov. au 30 nov. 2026 » ; l'année du début n'est écrite que si elle diffère. */
export function libelleDates(periode: Periode): string {
  const debut = dateDeCle(periode.debut);
  const fin = dateDeCle(periode.fin);
  if (periode.debut === periode.fin) return `le ${jourEcritAvecAnnee.format(fin)}`;
  const memeAnnee = periode.debut.slice(0, 4) === periode.fin.slice(0, 4);
  return `du ${(memeAnnee ? jourEcrit : jourEcritAvecAnnee).format(debut)} au ${jourEcritAvecAnnee.format(fin)}`;
}

/** « 18 sept. 2026 ». */
export function libelleJour(jour: string): string {
  return jourEcritAvecAnnee.format(dateDeCle(jour));
}

/** « 30 derniers jours », ou les dates d'une période au choix. */
export function libellePeriode(choix: ChoixPeriodeStats, periode: Periode): string {
  return choix.du && choix.au ? libelleDates(periode) : `${periode.nombre} derniers jours`;
}

/** « en 30 jours », « en 1 jour » : la durée, pour le sous-texte d'un chiffre. */
export function libelleDuree(periode: Periode): string {
  return `en ${periode.nombre} jour${periode.nombre > 1 ? "s" : ""}`;
}
