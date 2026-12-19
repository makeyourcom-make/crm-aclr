/**
 * Formats d'affichage : conventions suisses, textes en français.
 *
 *   dates   07.12.2026          heures  09:00
 *   nombres 12'500              tailles 1,4 Mo
 *
 * Aucune de ces fonctions ne dépend du fuseau de la machine : le serveur
 * tourne en UTC en production, et une date formatée « dans le fuseau du
 * serveur » serait fausse d'une ou deux heures. Elles prennent un fuseau, par
 * défaut celui de l'agence (Europe/Zurich).
 *
 * - Date d'une publication : passe le fuseau de la marque
 *   (`formatDateHeure(p.dateProgrammee, p.fuseau)`), ou `formatDansFuseau`
 *   (lib/dates.ts) pour un motif particulier.
 * - Date de vie de l'outil (commentaire, historique, journal) : le fuseau par
 *   défaut convient.
 */
import { TZDate } from "@date-fns/tz";
import {
  differenceInCalendarDays,
  format as formater,
  formatDistanceToNow,
  isValid,
} from "date-fns";
import { fr } from "date-fns/locale";

import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";

type DateSouple = Date | string | null | undefined;

const VIDE = "-";

function versDate(date: DateSouple): Date | null {
  if (!date) return null;
  const d = typeof date === "string" ? new Date(date) : date;
  return isValid(d) ? d : null;
}

// ── Dates ────────────────────────────────────────────────────────────────

/** L'instant, vu dans un fuseau (jamais celui de la machine). */
function dansFuseau(date: Date, fuseau: string): TZDate {
  return new TZDate(date.getTime(), fuseau);
}

function formaterDansFuseau(date: DateSouple, fuseau: string, motif: string): string {
  const d = versDate(date);
  if (!d) return VIDE;
  try {
    return formater(dansFuseau(d, fuseau), motif, { locale: fr });
  } catch {
    // Fuseau inconnu : mieux vaut un tiret qu'une heure fausse.
    return VIDE;
  }
}

/** Date courte suisse : « 07.12.2026 ». */
export function formatDate(date: DateSouple, fuseau: string = FUSEAU_PAR_DEFAUT): string {
  return formaterDansFuseau(date, fuseau, "dd.MM.yyyy");
}

/** Heure : « 09:00 ». */
export function formatHeure(date: DateSouple, fuseau: string = FUSEAU_PAR_DEFAUT): string {
  return formaterDansFuseau(date, fuseau, "HH:mm");
}

/** Date et heure : « 07.12.2026 09:00 ». */
export function formatDateHeure(date: DateSouple, fuseau: string = FUSEAU_PAR_DEFAUT): string {
  return formaterDansFuseau(date, fuseau, "dd.MM.yyyy HH:mm");
}

/** Date longue : « lundi 7 décembre 2026 ». */
export function formatDateLongue(date: DateSouple, fuseau: string = FUSEAU_PAR_DEFAUT): string {
  return formaterDansFuseau(date, fuseau, "EEEE d MMMM yyyy");
}

/** Durée relative : « il y a 3 minutes », « dans 2 jours ». */
export function formatRelatif(date: DateSouple): string {
  const d = versDate(date);
  return d ? formatDistanceToNow(d, { locale: fr, addSuffix: true }) : VIDE;
}

/**
 * Jour relatif, pour les listes : « aujourd'hui », « demain », « hier »,
 * « dans 3 jours », « il y a 5 jours », puis la date au-delà d'une semaine.
 * Les jours sont comptés dans le fuseau donné : 23:30 à Zurich reste
 * « aujourd'hui », même si c'est déjà demain ailleurs.
 */
export function formatJourRelatif(
  date: DateSouple,
  maintenant: Date = new Date(),
  fuseau: string = FUSEAU_PAR_DEFAUT,
): string {
  const d = versDate(date);
  if (!d) return VIDE;
  let ecart: number;
  try {
    ecart = differenceInCalendarDays(dansFuseau(d, fuseau), dansFuseau(maintenant, fuseau));
  } catch {
    return VIDE;
  }
  if (!Number.isFinite(ecart)) return VIDE;
  if (ecart === 0) return "aujourd'hui";
  if (ecart === 1) return "demain";
  if (ecart === -1) return "hier";
  if (ecart > 1 && ecart <= 7) return `dans ${ecart} jours`;
  if (ecart < -1 && ecart >= -7) return `il y a ${-ecart} jours`;
  return formatDate(d, fuseau);
}

// ── Nombres ──────────────────────────────────────────────────────────────

const nombreSuisse = new Intl.NumberFormat("de-CH", { maximumFractionDigits: 2 });

/**
 * Nombre au format suisse (apostrophe pour les milliers) : « 12'500 ».
 * `de-CH` donne l'apostrophe ; `fr-CH` mettrait une espace insécable.
 */
export function formatNombre(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return VIDE;
  // Certaines versions d'ICU rendent l'apostrophe typographique : on unifie.
  return nombreSuisse.format(n).replace(/[’‘]/g, "'");
}

/** Pluriel simple : `pluriel(2, "publication")` → « 2 publications ». */
export function pluriel(n: number, singulier: string, plurielMot?: string): string {
  const mot = Math.abs(n) > 1 ? (plurielMot ?? `${singulier}s`) : singulier;
  return `${formatNombre(n)} ${mot}`;
}

// ── Fichiers et durées ───────────────────────────────────────────────────

/** Taille de fichier lisible : « 820 o », « 512 Ko », « 1,4 Mo », « 2,1 Go ». */
export function formatTaille(octets: number | bigint | null | undefined): string {
  if (octets === null || octets === undefined) return VIDE;
  const n = typeof octets === "bigint" ? Number(octets) : octets;
  if (!Number.isFinite(n) || n < 0) return VIDE;
  if (n < 1024) return `${Math.round(n)} o`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} Ko`;
  const decimal = (valeur: number) => valeur.toFixed(1).replace(".", ",");
  if (n < 1024 * 1024 * 1024) return `${decimal(n / 1024 / 1024)} Mo`;
  return `${decimal(n / 1024 / 1024 / 1024)} Go`;
}

/** Durée d'une vidéo : 75 → « 1:15 », 3725 → « 1:02:05 ». */
export function formatDuree(secondes: number | null | undefined): string {
  if (secondes === null || secondes === undefined || !Number.isFinite(secondes)) return VIDE;
  const s = Math.max(0, Math.round(secondes));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const reste = s % 60;
  const deux = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${deux(m)}:${deux(reste)}` : `${m}:${deux(reste)}`;
}

// ── Personnes ────────────────────────────────────────────────────────────

/** Initiales d'un nom : « Lucille Martin » → « LM », « Arthur » → « AR ». */
export function initiales(nom: string | null | undefined): string {
  // On ne garde que les mots qui commencent par une lettre ou un chiffre :
  // « Atelier (essai) » donne « AE », pas « A( ».
  const mots = (nom ?? "")
    .trim()
    .split(/\s+/)
    .map((mot) => mot.replace(/^[^\p{L}\p{N}]+/u, ""))
    .filter(Boolean);
  if (mots.length === 0) return "?";
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return (mots[0][0] + mots[mots.length - 1][0]).toUpperCase();
}
