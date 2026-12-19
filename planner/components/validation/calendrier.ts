/**
 * Calendrier en lecture de l'espace client : choix du mois, bornes, grille et
 * regroupement par jour. Tout est calculé dans le fuseau de la marque, jamais
 * dans celui de la machine.
 *
 * Fichier pur : utilisable côté serveur et dans le navigateur.
 */
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { formatDansFuseau, localVersUtc, utcVersLocal, villeDuFuseau } from "@planner/lib/dates";

const MOTIF_MOIS = /^(\d{4})-(\d{2})$/;
const MOTIF_JOUR = /^(\d{4})-(\d{2})-(\d{2})$/;

const NOMS_MOIS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
] as const;

/** En-têtes de la grille, du lundi au dimanche. */
export const JOURS_SEMAINE = [
  { court: "L", long: "lundi" },
  { court: "M", long: "mardi" },
  { court: "M", long: "mercredi" },
  { court: "J", long: "jeudi" },
  { court: "V", long: "vendredi" },
  { court: "S", long: "samedi" },
  { court: "D", long: "dimanche" },
] as const;

function deuxChiffres(n: number): string {
  return String(n).padStart(2, "0");
}

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** Jour (« 2026-12-07 ») d'un instant, dans le fuseau donné. */
export function jourDansFuseau(date: Date, fuseau: string): string {
  return utcVersLocal(date, fuseau).slice(0, 10);
}

/** Vrai pour « 2026-12 » : un mois qui existe, entre 2000 et 2100. */
export function estMoisValide(valeur: string): boolean {
  const m = MOTIF_MOIS.exec(valeur);
  if (!m) return false;
  const annee = Number(m[1]);
  const mois = Number(m[2]);
  return annee >= 2000 && annee <= 2100 && mois >= 1 && mois <= 12;
}

/**
 * Mois demandé dans l'adresse (« ?mois=2026-12 »), ou le mois en cours dans le
 * fuseau de la marque si la valeur est absente ou illisible.
 */
export function lireMois(valeur: string | undefined | null, maintenant: Date, fuseau: string): string {
  if (typeof valeur === "string" && estMoisValide(valeur)) return valeur;
  return jourDansFuseau(maintenant, fuseau).slice(0, 7);
}

/** Mois voisin : `moisVoisin("2026-12", 1)` → « 2027-01 ». */
export function moisVoisin(mois: string, decalage: number): string {
  const m = MOTIF_MOIS.exec(mois);
  if (!m) return mois;
  const index = Number(m[1]) * 12 + (Number(m[2]) - 1) + decalage;
  return `${Math.floor(index / 12)}-${deuxChiffres((index % 12) + 1)}`;
}

/** Premier et dernier instants du mois, dans le fuseau de la marque. */
export function bornesDuMois(mois: string, fuseau: string): { du: Date; au: Date } {
  const du = localVersUtc(`${mois}-01T00:00`, fuseau);
  const debutSuivant = localVersUtc(`${moisVoisin(mois, 1)}-01T00:00`, fuseau);
  return { du, au: new Date(debutSuivant.getTime() - 1) };
}

/** « Décembre 2026 ». */
export function titreDuMois(mois: string): string {
  const m = MOTIF_MOIS.exec(mois);
  if (!m) return mois;
  return `${majuscule(NOMS_MOIS[Number(m[2]) - 1] ?? "")} ${m[1]}`;
}

/** « jeudi 3 décembre » pour « 2026-12-03 ». */
export function titreDuJour(jour: string): string {
  if (!MOTIF_JOUR.test(jour)) return jour;
  // Midi en UTC, lu en UTC : le jour ne peut pas glisser.
  return formatDansFuseau(new Date(`${jour}T12:00:00Z`), "UTC", "EEEE d MMMM");
}

/**
 * Grille du mois, semaine par semaine, du lundi au dimanche. Chaque case vaut
 * le jour (« 2026-12-03 ») ou null hors du mois.
 */
export function grilleDuMois(mois: string): (string | null)[][] {
  const m = MOTIF_MOIS.exec(mois);
  if (!m) return [];
  const annee = Number(m[1]);
  const numero = Number(m[2]);
  const nbJours = new Date(Date.UTC(annee, numero, 0)).getUTCDate();
  // getUTCDay : 0 = dimanche. On veut 0 = lundi.
  const decalage = (new Date(Date.UTC(annee, numero - 1, 1)).getUTCDay() + 6) % 7;

  const cases: (string | null)[] = Array.from({ length: decalage }, () => null);
  for (let jour = 1; jour <= nbJours; jour += 1) {
    cases.push(`${mois}-${deuxChiffres(jour)}`);
  }
  while (cases.length % 7 !== 0) cases.push(null);

  const semaines: (string | null)[][] = [];
  for (let i = 0; i < cases.length; i += 7) semaines.push(cases.slice(i, i + 7));
  return semaines;
}

export interface GroupeJour<T> {
  /** « 2026-12-03 », dans le fuseau de la publication. */
  jour: string;
  publications: T[];
}

/**
 * Regroupe des publications par jour (dans leur propre fuseau), en gardant
 * l'ordre reçu à l'intérieur d'un jour. Les publications sans date sont
 * écartées. `ordre` : jours croissants (calendrier) ou décroissants.
 */
export function grouperParJour<T extends { dateProgrammee: string | null; fuseau: string }>(
  publications: readonly T[],
  ordre: "croissant" | "decroissant" = "croissant",
): GroupeJour<T>[] {
  const groupes = new Map<string, T[]>();
  for (const publication of publications) {
    if (!publication.dateProgrammee) continue;
    const instant = new Date(publication.dateProgrammee);
    if (!Number.isFinite(instant.getTime())) continue;
    const jour = jourDansFuseau(instant, publication.fuseau);
    const liste = groupes.get(jour);
    if (liste) liste.push(publication);
    else groupes.set(jour, [publication]);
  }
  const jours = [...groupes.keys()].sort();
  if (ordre === "decroissant") jours.reverse();
  return jours.map((jour) => ({ jour, publications: groupes.get(jour) ?? [] }));
}

/**
 * Date et heure en clair, dans le fuseau de la marque :
 * « Jeudi 3 décembre 2026 à 09:00 ». La ville n'est précisée que si ce n'est
 * pas le fuseau habituel de l'agence.
 */
export function dateEnClair(date: string | Date | null, fuseau: string): string | null {
  if (!date) return null;
  const instant = typeof date === "string" ? new Date(date) : date;
  if (!Number.isFinite(instant.getTime())) return null;
  const texte = majuscule(formatDansFuseau(instant, fuseau, "EEEE d MMMM yyyy 'à' HH:mm"));
  return fuseau === FUSEAU_PAR_DEFAUT ? texte : `${texte} (heure de ${villeDuFuseau(fuseau)})`;
}
