/**
 * Règles de la médiathèque : formats acceptés, poids maximal, nettoyage du nom
 * et des mesures. Fichier pur : il sert au serveur (contrôle qui fait foi) et
 * au navigateur (refus immédiat, avant d'envoyer quoi que ce soit).
 *
 * Le vrai type d'un fichier se lit dans ses premiers octets (`detecterFormat`).
 * Le type annoncé par le navigateur et l'extension ne servent qu'au premier
 * tri côté navigateur : ils ne prouvent rien.
 */
import type { TypeMedia } from "@myc/planner-prisma";

import { formatTaille } from "@planner/lib/format";

export const MO = 1024 * 1024;

/** Poids maximal d'une image : 30 Mo. */
export const TAILLE_MAX_IMAGE = 30 * MO;
/** Poids maximal d'un document PDF : 100 Mo. */
export const TAILLE_MAX_DOCUMENT = 100 * MO;
/** Poids maximal d'une vidéo : 1 Go. */
export const TAILLE_MAX_VIDEO = 1024 * MO;
/** Aucun fichier ne dépasse cette taille, quel que soit son type. */
export const TAILLE_MAX_ABSOLUE = TAILLE_MAX_VIDEO;
/** Poids maximal de l'image d'aperçu d'une vidéo (capturée dans le navigateur). */
export const TAILLE_MAX_VIGNETTE = 2 * MO;

/**
 * Taille d'un morceau d'envoi (mode local). Elle reste sous la limite de
 * 10 Mo au-delà de laquelle Next tronque le corps d'une requête qui traverse
 * le proxy (`proxyClientMaxBodySize`).
 */
export const TAILLE_MORCEAU = 8 * MO;

/** Nombre d'octets lus au début d'un fichier pour reconnaître son format. */
export const OCTETS_SIGNATURE = 64;

export const NOM_MAX = 200;
const COTE_MAX = 30_000;
const DUREE_MAX_SECONDES = 6 * 60 * 60;

export const TAILLES_MAX: Record<TypeMedia, number> = {
  IMAGE: TAILLE_MAX_IMAGE,
  VIDEO: TAILLE_MAX_VIDEO,
  DOCUMENT: TAILLE_MAX_DOCUMENT,
};

export type CleFormat = "jpeg" | "png" | "webp" | "gif" | "mp4" | "mov" | "pdf";

export interface FormatAccepte {
  cle: CleFormat;
  type: TypeMedia;
  mime: string;
  /** Extension donnée au fichier stocké (jamais celle du nom d'origine). */
  extension: string;
  /** Extensions du nom d'origine qui annoncent ce format. */
  extensions: readonly string[];
  libelle: string;
}

export const FORMATS: Record<CleFormat, FormatAccepte> = {
  jpeg: { cle: "jpeg", type: "IMAGE", mime: "image/jpeg", extension: "jpg", extensions: ["jpg", "jpeg"], libelle: "JPEG" },
  png: { cle: "png", type: "IMAGE", mime: "image/png", extension: "png", extensions: ["png"], libelle: "PNG" },
  webp: { cle: "webp", type: "IMAGE", mime: "image/webp", extension: "webp", extensions: ["webp"], libelle: "WebP" },
  gif: { cle: "gif", type: "IMAGE", mime: "image/gif", extension: "gif", extensions: ["gif"], libelle: "GIF" },
  mp4: { cle: "mp4", type: "VIDEO", mime: "video/mp4", extension: "mp4", extensions: ["mp4", "m4v"], libelle: "MP4" },
  mov: { cle: "mov", type: "VIDEO", mime: "video/quicktime", extension: "mov", extensions: ["mov", "qt"], libelle: "MOV" },
  pdf: { cle: "pdf", type: "DOCUMENT", mime: "application/pdf", extension: "pdf", extensions: ["pdf"], libelle: "PDF" },
};

export const LISTE_FORMATS: readonly FormatAccepte[] = Object.values(FORMATS);
export const TYPES_MEDIA: readonly TypeMedia[] = ["IMAGE", "VIDEO", "DOCUMENT"];

/** Phrase qui énumère ce qui est accepté, pour les messages et les aides. */
export const PHRASE_FORMATS: Record<TypeMedia, string> = {
  IMAGE: "images JPEG, PNG, WebP ou GIF",
  VIDEO: "vidéos MP4 ou MOV",
  DOCUMENT: "documents PDF",
};

const NOM_TYPE: Record<TypeMedia, string> = {
  IMAGE: "une image",
  VIDEO: "une vidéo",
  DOCUMENT: "un document PDF",
};

function enumerer(elements: string[]): string {
  if (elements.length <= 1) return elements.join("");
  return `${elements.slice(0, -1).join(", ")} et ${elements[elements.length - 1]}`;
}

function typesRetenus(types?: readonly TypeMedia[] | null): readonly TypeMedia[] {
  const retenus = TYPES_MEDIA.filter((t) => !types || types.length === 0 || types.includes(t));
  return retenus.length > 0 ? retenus : TYPES_MEDIA;
}

/** « images JPEG, PNG, WebP ou GIF, vidéos MP4 ou MOV et documents PDF ». */
export function phraseFormats(types?: readonly TypeMedia[] | null): string {
  return enumerer(typesRetenus(types).map((t) => PHRASE_FORMATS[t]));
}

/** « Images JPEG, PNG, WebP ou GIF (30 Mo), vidéos MP4 ou MOV (1 Go), documents PDF (100 Mo) ». */
export function phraseAcceptes(types?: readonly TypeMedia[] | null): string {
  const phrase = typesRetenus(types)
    .map((t) => `${PHRASE_FORMATS[t]} (${formatTaille(TAILLES_MAX[t]).replace(",0", "")})`)
    .join(", ");
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

/** Valeur de l'attribut `accept` d'un champ de fichier. */
export function attributAccept(types?: readonly TypeMedia[] | null): string {
  const retenus = typesRetenus(types);
  return LISTE_FORMATS.filter((f) => retenus.includes(f.type))
    .flatMap((f) => [f.mime, ...f.extensions.map((e) => `.${e}`)])
    .join(",");
}

// ───────────────────────── Reconnaître un format ─────────────────────────

function commencePar(octets: Uint8Array, signature: readonly number[], decalage = 0): boolean {
  if (octets.length < decalage + signature.length) return false;
  return signature.every((valeur, i) => octets[decalage + i] === valeur);
}

function ascii(octets: Uint8Array, debut: number, fin: number): string {
  if (octets.length < fin) return "";
  let texte = "";
  for (let i = debut; i < fin; i++) texte += String.fromCharCode(octets[i]);
  return texte;
}

/** Marques « ftyp » d'un fichier vidéo MP4. Les images (HEIC, AVIF) et le son seul n'y sont pas. */
const MARQUES_MP4 = new Set([
  "isom", "iso2", "iso3", "iso4", "iso5", "iso6", "iso7", "iso8", "iso9",
  "mp41", "mp42", "mp4v", "avc1", "avc3", "hvc1", "hev1", "av01",
  "M4V ", "M4VH", "M4VP", "mmp4", "MSNV", "NDAS", "NDSC", "NDSH", "NDSM", "NDSP", "NDSS", "NDXC", "NDXH", "NDXM", "NDXP", "NDXS",
  "dash", "f4v ", "XAVC", "3gp4", "3gp5", "3gp6",
]);

/** Premiers blocs possibles d'un ancien fichier QuickTime sans bloc « ftyp ». */
const BLOCS_QUICKTIME = new Set(["moov", "mdat", "wide", "free", "skip", "pnot"]);

/**
 * Format réel d'un fichier, d'après ses premiers octets (`OCTETS_SIGNATURE`
 * suffisent). `null` : le fichier n'est pas d'un format accepté.
 */
export function detecterFormat(octets: Uint8Array): FormatAccepte | null {
  if (commencePar(octets, [0xff, 0xd8, 0xff])) return FORMATS.jpeg;
  if (commencePar(octets, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return FORMATS.png;
  const debut6 = ascii(octets, 0, 6);
  if (debut6 === "GIF87a" || debut6 === "GIF89a") return FORMATS.gif;
  if (ascii(octets, 0, 4) === "RIFF" && ascii(octets, 8, 12) === "WEBP") return FORMATS.webp;
  if (ascii(octets, 0, 5) === "%PDF-") return FORMATS.pdf;

  const bloc = ascii(octets, 4, 8);
  if (bloc === "ftyp") {
    const marque = ascii(octets, 8, 12);
    if (marque === "qt  ") return FORMATS.mov;
    if (MARQUES_MP4.has(marque)) return FORMATS.mp4;
    return null;
  }
  // Ancien QuickTime : le fichier commence par un bloc connu, précédé de sa taille.
  if (BLOCS_QUICKTIME.has(bloc) && octets.length >= 12) return FORMATS.mov;
  return null;
}

/** Format annoncé par le navigateur (type déclaré, sinon extension). Indicatif seulement. */
export function formatAnnonce(fichier: { nom: string; mime?: string | null }): FormatAccepte | null {
  const mime = (fichier.mime ?? "").trim().toLowerCase();
  const parMime = LISTE_FORMATS.find((f) => f.mime === mime);
  if (parMime) return parMime;
  const point = fichier.nom.lastIndexOf(".");
  const extension = point >= 0 ? fichier.nom.slice(point + 1).trim().toLowerCase() : "";
  return LISTE_FORMATS.find((f) => f.extensions.includes(extension)) ?? null;
}

// ───────────────────────── Messages de refus ─────────────────────────

export function messageFormatRefuse(nom: string, types?: readonly TypeMedia[] | null): string {
  return `« ${nom} » n'est pas accepté. Choisis un fichier parmi : ${phraseFormats(types)}.`;
}

export function messageTropLourd(nom: string, taille: number, type: TypeMedia | null): string {
  const limite = type ? TAILLES_MAX[type] : TAILLE_MAX_ABSOLUE;
  const pour = type ? ` pour ${NOM_TYPE[type]}` : "";
  return `« ${nom} » pèse ${formatTaille(taille)}. La limite est de ${formatTaille(limite).replace(",0", "")}${pour} : allège le fichier, puis renvoie-le.`;
}

export function messageFichierVide(nom: string): string {
  return `« ${nom} » est vide. Vérifie le fichier, puis renvoie-le.`;
}

/** Refus lié au poids, ou `null` si le poids convient. */
export function controlerTaille(nom: string, taille: number, type: TypeMedia | null): string | null {
  if (!Number.isFinite(taille) || taille <= 0) return messageFichierVide(nom);
  const limite = type ? TAILLES_MAX[type] : TAILLE_MAX_ABSOLUE;
  return taille > limite ? messageTropLourd(nom, taille, type) : null;
}

/**
 * Premier tri dans le navigateur, d'après ce que le fichier annonce.
 * Renvoie le message de refus, ou `null` si l'envoi peut commencer (le
 * serveur recontrôle le vrai type et le poids).
 */
export function preControlerFichier(
  fichier: { nom: string; taille: number; mime?: string | null },
  types?: readonly TypeMedia[] | null,
): string | null {
  const nom = nettoyerNom(fichier.nom);
  const format = formatAnnonce(fichier);
  if (!format) return messageFormatRefuse(nom, types);
  if (types && types.length > 0 && !types.includes(format.type)) return messageFormatRefuse(nom, types);
  return controlerTaille(nom, fichier.taille, format.type);
}

// ───────────────────────── Nom et mesures ─────────────────────────

/**
 * Nom affichable d'un fichier : sans dossier, sans caractère de contrôle,
 * 200 caractères au plus. Il ne sert jamais à construire un chemin.
 */
export function nettoyerNom(nom: string | null | undefined): string {
  const brut = (nom ?? "").normalize("NFC");
  const sansDossier = brut.split(/[\\/]/).pop() ?? "";
  const propre = sansDossier
    .replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!propre || /^\.+$/.test(propre)) return "Fichier sans nom";
  return propre.length > NOM_MAX ? propre.slice(0, NOM_MAX).trim() : propre;
}

export interface MesuresMedia {
  largeur: number | null;
  hauteur: number | null;
  dureeSecondes: number | null;
}

function cote(valeur: unknown): number | null {
  const n = typeof valeur === "string" ? Number(valeur) : valeur;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const entier = Math.round(n);
  return entier >= 1 && entier <= COTE_MAX ? entier : null;
}

/**
 * Mesures relevées dans le navigateur, ramenées à des valeurs plausibles :
 * une valeur absurde est ignorée plutôt que de faire échouer l'envoi.
 */
export function assainirMesures(
  mesures: { largeur?: unknown; hauteur?: unknown; dureeSecondes?: unknown },
  type: TypeMedia,
): MesuresMedia {
  if (type === "DOCUMENT") return { largeur: null, hauteur: null, dureeSecondes: null };
  const largeur = cote(mesures.largeur);
  const hauteur = cote(mesures.hauteur);
  const brute = typeof mesures.dureeSecondes === "string" ? Number(mesures.dureeSecondes) : mesures.dureeSecondes;
  const duree =
    type === "VIDEO" && typeof brute === "number" && Number.isFinite(brute) && brute > 0 && brute <= DUREE_MAX_SECONDES
      ? Math.round(brute * 10) / 10
      : null;
  // Une seule des deux cotes ne veut rien dire.
  const complet = largeur !== null && hauteur !== null;
  return { largeur: complet ? largeur : null, hauteur: complet ? hauteur : null, dureeSecondes: duree };
}
