/**
 * Lecture de la fiche Bing Places d'un client pour la fiche et l'écran
 * « Statistiques » (contrat, section 31).
 *
 * Les chiffres Bing Places sont rangés dans leur casier (lib/bing-places/stockage.ts)
 * par la fenêtre connectée. Ici on les résume : les vues sont additionnées sur la
 * période ; les interactions et les infos manquantes sont le dernier état relevé
 * (Bing Places ne date pas ces deux-là). On les montre repliés sous la fiche Google,
 * jamais en concurrence.
 */
import { lirePlusieursFicheBing, type FicheBing } from "@planner/lib/bing-places/stockage";
import { decalerJour } from "@planner/lib/statistiques/calcul";

export interface InteractionBing {
  /** Élément cliqué, tel que Bing Places le nomme. */
  element: string;
  nombre: number;
}

export interface FicheBingPlaces {
  nom: string | null;
  publie: boolean;
  synchroniseGoogle: boolean;
  /** Dernier relevé Bing Places, ISO 8601. */
  majLe: string;
  /** Vues Bing Places additionnées sur la période. */
  vues: number;
  /** Jours de la période pour lesquels Bing Places a rendu des vues. */
  joursComptes: number;
  /** Total des interactions (dernier état relevé). */
  interactions: number;
  /** Interactions par élément (dernier état relevé), triées du plus cliqué au moins cliqué. */
  detailInteractions: InteractionBing[];
  /** Ce qu'il manque pour que la fiche soit complète (dernier état relevé). */
  infosManquantes: string[];
}

/** Résume la fiche Bing Places sur une période [debut, fin] (jours inclus). */
export function agregerFicheBing(fiche: FicheBing, periode: { debut: string; fin: string }): FicheBingPlaces {
  let vues = 0;
  let joursComptes = 0;
  for (const [jour, nombre] of Object.entries(fiche.vuesParJour)) {
    if (jour < periode.debut || jour > periode.fin) continue;
    vues += nombre;
    joursComptes++;
  }
  const detailInteractions = [...fiche.interactions].sort((a, b) => b.nombre - a.nombre);
  return {
    nom: fiche.nom,
    publie: fiche.publie,
    synchroniseGoogle: fiche.synchroniseGoogle,
    majLe: fiche.majLe,
    vues,
    joursComptes,
    interactions: fiche.interactions.reduce((s, i) => s + i.nombre, 0),
    detailInteractions,
    infosManquantes: fiche.infosManquantes,
  };
}

/** Lit et résume, en une fois, les fiches Bing Places de plusieurs clients sur la période. */
export async function chargerFichesBingPlaces(
  canalIds: string[],
  periode: { debut: string; fin: string },
): Promise<Map<string, FicheBingPlaces>> {
  const bruts = await lirePlusieursFicheBing(canalIds);
  const map = new Map<string, FicheBingPlaces>();
  for (const [canalId, fiche] of bruts) map.set(canalId, agregerFicheBing(fiche, periode));
  return map;
}

export interface ResumeFicheBingCanaux {
  nom: string | null;
  publie: boolean;
  synchroniseGoogle: boolean;
  /** Vues Bing Places des 30 derniers jours. */
  vues: number;
  /** Total des interactions (dernier état relevé). */
  interactions: number;
  /** Combien d'infos manquent pour que la fiche soit complète. */
  nbInfosManquantes: number;
  majLe: string;
}

/** Résumé Bing Places pour la fiche d'un client (onglet Canaux, sous la fiche Google). */
export function resumeFicheBingCanaux(fiche: FicheBing, aujourdhui: string): ResumeFicheBingCanaux {
  const debut = decalerJour(aujourdhui, -29);
  const sur = agregerFicheBing(fiche, { debut, fin: aujourdhui });
  return {
    nom: fiche.nom,
    publie: fiche.publie,
    synchroniseGoogle: fiche.synchroniseGoogle,
    vues: sur.vues,
    interactions: sur.interactions,
    nbInfosManquantes: fiche.infosManquantes.length,
    majLe: fiche.majLe,
  };
}

/** Lit, en une fois, le résumé Bing Places (30 jours) de plusieurs fiches, pour la fiche d'un client. */
export async function chargerFichesBingCanaux(
  canalIds: string[],
  aujourdhui: string,
): Promise<Map<string, ResumeFicheBingCanaux>> {
  const bruts = await lirePlusieursFicheBing(canalIds);
  const map = new Map<string, ResumeFicheBingCanaux>();
  for (const [canalId, fiche] of bruts) map.set(canalId, resumeFicheBingCanaux(fiche, aujourdhui));
  return map;
}
