/**
 * Exemples joints à une demande : liens, images et vidéos (contrat, section 80). Sans base :
 * utilisable dans le navigateur comme sur le serveur.
 *
 * Les adresses sont écrites à la fin du message, sous « Exemples : », une par ligne. Le message
 * reste un simple texte : e-mails, historique et robots le lisent sans rien changer d'autre.
 */
export const EXEMPLES_MAX = 5;
export const EXEMPLE_IMAGE_MAX = 15 * 1024 * 1024;
export const EXEMPLE_VIDEO_MAX = 100 * 1024 * 1024;
export const EXEMPLE_PLANCHE_MAX = 3 * 1024 * 1024;

/** Type du fichier → extension. */
export const FORMATS_EXEMPLE: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};
export const ACCEPTE_EXEMPLES = Object.keys(FORMATS_EXEMPLE).join(",");

/** Le type d'un fichier choisi ; Windows laisse parfois celui d'un .mov vide. */
export function typeExemple(fichier: { type: string; name: string }): string | null {
  if (FORMATS_EXEMPLE[fichier.type]) return fichier.type;
  const extension = fichier.name.split(".").pop()?.toLowerCase().replace("jpeg", "jpg");
  return fichier.type === "" ? (Object.entries(FORMATS_EXEMPLE).find(([, e]) => e === extension)?.[0] ?? null) : null;
}
export const poidsMaxExemple = (type: string) => (type.startsWith("video/") ? EXEMPLE_VIDEO_MAX : EXEMPLE_IMAGE_MAX);

/** Les liens écrits dans un texte. */
export const liensDe = (texte: string): string[] => [...new Set((texte.match(/https?:\/\/[^\s<>"«»]+/g) ?? []).map((l) => l.replace(/[).,;:!?\]]+$/, "")))];

const TITRE = "Exemples :";
const BLOC = /(?:^|\n\n)Exemples :\n((?:https?:\/\/\S+(?:\n|$)){1,20})$/;

export function avecExemples(texte: string, adresses: readonly string[]): string {
  const propre = texte.trim();
  return adresses.length === 0 ? propre : [propre, `${TITRE}\n${adresses.join("\n")}`].filter(Boolean).join("\n\n");
}

/** L'inverse : les mots de la personne d'un côté, les adresses de l'autre. */
export function separerExemples(texte: string): { texte: string; exemples: string[] } {
  const bloc = BLOC.exec(texte);
  if (!bloc) return { texte, exemples: [] };
  return { texte: texte.slice(0, bloc.index), exemples: bloc[1].trim().split("\n") };
}

/** Un fichier joint par ce chemin : notre stockage, dossier « exemples ». */
export function genreExemple(adresse: string): "image" | "video" | "lien" {
  if (!URL.canParse(adresse)) return "lien";
  const { protocol, hostname, pathname } = new URL(adresse);
  if (protocol !== "https:" || !/\.blob\.vercel-storage\.com$/i.test(hostname) || !pathname.startsWith("/exemples/")) return "lien";
  return /\.(mp4|mov|webm)$/.test(pathname) ? "video" : /\.(jpg|png|webp|gif)$/.test(pathname) ? "image" : "lien";
}

/** Les images d'une vidéo jointe, tirées par le navigateur à l'envoi : à côté du fichier. */
export const adressePlanche = (video: string) => `${video}.planche.jpg`;

/** Ce que la personne prépare dans le formulaire. */
export interface FichierExemple {
  id: string;
  nom: string;
  genre: "image" | "video";
  /** Part déjà envoyée, de 0 à 1. */
  part: number;
  /** null : envoi en cours. */
  adresse: string | null;
}
export interface Exemples {
  fichiers: FichierExemple[];
  lien: string;
}
export const SANS_EXEMPLE: Exemples = { fichiers: [], lien: "" };
export const envoiEnCours = (e: Exemples) => e.fichiers.some((f) => f.adresse === null);
export const aDesExemples = (e: Exemples) => e.fichiers.length > 0 || e.lien.trim() !== "";

/** Les liens saisis, un ou plusieurs ; « www.exemple.ch » vaut « https://www.exemple.ch ». null : ce n'est pas un lien. */
export function lireLiens(saisie: string): string[] | null {
  const liens: string[] = [];
  for (const mot of saisie.split(/[\s,;]+/).filter(Boolean)) {
    const adresse = /^https?:\/\//i.test(mot) ? mot : `https://${mot}`;
    if (!URL.canParse(adresse) || !/\.[a-z]{2,}$/i.test(new URL(adresse).hostname)) return null;
    liens.push(adresse);
  }
  return liens;
}

/** Le message complet à envoyer, ou la raison qui l'empêche. */
export function messageComplet(texte: string, exemples: Exemples, vous: boolean): { texte: string } | { erreur: string } {
  if (envoiEnCours(exemples)) return { erreur: "Le fichier joint est encore en cours d'envoi." };
  const liens = lireLiens(exemples.lien);
  if (!liens) return { erreur: vous ? "Le lien d'exemple n'est pas valable : copiez-le en entier." : "Le lien d'exemple n'est pas valable : copie-le en entier." };
  const adresses = [...new Set([...exemples.fichiers.flatMap((f) => f.adresse ?? []), ...liens])];
  if (adresses.length > EXEMPLES_MAX) return { erreur: `${EXEMPLES_MAX} exemples au plus.` };
  return { texte: avecExemples(texte, adresses) };
}
