/**
 * Dossiers de la médiathèque (contrat, section 96) : formes et règles de
 * rangement. Sans base : utilisable dans le navigateur comme sur le serveur.
 */
import { z } from "zod";

export const CLE_MARQUES_DOSSIERS = "medias-dossiers:marques";
export const prefixeDossiers = (marqueId: string) => `medias-dossiers:${marqueId}:`;
export const cleDossier = (marqueId: string, id: string) => `${prefixeDossiers(marqueId)}d:${id}`;
/** Place d'un fichier : la valeur est l'identifiant de son dossier. Pas de ligne : premier niveau. */
export const clePlace = (marqueId: string, mediaId: string) => `${prefixeDossiers(marqueId)}m:${mediaId}`;

export const NOM_DOSSIER_MAX = 80;
export const PROFONDEUR_MAX = 8;
/** Fichiers déplacés en un geste. */
export const LOT_MAX = 200;
/** Fichiers choisis ensemble pour une publication. */
export const PUBLICATION_MAX = 20;

export const SchemaDossier = z.object({ id: z.string(), nom: z.string(), parent: z.string().nullable().default(null) });
export type DossierMedias = z.infer<typeof SchemaDossier>;

/** Ce que la page montre d'une médiathèque rangée en dossiers. */
export interface RangementVue {
  dossiers: DossierMedias[];
  /** Dossier ouvert ; null : premier niveau. */
  dossier: string | null;
  /** Vrai : la liste ne montre que ce qui n'est dans aucune publication, tous dossiers confondus. */
  restants: boolean;
  nbRestants: number;
  /** Fichiers de chaque dossier, sous-dossiers compris. */
  parDossier: Record<string, number>;
}

const DOSSIER_DISPARU = "Ce dossier n'existe plus. Recharge la page.";
const comparer = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true, sensitivity: "base" });

export function nettoyerNomDossier(nom: string): string {
  return nom.normalize("NFC").replace(/[\u0000-\u001f\u007f\\/]/g, " ").replace(/\s+/g, " ").trim().slice(0, NOM_DOSSIER_MAX).trim();
}

export function sousDossiers(dossiers: readonly DossierMedias[], parent: string | null): DossierMedias[] {
  return dossiers.filter((d) => d.parent === parent).sort((a, b) => comparer(a.nom, b.nom));
}

/** Du premier niveau au dossier lui-même ; vide pour le premier niveau ou un dossier inconnu. */
export function cheminDossier(dossiers: readonly DossierMedias[], id: string | null): DossierMedias[] {
  const chemin: DossierMedias[] = [];
  let courant = id;
  while (courant && !chemin.some((d) => d.id === courant)) {
    const dossier = dossiers.find((d) => d.id === courant);
    if (!dossier) break;
    chemin.unshift(dossier);
    courant = dossier.parent;
  }
  return chemin;
}

/** Le dossier et tous ses sous-dossiers. */
export function brancheDossier(dossiers: readonly DossierMedias[], id: string): Set<string> {
  return new Set([id, ...dossiers.filter((d) => cheminDossier(dossiers, d.id).some((c) => c.id === id)).map((d) => d.id)]);
}

/** Tous les dossiers dans l'ordre de l'arbre, avec leur niveau (0 : premier niveau). */
export function arbreDossiers(dossiers: readonly DossierMedias[], parent: string | null = null, niveau = 0): { dossier: DossierMedias; niveau: number }[] {
  if (niveau > PROFONDEUR_MAX) return [];
  return sousDossiers(dossiers, parent).flatMap((dossier) => [{ dossier, niveau }, ...arbreDossiers(dossiers, dossier.id, niveau + 1)]);
}

export function nomPris(dossiers: readonly DossierMedias[], nom: string, parent: string | null, sauf?: string): boolean {
  return dossiers.some((d) => d.id !== sauf && d.parent === parent && comparer(d.nom, nom) === 0);
}

/** Pourquoi un dossier de ce nom ne peut pas être créé là ; null : il peut. */
export function refusCreation(dossiers: readonly DossierMedias[], nom: string, parent: string | null): string | null {
  if (!nom) return "Donne un nom au dossier.";
  const niveau = cheminDossier(dossiers, parent).length;
  if (parent && niveau === 0) return DOSSIER_DISPARU;
  if (niveau >= PROFONDEUR_MAX) return `Pas plus de ${PROFONDEUR_MAX} niveaux de dossiers.`;
  return nomPris(dossiers, nom, parent) ? `Il y a déjà un dossier « ${nom} » ici.` : null;
}

/** Pourquoi ces dossiers ne peuvent pas aller là ; null : ils peuvent. */
export function refusDeplacement(dossiers: readonly DossierMedias[], ids: readonly string[], vers: string | null): string | null {
  const niveau = cheminDossier(dossiers, vers).length;
  if (vers && niveau === 0) return DOSSIER_DISPARU;
  for (const id of ids) {
    const dossier = dossiers.find((d) => d.id === id);
    if (!dossier) return DOSSIER_DISPARU;
    const branche = brancheDossier(dossiers, id);
    if (vers && branche.has(vers)) return `« ${dossier.nom} » ne peut pas aller dans lui-même.`;
    const base = cheminDossier(dossiers, id).length;
    const hauteur = Math.max(...[...branche].map((b) => cheminDossier(dossiers, b).length - base + 1));
    if (niveau + hauteur > PROFONDEUR_MAX) return `Pas plus de ${PROFONDEUR_MAX} niveaux de dossiers.`;
    if (nomPris(dossiers, dossier.nom, vers, id)) return `Il y a déjà un dossier « ${dossier.nom} » à cet endroit.`;
  }
  return null;
}

/** « Terrasse », ou « Terrasse (2) » si le nom est déjà pris à cet endroit. */
export function nomLibre(dossiers: readonly DossierMedias[], nom: string, parent: string | null, sauf: string): string {
  let essai = nom;
  for (let n = 2; nomPris(dossiers, essai, parent, sauf); n += 1) essai = `${nom} (${n})`;
  return essai;
}
