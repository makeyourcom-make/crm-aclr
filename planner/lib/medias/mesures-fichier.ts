/**
 * Mesures d'un fichier déjà sur le disque du serveur : largeur, hauteur et,
 * pour une vidéo, durée. Sert aux fichiers qui n'arrivent pas par le
 * navigateur (import par lien du connecteur Claude) : dans la médiathèque,
 * c'est le navigateur qui mesure (components/medias/mesures.ts).
 *
 *   mesurerFichier(chemin, format)   → { largeur, hauteur, dureeSecondes }
 *   convertirEnJpeg(source, cible)   → écrit un JPEG (fond blanc sous la transparence)
 *   mesuresVideo(lire, taille)       → lecture d'un MP4 ou MOV par morceaux (testable sans disque)
 *
 * Une mesure impossible rend `null` : elle ne fait jamais échouer un envoi.
 * Les contrôles des réseaux ignorent une mesure absente.
 */
import { open } from "node:fs/promises";

import type { FormatAccepte } from "@planner/lib/medias/regles";

export interface MesuresFichier {
  largeur: number | null;
  hauteur: number | null;
  dureeSecondes: number | null;
}

const AUCUNE: MesuresFichier = { largeur: null, hauteur: null, dureeSecondes: null };

/** Lit `longueur` octets à partir de `debut` ; moins si la fin du fichier arrive avant. */
export type LecteurParMorceaux = (debut: number, longueur: number) => Promise<Uint8Array>;

/** Au-delà, l'index d'une vidéo n'est pas lu : la vidéo reste sans mesure. */
const INDEX_VIDEO_MAX = 64 * 1024 * 1024;
/** Garde-fou : nombre de blocs parcourus à la racine du fichier. */
const BLOCS_MAX = 4096;

function u32(octets: Uint8Array, position: number): number {
  return (
    ((octets[position] << 24) >>> 0) +
    (octets[position + 1] << 16) +
    (octets[position + 2] << 8) +
    octets[position + 3]
  );
}

function u64(octets: Uint8Array, position: number): number {
  return u32(octets, position) * 2 ** 32 + u32(octets, position + 4);
}

function i32(octets: Uint8Array, position: number): number {
  return u32(octets, position) | 0;
}

function type(octets: Uint8Array, position: number): string {
  return String.fromCharCode(octets[position], octets[position + 1], octets[position + 2], octets[position + 3]);
}

interface Bloc {
  type: string;
  /** Début du contenu (après l'en-tête). */
  debut: number;
  /** Fin du bloc (exclue). */
  fin: number;
}

/** Blocs contenus dans `octets[debut, fin)`. Un bloc mal formé arrête la lecture. */
function blocs(octets: Uint8Array, debut: number, fin: number): Bloc[] {
  const trouves: Bloc[] = [];
  let position = debut;
  while (position + 8 <= fin && trouves.length < BLOCS_MAX) {
    let taille = u32(octets, position);
    let enTete = 8;
    if (taille === 1) {
      if (position + 16 > fin) break;
      taille = u64(octets, position + 8);
      enTete = 16;
    } else if (taille === 0) {
      taille = fin - position;
    }
    if (taille < enTete || position + taille > fin) break;
    trouves.push({ type: type(octets, position + 4), debut: position + enTete, fin: position + taille });
    position += taille;
  }
  return trouves;
}

function dureeDepuisMvhd(octets: Uint8Array, bloc: Bloc): number | null {
  const version = octets[bloc.debut];
  const base = bloc.debut + 4;
  const longue = version === 1;
  if (bloc.fin - base < (longue ? 28 : 16)) return null;
  const echelle = u32(octets, base + (longue ? 16 : 8));
  const duree = longue ? u64(octets, base + 20) : u32(octets, base + 12);
  if (echelle === 0 || duree === 0 || (!longue && duree === 0xffffffff)) return null;
  const secondes = duree / echelle;
  return Number.isFinite(secondes) && secondes > 0 ? Math.round(secondes * 10) / 10 : null;
}

function cotesDepuisTkhd(octets: Uint8Array, bloc: Bloc): { largeur: number; hauteur: number } | null {
  const version = octets[bloc.debut];
  // Après version et drapeaux : dates, piste, durée, réservés, calque, groupe, volume, puis la matrice.
  const matrice = bloc.debut + 4 + (version === 1 ? 32 : 20) + 16;
  if (matrice + 44 > bloc.fin) return null;
  const largeur = Math.round(u32(octets, matrice + 36) / 65536);
  const hauteur = Math.round(u32(octets, matrice + 40) / 65536);
  if (largeur <= 0 || hauteur <= 0) return null;
  // Vidéo filmée téléphone couché ou debout : la matrice dit si l'image est tournée d'un quart de tour.
  const a = i32(octets, matrice);
  const d = i32(octets, matrice + 16);
  const b = i32(octets, matrice + 4);
  const c = i32(octets, matrice + 12);
  const quartDeTour = a === 0 && d === 0 && b !== 0 && c !== 0;
  return quartDeTour ? { largeur: hauteur, hauteur: largeur } : { largeur, hauteur };
}

/** Mesures d'un MP4 ou d'un MOV, lues dans son index (bloc « moov »), où qu'il soit dans le fichier. */
export async function mesuresVideo(lire: LecteurParMorceaux, taille: number): Promise<MesuresFichier> {
  let position = 0;
  for (let i = 0; i < BLOCS_MAX && position + 8 <= taille; i++) {
    const enTete = await lire(position, 16);
    if (enTete.length < 8) break;
    let longueur = u32(enTete, 0);
    let debutContenu = 8;
    if (longueur === 1) {
      if (enTete.length < 16) break;
      longueur = u64(enTete, 8);
      debutContenu = 16;
    } else if (longueur === 0) {
      longueur = taille - position;
    }
    if (longueur < debutContenu || position + longueur > taille) break;

    if (type(enTete, 4) === "moov") {
      const contenu = longueur - debutContenu;
      if (contenu > INDEX_VIDEO_MAX) return AUCUNE;
      const moov = await lire(position + debutContenu, contenu);
      if (moov.length < contenu) return AUCUNE;
      let dureeSecondes: number | null = null;
      let cotes: { largeur: number; hauteur: number } | null = null;
      for (const bloc of blocs(moov, 0, moov.length)) {
        if (bloc.type === "mvhd") dureeSecondes = dureeDepuisMvhd(moov, bloc);
        if (bloc.type === "trak" && !cotes) {
          const tkhd = blocs(moov, bloc.debut, bloc.fin).find((b) => b.type === "tkhd");
          // Une piste son a des cotes nulles : on garde la première piste qui a une image.
          if (tkhd) cotes = cotesDepuisTkhd(moov, tkhd);
        }
      }
      return { largeur: cotes?.largeur ?? null, hauteur: cotes?.hauteur ?? null, dureeSecondes };
    }
    position += longueur;
  }
  return AUCUNE;
}

async function mesuresImage(chemin: string): Promise<MesuresFichier> {
  const { default: sharp } = await import("sharp");
  const infos = await sharp(chemin).metadata();
  const largeur = infos.width ?? null;
  // Image animée : la hauteur d'une seule image, pas de la bande entière.
  const hauteur = infos.pageHeight ?? infos.height ?? null;
  if (!largeur || !hauteur) return AUCUNE;
  // Photo de téléphone : les orientations 5 à 8 échangent largeur et hauteur à l'affichage.
  const tournee = (infos.orientation ?? 1) >= 5;
  return {
    largeur: tournee ? hauteur : largeur,
    hauteur: tournee ? largeur : hauteur,
    dureeSecondes: null,
  };
}

/** Mesures d'un fichier du disque, selon son format reconnu. Ne lève jamais d'erreur. */
export async function mesurerFichier(chemin: string, format: FormatAccepte): Promise<MesuresFichier> {
  try {
    if (format.type === "IMAGE") return await mesuresImage(chemin);
    if (format.type !== "VIDEO") return AUCUNE;
    const fichier = await open(/* turbopackIgnore: true */ chemin, "r");
    try {
      const { size } = await fichier.stat();
      return await mesuresVideo(async (debut, longueur) => {
        const tampon = Buffer.alloc(longueur);
        const { bytesRead } = await fichier.read(tampon, 0, longueur, debut);
        return tampon.subarray(0, bytesRead);
      }, size);
    } finally {
      await fichier.close();
    }
  } catch (erreur) {
    console.error("[medias] mesure du fichier impossible :", erreur);
    return AUCUNE;
  }
}

/**
 * Écrit `cible` : l'image `source` en JPEG, remise à l'endroit, sur fond blanc
 * là où elle était transparente. Instagram n'accepte que ce format.
 */
export async function convertirEnJpeg(source: string, cible: string): Promise<void> {
  const { default: sharp } = await import("sharp");
  await sharp(source)
    .rotate()
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(cible);
}
