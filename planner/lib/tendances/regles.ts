/**
 * Vidéos virales repérées pour un client (contrat, section 45) : formes et
 * limites. Sans base : utilisable dans le navigateur comme sur le serveur.
 */
import { z } from "zod";

/** Plancher fixé par le propriétaire : en dessous, on ne regarde pas. */
export const VUES_MIN = 200_000;
export const DEPOT_MAX = 50;
/** 400 et non 200 (23.12) : avec 26 recherches, les vidéos regardées sortaient avant d'avoir servi. */
export const VIDEOS_GARDEES = 400;
export const HASHTAGS_MAX = 30;
/**
 * Vidéos regardées par jour et par client, pour ne pas alerter TikTok : trois montages de quatre vidéos, plus une marge.
 * 24 et non 16 (20.12, demande d'Arthur) : chez Media GTA6, beaucoup de vidéos sont inutilisables (joueur filmé,
 * gros texte, nom d'un autre compte) et l'agent n'en trouvait que deux propres sur trois.
 */
export const REGARDS_PAR_JOUR = 24;

export const CHAMPS_RECETTE = ["accroche", "montage", "musique", "couverture", "aReprendre"] as const;
export const LIBELLES_RECETTE: Record<(typeof CHAMPS_RECETTE)[number], string> = {
  accroche: "Accroche",
  montage: "Montage",
  musique: "Musique",
  couverture: "Couverture",
  aReprendre: "À reprendre",
};
const champ = z.string().trim().min(1).max(300);
export const SchemaRecette = z.object({ accroche: champ, montage: champ, musique: champ, couverture: champ, aReprendre: champ });
export type Recette = z.infer<typeof SchemaRecette>;

/** Ce que la fenêtre a relevé en regardant la vidéo (section 46). */
export const SchemaReleve = z.object({
  le: z.string(),
  /** Le travail du poste, qui porte la planche d'images. */
  travailId: z.string(),
  vuSecondes: z.number(),
  couvertureLue: z.boolean(),
  son: z.object({ titre: z.string().nullable(), artiste: z.string().nullable(), original: z.boolean().nullable() }),
  /** Instants, en secondes, où l'image saute : coupe, zoom brusque ou flash. */
  coupes: z.array(z.number()),
});

export const SchemaVideoVirale = z.object({
  /** Réseau et identifiant de la vidéo : la même vidéo n'est gardée qu'une fois. */
  id: z.string(),
  reseau: z.enum(["TIKTOK", "INSTAGRAM"]),
  url: z.string(),
  auteur: z.string(),
  abonnesAuteur: z.number().nullable(),
  publieeLe: z.string(),
  vues: z.number(),
  partages: z.number().nullable(),
  dureeSecondes: z.number().nullable(),
  texte: z.string(),
  recherche: z.string(),
  trouveeLe: z.string(),
  releveeLe: z.string(),
  recette: SchemaRecette.nullable(),
  releve: SchemaReleve.nullable().default(null),
  echecRegard: z.string().nullable().default(null),
  /** Hors sujet : gardée pour ne pas revenir demain, mais ni montrée ni étudiée. */
  ecartee: z.boolean().default(false),
});
export type VideoVirale = z.infer<typeof SchemaVideoVirale>;

export const SchemaTendances = z.object({
  hashtags: z.array(z.string()),
  videos: z.array(SchemaVideoVirale),
  /** Plancher propre au client (section 58) ; absent : VUES_MIN. */
  vuesMinimum: z.number().int().positive().optional(),
});
export type Tendances = z.infer<typeof SchemaTendances>;
/** Les vues qu'une vidéo doit avoir pour être gardée chez ce client. */
export const plancherVues = (t: Pick<Tendances, "vuesMinimum">) => t.vuesMinimum ?? VUES_MIN;

const NOM = /^[a-z0-9._]{1,30}$/;

/** Reconnaît une vidéo TikTok ou un reel Instagram, et rend une adresse propre. */
export function lireLienVideo(lien: string): { id: string; reseau: VideoVirale["reseau"]; url: string; auteur: string | null } | null {
  let url: URL;
  try {
    url = new URL(lien);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.port) return null;
  const hote = url.hostname.toLowerCase().replace(/^www\./, "");
  if (hote === "tiktok.com") {
    const m = /^\/@([^/]+)\/video\/(\d{5,25})\/?$/.exec(url.pathname);
    const auteur = m?.[1].toLowerCase();
    return m && auteur && NOM.test(auteur) ? { id: `TIKTOK:${m[2]}`, reseau: "TIKTOK", url: `https://www.tiktok.com/@${auteur}/video/${m[2]}`, auteur } : null;
  }
  if (hote === "instagram.com") {
    const m = /^\/(?:reel|p)\/([A-Za-z0-9_-]{5,20})\/?$/.exec(url.pathname);
    return m ? { id: `INSTAGRAM:${m[1]}`, reseau: "INSTAGRAM", url: `https://www.instagram.com/reel/${m[1]}/`, auteur: null } : null;
  }
  return null;
}

/** « #Super Car, jdm » : mots propres, sans dièse ni doublon. */
export const lireHashtags = (saisie: string): string[] => [
  ...new Set(
    saisie
      .toLowerCase()
      .split(/[\s,;#]+/)
      .filter((h) => /^[\p{L}\p{N}_]{2,50}$/u.test(h)),
  ),
];

export interface MusiqueRepetee {
  titre: string;
  artiste: string;
  videos: number;
  vues: number;
}

/** Les sons entendus dans au moins deux vidéos regardées, les plus vus d'abord. */
export function musiquesRepetees(videos: VideoVirale[]): MusiqueRepetee[] {
  const parSon = new Map<string, MusiqueRepetee>();
  for (const v of videos) {
    const son = v.releve?.son;
    if (v.ecartee || !son?.titre || !son.artiste) continue;
    // TikTok nomme un son maison « original sound » dans la langue de son auteur : c'est le compte qui compte.
    const titre = son.original ? "Son original" : son.titre;
    const cle = `${titre}|${son.artiste}`.toLowerCase();
    const deja = parSon.get(cle) ?? { titre, artiste: son.artiste, videos: 0, vues: 0 };
    parSon.set(cle, { ...deja, videos: deja.videos + 1, vues: deja.vues + v.vues });
  }
  return [...parSon.values()].filter((m) => m.videos > 1).sort((a, b) => b.vues - a.vues);
}
