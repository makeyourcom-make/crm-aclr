/**
 * Lecture des chiffres Bing d'un site pour l'écran « Statistiques »
 * (contrat, section 31).
 *
 * Les chiffres Bing sont rangés dans leur casier (lib/bing/stockage.ts) par le
 * relevé nocturne. Ici on les additionne à Google, jamais en face de lui : les
 * clics et impressions Bing s'ajoutent à ceux de Search Console pour un total
 * « sur les deux moteurs », et les mots-clés complètent ceux de Google.
 */
import { lirePlusieursBing, type ChiffresBing } from "@planner/lib/bing/stockage";
import { decalerJour } from "@planner/lib/statistiques/calcul";

export interface MotBing {
  /** La requête tapée dans Bing (même forme que les mots-clés Google). */
  cle: string;
  clics: number;
  impressions: number;
  /** Position moyenne dans les résultats Bing (1 = tout en haut) ; null sans impression. */
  position: number | null;
}

export interface BingSite {
  /** Adresse exacte vérifiée dans Bing. */
  siteUrl: string;
  /** Dernier relevé Bing, ISO 8601. */
  majLe: string;
  /** Clics Bing additionnés sur la période. */
  clics: number;
  /** Impressions Bing additionnées sur la période. */
  impressions: number;
  /** Jours de la période pour lesquels Bing a rendu des chiffres. */
  joursComptes: number;
  /** Les requêtes qui ressortent le plus (sur les derniers mois gardés, pas sur la seule période). */
  mots: MotBing[];
}

/** Additionne les chiffres Bing d'un site sur une période [debut, fin] (jours inclus). */
export function agregerBing(chiffres: ChiffresBing, periode: { debut: string; fin: string }): BingSite {
  let clics = 0;
  let impressions = 0;
  let joursComptes = 0;
  for (const [jour, valeur] of Object.entries(chiffres.jours)) {
    if (jour < periode.debut || jour > periode.fin) continue;
    clics += valeur.clics;
    impressions += valeur.impressions;
    joursComptes++;
  }
  return {
    siteUrl: chiffres.siteUrl,
    majLe: chiffres.majLe,
    clics,
    impressions,
    joursComptes,
    mots: chiffres.mots.map((m) => ({ cle: m.mot, clics: m.clics, impressions: m.impressions, position: m.position })),
  };
}

/** Lit et additionne, en une fois, les chiffres Bing de plusieurs sites sur la période. */
export async function chargerBingSites(
  canalIds: string[],
  periode: { debut: string; fin: string },
): Promise<Map<string, BingSite>> {
  const bruts = await lirePlusieursBing(canalIds);
  const map = new Map<string, BingSite>();
  for (const [canalId, chiffres] of bruts) map.set(canalId, agregerBing(chiffres, periode));
  return map;
}

export interface ResumeBingFiche {
  siteUrl: string;
  /** Clics Bing des 30 derniers jours. */
  clics: number;
  /** Impressions Bing des 30 derniers jours. */
  impressions: number;
  majLe: string;
}

/** Résumé Bing d'un site pour la fiche d'un client : clics et impressions des 30 derniers jours. */
export function resumeBingFiche(chiffres: ChiffresBing, aujourdhui: string): ResumeBingFiche {
  const debut = decalerJour(aujourdhui, -29);
  const sur = agregerBing(chiffres, { debut, fin: aujourdhui });
  return { siteUrl: chiffres.siteUrl, clics: sur.clics, impressions: sur.impressions, majLe: chiffres.majLe };
}

/** Lit, en une fois, le résumé Bing (30 jours) de plusieurs sites, pour la fiche d'un client. */
export async function chargerBingFiches(canalIds: string[], aujourdhui: string): Promise<Map<string, ResumeBingFiche>> {
  const bruts = await lirePlusieursBing(canalIds);
  const map = new Map<string, ResumeBingFiche>();
  for (const [canalId, chiffres] of bruts) map.set(canalId, resumeBingFiche(chiffres, aujourdhui));
  return map;
}
