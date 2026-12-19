/**
 * Dates et fuseaux horaires.
 *
 * Règle du projet : une date est stockée en UTC (`dateProgrammee`), avec à
 * côté l'heure murale saisie (`heureLocale`, « 2026-12-07T09:00 ») et le
 * fuseau de la marque. L'affichage se fait toujours dans le fuseau de la marque.
 *
 * Changements d'heure :
 *  - heure qui n'existe pas (passage à l'heure d'été, 02:30 à Zurich) :
 *    décalée vers l'avant de la durée du saut (02:30 devient 03:30) ;
 *  - heure qui existe deux fois (retour à l'heure d'hiver, 02:30 à Zurich) :
 *    on retient le premier des deux instants.
 */
import { TZDate, tzOffset } from "@date-fns/tz";
import {
  endOfMonth,
  endOfWeek,
  format,
  isValid,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { fr } from "date-fns/locale";

const MOTIF_HEURE_LOCALE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;

/** Vrai si le nom de fuseau est connu (ex. « Europe/Zurich »). */
export function estFuseauValide(fuseau: string): boolean {
  if (!fuseau) return false;
  try {
    new Intl.DateTimeFormat("fr-CH", { timeZone: fuseau });
    return true;
  } catch {
    return false;
  }
}

function exigerFuseau(fuseau: string): void {
  if (!estFuseauValide(fuseau)) {
    throw new Error(`Fuseau horaire inconnu : « ${fuseau} ».`);
  }
}

function deuxChiffres(n: number): string {
  return String(n).padStart(2, "0");
}

/** Vrai si la chaîne est une heure murale bien formée (« 2026-12-07T09:00 »). */
export function estHeureLocaleValide(heureLocale: string): boolean {
  const m = MOTIF_HEURE_LOCALE.exec(heureLocale);
  if (!m) return false;
  const [annee, mois, jour, heure, minute] = m.slice(1).map(Number);
  if (mois < 1 || mois > 12 || heure > 23 || minute > 59) return false;
  // Le jour doit exister dans le mois (pas de 31 février).
  const naif = new Date(Date.UTC(annee, mois - 1, jour));
  return naif.getUTCMonth() === mois - 1 && naif.getUTCDate() === jour;
}

/**
 * Instant UTC → heure murale dans le fuseau, au format « 2026-12-07T09:00 ».
 */
export function utcVersLocal(date: Date, fuseau: string): string {
  exigerFuseau(fuseau);
  if (!isValid(date)) throw new Error("Date invalide.");
  const d = new TZDate(date.getTime(), fuseau);
  return (
    `${String(d.getFullYear()).padStart(4, "0")}-${deuxChiffres(d.getMonth() + 1)}-${deuxChiffres(d.getDate())}` +
    `T${deuxChiffres(d.getHours())}:${deuxChiffres(d.getMinutes())}`
  );
}

/**
 * Heure murale saisie (« 2026-12-07T09:00 ») dans un fuseau → instant UTC.
 *
 * Heure inexistante : décalée vers l'avant. Heure ambiguë : premier instant.
 */
export function localVersUtc(heureLocale: string, fuseau: string): Date {
  exigerFuseau(fuseau);
  const m = MOTIF_HEURE_LOCALE.exec(heureLocale);
  if (!m || !estHeureLocaleValide(heureLocale)) {
    throw new Error(
      `Heure locale invalide : « ${heureLocale} ». Format attendu : 2026-12-07T09:00.`,
    );
  }
  const [annee, mois, jour, heure, minute] = m.slice(1).map(Number);

  // L'heure murale lue comme si elle était en UTC.
  const naif = Date.UTC(annee, mois - 1, jour, heure, minute);

  // Décalages possibles autour de cette date (un changement d'heure au plus
  // dans la fenêtre) : celui de la veille et celui du lendemain.
  const decalages = new Set<number>([
    tzOffset(fuseau, new Date(naif - JOUR)),
    tzOffset(fuseau, new Date(naif + JOUR)),
  ]);
  const candidats = [...decalages].map((minutes) => naif - minutes * MINUTE);

  // Un candidat est juste s'il redonne exactement l'heure murale demandée.
  const justes = candidats.filter(
    (instant) => utcVersLocal(new Date(instant), fuseau) === heureLocale,
  );

  if (justes.length > 0) {
    // Heure normale (un seul) ou ambiguë (deux) : le premier instant.
    return new Date(Math.min(...justes));
  }
  // Heure inexistante : le décalage d'avant le saut pousse l'heure vers l'avant.
  return new Date(Math.max(...candidats));
}

/**
 * Affiche un instant dans un fuseau. Motif date-fns, format suisse par défaut.
 * @example formatDansFuseau(d, "Europe/Zurich") → "07.12.2026 09:00"
 */
export function formatDansFuseau(
  date: Date,
  fuseau: string,
  motif = "dd.MM.yyyy HH:mm",
): string {
  exigerFuseau(fuseau);
  if (!isValid(date)) return "-";
  return format(new TZDate(date.getTime(), fuseau), motif, { locale: fr });
}

/** Premier instant du mois (dans le fuseau) qui contient `date`. */
export function debutDeMois(date: Date, fuseau: string): Date {
  exigerFuseau(fuseau);
  return new Date(startOfMonth(new TZDate(date.getTime(), fuseau)).getTime());
}

/** Dernier instant (23:59:59.999, dans le fuseau) du mois qui contient `date`. */
export function finDeMois(date: Date, fuseau: string): Date {
  exigerFuseau(fuseau);
  return new Date(endOfMonth(new TZDate(date.getTime(), fuseau)).getTime());
}

/** Lundi 00:00 (dans le fuseau) de la semaine qui contient `date`. */
export function debutDeSemaine(date: Date, fuseau: string): Date {
  exigerFuseau(fuseau);
  return new Date(
    startOfWeek(new TZDate(date.getTime(), fuseau), { weekStartsOn: 1 }).getTime(),
  );
}

/** Dimanche 23:59:59.999 (dans le fuseau) de la semaine qui contient `date`. */
export function finDeSemaine(date: Date, fuseau: string): Date {
  exigerFuseau(fuseau);
  return new Date(
    endOfWeek(new TZDate(date.getTime(), fuseau), { weekStartsOn: 1 }).getTime(),
  );
}

/**
 * Ajoute des jours à une heure murale, sans passer par l'UTC (le 09:00 reste
 * 09:00 même à travers un changement d'heure).
 * @example ajouterJoursLocal("2026-03-28T09:00", 1) → "2026-03-29T09:00"
 */
export function ajouterJoursLocal(heureLocale: string, jours: number): string {
  const m = MOTIF_HEURE_LOCALE.exec(heureLocale);
  if (!m || !estHeureLocaleValide(heureLocale)) {
    throw new Error(`Heure locale invalide : « ${heureLocale} ».`);
  }
  const [annee, mois, jour] = m.slice(1).map(Number);
  const d = new Date(Date.UTC(annee, mois - 1, jour + jours));
  return (
    `${String(d.getUTCFullYear()).padStart(4, "0")}-${deuxChiffres(d.getUTCMonth() + 1)}-${deuxChiffres(d.getUTCDate())}` +
    `T${m[4]}:${m[5]}`
  );
}

/**
 * Nom lisible d'un fuseau : sa ville.
 * @example villeDuFuseau("Europe/Zurich") → "Zurich" ; "America/New_York" → "New York"
 */
export function villeDuFuseau(fuseau: string): string {
  const ville = fuseau.split("/").pop() ?? fuseau;
  return ville.replace(/_/g, " ");
}

/**
 * Décalage d'un fuseau par rapport à l'UTC à un instant donné, en clair.
 * @example decalageDuFuseau("Europe/Zurich", new Date("2026-12-07")) → "UTC+1"
 */
export function decalageDuFuseau(fuseau: string, date: Date = new Date()): string {
  exigerFuseau(fuseau);
  const minutes = tzOffset(fuseau, date);
  if (minutes === 0) return "UTC";
  const signe = minutes > 0 ? "+" : "-";
  const absolu = Math.abs(minutes);
  const heures = Math.floor(absolu / 60);
  const reste = absolu % 60;
  return `UTC${signe}${heures}${reste ? `:${deuxChiffres(reste)}` : ""}`;
}

/**
 * Date et heure complètes dans un fuseau, pour un e-mail ou un résumé :
 * « lundi 7 décembre 2026 à 09:00 (heure de Zurich) ».
 */
export function formatLongDansFuseau(date: Date, fuseau: string): string {
  if (!isValid(date)) return "-";
  return `${formatDansFuseau(date, fuseau, "EEEE d MMMM yyyy 'à' HH:mm")} (heure de ${villeDuFuseau(fuseau)})`;
}
