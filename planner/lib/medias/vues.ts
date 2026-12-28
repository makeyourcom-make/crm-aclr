/**
 * Vues de la médiathèque : ce qui traverse vers le navigateur. Types seuls,
 * utilisables dans un composant client.
 */
import type { TypeMedia } from "@myc/planner-prisma";

import type { EtatCombine } from "@planner/lib/publications/etat";
import type { RangementVue } from "@planner/lib/medias/dossiers-regles";
import type { MarqueResume, MediaVue } from "@planner/lib/publications/vues";

/** Où partent les fichiers : disque du serveur (développement) ou Vercel Blob. */
export type ModeStockage = "local" | "blob";

/** Un média de la médiathèque : la vue commune, son client et son usage. */
export interface MediaBibliotheque extends MediaVue {
  marque: MarqueResume;
  /** Nombre de publications qui utilisent ce média. */
  nbPublications: number;
}

export interface PageMedias {
  medias: MediaBibliotheque[];
  total: number;
  page: number;
  parPage: number;
  nbPages: number;
  /** Nombre de médias par type, sans tenir compte du filtre de type. */
  parType: Record<TypeMedia, number>;
  /** Dossiers de ce client (contrat, section 96) ; null : liste à plat. */
  rangement: RangementVue | null;
}

/** Une publication qui utilise un média. */
export interface UtilisationMedia {
  id: string;
  nom: string;
  etat: EtatCombine;
  /** ISO UTC, ou null si la publication n'a pas de date. */
  dateProgrammee: string | null;
  fuseau: string;
}

/** Ramène un média de la médiathèque à la vue commune attendue par l'éditeur. */
export function versMediaVue(media: MediaVue): MediaVue {
  return {
    id: media.id,
    marqueId: media.marqueId,
    url: media.url,
    nom: media.nom,
    type: media.type,
    mime: media.mime,
    tailleOctets: media.tailleOctets,
    largeur: media.largeur,
    hauteur: media.hauteur,
    dureeSecondes: media.dureeSecondes,
    vignetteUrl: media.vignetteUrl,
    creeLe: media.creeLe,
  };
}
