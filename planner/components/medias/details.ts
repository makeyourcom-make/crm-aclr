/**
 * Petits textes et adresses de la médiathèque, partagés entre la page, la
 * fiche d'un média et le sélecteur de l'éditeur. Fichier pur.
 */
import type { TypeMedia } from "@myc/planner-prisma";

import { formatDuree, formatTaille } from "@planner/lib/format";
import { LIBELLES_TYPE_MEDIA } from "@planner/lib/labels";
import { LISTE_FORMATS } from "@planner/lib/medias/regles";
import type { MediaVue } from "@planner/lib/publications/vues";

/** « Image JPEG », « Vidéo MP4 », « Document PDF ». */
export function natureMedia(media: Pick<MediaVue, "type" | "mime">): string {
  const format = LISTE_FORMATS.find((f) => f.mime === media.mime);
  return format ? `${LIBELLES_TYPE_MEDIA[media.type]} ${format.libelle}` : LIBELLES_TYPE_MEDIA[media.type];
}

/** « 1080 × 1350 px », ou null si les dimensions ne sont pas connues. */
export function dimensionsMedia(media: Pick<MediaVue, "largeur" | "hauteur">): string | null {
  return media.largeur && media.hauteur ? `${media.largeur} × ${media.hauteur} px` : null;
}

/** Poids, puis durée (vidéo) ou dimensions (image) : « 1,4 Mo · 1080 × 1350 px ». */
export function resumeMedia(
  media: Pick<MediaVue, "type" | "tailleOctets" | "largeur" | "hauteur" | "dureeSecondes">,
): string {
  const morceaux = [formatTaille(media.tailleOctets)];
  if (media.type === "VIDEO" && typeof media.dureeSecondes === "number") {
    morceaux.push(formatDuree(media.dureeSecondes));
  } else if (media.type !== "DOCUMENT") {
    const dimensions = dimensionsMedia(media);
    if (dimensions) morceaux.push(dimensions);
  }
  return morceaux.join(" · ");
}

// ───────────────────────── Adresse de la page /medias ─────────────────────────

/** Valeurs du paramètre `type` de l'adresse. */
export const TYPES_ADRESSE: Record<TypeMedia, string> = {
  IMAGE: "images",
  VIDEO: "videos",
  DOCUMENT: "documents",
};

export function typeDepuisAdresse(valeur: string | null | undefined): TypeMedia | null {
  const trouve = (Object.keys(TYPES_ADRESSE) as TypeMedia[]).find((t) => TYPES_ADRESSE[t] === valeur);
  return trouve ?? null;
}

export interface FiltresAdresse {
  marqueId?: string | null;
  type?: TypeMedia | null;
  recherche?: string | null;
  page?: number | null;
  /** Médiathèque rangée en dossiers (contrat, section 96). */
  dossier?: string | null;
  restants?: boolean;
}

/** « /medias?client=…&type=images&q=…&page=2 » : le filtre se retrouve en rechargeant la page. */
export function adresseMedias(filtres: FiltresAdresse = {}): string {
  const parametres = new URLSearchParams();
  if (filtres.marqueId) parametres.set("client", filtres.marqueId);
  if (filtres.restants) parametres.set("vue", "restants");
  else if (filtres.dossier) parametres.set("dossier", filtres.dossier);
  if (filtres.type) parametres.set("type", TYPES_ADRESSE[filtres.type]);
  const recherche = (filtres.recherche ?? "").trim();
  if (recherche) parametres.set("q", recherche);
  if (filtres.page && filtres.page > 1) parametres.set("page", String(filtres.page));
  const suite = parametres.toString();
  return suite ? `/planner/medias?${suite}` : "/planner/medias";
}
