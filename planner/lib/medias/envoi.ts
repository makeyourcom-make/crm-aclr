/**
 * Réception d'un fichier par morceaux (mode de stockage local).
 *
 * Pourquoi des morceaux : une requête qui traverse le proxy de Next est
 * recopiée en mémoire et tronquée au-delà de 10 Mo. Le navigateur découpe donc
 * le fichier en morceaux de 8 Mo, envoyés l'un après l'autre ; chaque morceau
 * est écrit sur le disque au fil de l'eau, jamais gardé en mémoire. Une vidéo
 * d'un gigaoctet n'occupe ainsi que quelques mégaoctets de mémoire.
 *
 *   recevoirMorceau(acteur, description, corps)   → { termine: false, recu } puis { termine: true, media }
 *   recevoirVignette(acteur, description, corps)  image d'aperçu d'une vidéo, avant le dernier morceau
 *   abandonnerEnvoi(acteur, description)          efface ce qui a été reçu
 *
 * Contrôles : équipe et accès au client avant le premier octet ; vrai format
 * lu dans les premiers octets dès le premier morceau ; poids selon le type.
 * Le fichier en cours d'envoi vit dans un dossier temporaire, hors du dossier
 * public ; il n'est déplacé dans le stockage qu'une fois complet et vérifié.
 *
 * Fichier serveur uniquement.
 */
import { createHash } from "node:crypto";
import { mkdir, open, readdir, stat, truncate, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { Media } from "@myc/planner-prisma";

import { ErreurMetier } from "@planner/lib/erreurs";
import type { Acteur } from "@planner/lib/permissions";
import { stockage as stockageActif, type FichierStocke, type Stockage } from "@planner/lib/stockage";

import { enregistrerMedia, exigerMarquePourAjout } from "./index";
import {
  controlerTaille,
  detecterFormat,
  FORMATS,
  messageFormatRefuse,
  messageTropLourd,
  nettoyerNom,
  OCTETS_SIGNATURE,
  TAILLE_MAX_ABSOLUE,
  TAILLE_MAX_VIGNETTE,
  TAILLE_MORCEAU,
  type FormatAccepte,
} from "./regles";

/** Refus d'un envoi, avec le code de réponse qui convient et, parfois, ce que le serveur a déjà reçu. */
export class ErreurEnvoi extends ErreurMetier {
  readonly statut: number;
  /** Nombre d'octets déjà reçus : le navigateur reprend l'envoi à cet endroit. */
  readonly recu?: number;

  constructor(message: string, statut: number, recu?: number) {
    super(message);
    this.name = "ErreurEnvoi";
    this.statut = statut;
    this.recu = recu;
  }
}

export interface DescriptionEnvoi {
  /** Identifiant tiré au hasard par le navigateur pour ce fichier. */
  envoiId: string;
  marqueId: string;
  /** Poids total du fichier, en octets. */
  total: number;
}

export interface DescriptionMorceau extends DescriptionEnvoi {
  /** Position du premier octet de ce morceau dans le fichier. */
  debut: number;
  /** Nom d'origine du fichier (affichage seulement). */
  nom: string;
  largeur?: unknown;
  hauteur?: unknown;
  dureeSecondes?: unknown;
}

export interface OptionsEnvoi {
  stockage?: Stockage;
  /** Dossier des envois en cours ; par défaut dans le dossier temporaire du système. */
  dossier?: string;
  tailleMorceau?: number;
}

export type ResultatMorceau = { termine: false; recu: number } | { termine: true; media: Media };

const FORME_ENVOI = /^[A-Za-z0-9_-]{16,64}$/;
const AGE_MAX_ENVOI_MS = 24 * 60 * 60 * 1000;
const ENVOI_ILLISIBLE = "L'envoi n'a pas pu être lu. Recharge la page, puis renvoie le fichier.";
const ENVOI_INTERROMPU = "L'envoi a été interrompu. Vérifie ta connexion, puis renvoie le fichier.";

export function dossierEnvoisParDefaut(): string {
  return path.join(/* turbopackIgnore: true */ os.tmpdir(), "myc-planner-envois");
}

/** Envois en cours d'écriture dans ce processus : un seul morceau à la fois par fichier. */
const enCours = new Set<string>();

function entier(valeur: unknown): number | null {
  return typeof valeur === "number" && Number.isSafeInteger(valeur) && valeur >= 0 ? valeur : null;
}

function verifierDescription(description: DescriptionEnvoi): void {
  if (typeof description.envoiId !== "string" || !FORME_ENVOI.test(description.envoiId)) {
    throw new ErreurEnvoi(ENVOI_ILLISIBLE, 400);
  }
  const total = entier(description.total);
  if (total === null || total === 0) throw new ErreurEnvoi(ENVOI_ILLISIBLE, 400);
}

/**
 * Nom des fichiers temporaires d'un envoi. Il dépend de la personne, du
 * client, de l'identifiant d'envoi et du poids annoncé : changer l'un d'eux
 * en cours de route désigne un autre fichier, jamais celui d'un autre envoi.
 */
function cleEnvoi(acteurId: string, description: DescriptionEnvoi): string {
  return createHash("sha256")
    .update([acteurId, description.marqueId, description.envoiId, String(description.total)].join("\n"))
    .digest("hex")
    .slice(0, 48);
}

function chemins(dossier: string, cle: string) {
  return {
    fichier: path.join(/* turbopackIgnore: true */ dossier, `${cle}.part`),
    vignette: path.join(/* turbopackIgnore: true */ dossier, `${cle}.vignette`),
  };
}

async function taille(chemin: string): Promise<number> {
  try {
    return (await stat(/* turbopackIgnore: true */ chemin)).size;
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw erreur;
  }
}

async function effacer(...cheminsAEffacer: string[]): Promise<void> {
  await Promise.all(cheminsAEffacer.map((c) => unlink(/* turbopackIgnore: true */ c).catch(() => undefined)));
}

async function lireDebut(chemin: string, octets: number): Promise<Uint8Array> {
  const fichier = await open(/* turbopackIgnore: true */ chemin, "r");
  try {
    const tampon = Buffer.alloc(octets);
    const { bytesRead } = await fichier.read(tampon, 0, octets, 0);
    return tampon.subarray(0, bytesRead);
  } finally {
    await fichier.close();
  }
}

/** Efface les envois abandonnés depuis plus d'un jour. Ne lève jamais d'erreur. */
export async function purgerEnvoisAbandonnes(
  dossier: string = dossierEnvoisParDefaut(),
  maintenant: Date = new Date(),
  ageMaxMs: number = AGE_MAX_ENVOI_MS,
): Promise<number> {
  let effaces = 0;
  try {
    for (const nom of await readdir(/* turbopackIgnore: true */ dossier)) {
      if (!nom.endsWith(".part") && !nom.endsWith(".vignette")) continue;
      const chemin = path.join(/* turbopackIgnore: true */ dossier, nom);
      const infos = await stat(/* turbopackIgnore: true */ chemin).catch(() => null);
      if (infos && maintenant.getTime() - infos.mtimeMs > ageMaxMs) {
        await unlink(/* turbopackIgnore: true */ chemin).catch(() => undefined);
        effaces++;
      }
    }
  } catch {
    // Dossier absent ou illisible : rien à purger.
  }
  return effaces;
}

/**
 * Reçoit un morceau et l'ajoute au fichier en cours. Au dernier morceau, le
 * fichier est vérifié, déposé dans le stockage et enregistré.
 */
export async function recevoirMorceau(
  acteur: Acteur,
  description: DescriptionMorceau,
  corps: AsyncIterable<Uint8Array>,
  options: OptionsEnvoi = {},
): Promise<ResultatMorceau> {
  verifierDescription(description);
  const nom = nettoyerNom(description.nom);
  const debut = entier(description.debut);
  if (debut === null || debut >= description.total) throw new ErreurEnvoi(ENVOI_ILLISIBLE, 400);
  if (description.total > TAILLE_MAX_ABSOLUE) {
    throw new ErreurEnvoi(messageTropLourd(nom, description.total, null), 413);
  }

  // Session, accès au client : avant d'écrire le moindre octet.
  await exigerMarquePourAjout(acteur, description.marqueId);
  if (acteur.type !== "utilisateur") throw new ErreurEnvoi(ENVOI_ILLISIBLE, 403);

  const dossier = options.dossier ?? dossierEnvoisParDefaut();
  const tailleMorceau = options.tailleMorceau ?? TAILLE_MORCEAU;
  const cle = cleEnvoi(acteur.id, description);
  const { fichier, vignette } = chemins(dossier, cle);

  if (enCours.has(cle)) {
    throw new ErreurEnvoi("Ce fichier est déjà en cours d'envoi. Patiente un instant.", 409);
  }
  enCours.add(cle);
  try {
    await mkdir(/* turbopackIgnore: true */ dossier, { recursive: true });
    if (debut === 0) {
      // Nouvel envoi (ou reprise depuis le début) : on repart d'un fichier vide.
      await effacer(fichier);
      void purgerEnvoisAbandonnes(dossier);
    } else {
      const dejaRecu = await taille(fichier);
      if (dejaRecu !== debut) {
        throw new ErreurEnvoi("L'envoi a repris au mauvais endroit.", 409, dejaRecu);
      }
    }

    // Écriture au fil de l'eau : chaque bloc est écrit avant de lire le suivant.
    let ecrits = 0;
    const sortie = await open(/* turbopackIgnore: true */ fichier, "a");
    try {
      for await (const bloc of corps) {
        ecrits += bloc.byteLength;
        if (ecrits > tailleMorceau || debut + ecrits > description.total) {
          throw new ErreurEnvoi(ENVOI_ILLISIBLE, 413);
        }
        await sortie.write(bloc);
      }
    } catch (erreur) {
      await sortie.close();
      // On revient à l'état d'avant ce morceau : il pourra être renvoyé.
      if (debut === 0) await effacer(fichier);
      else await truncate(/* turbopackIgnore: true */ fichier, debut).catch(() => undefined);
      if (erreur instanceof ErreurEnvoi) throw erreur;
      throw new ErreurEnvoi(ENVOI_INTERROMPU, 400, debut);
    }
    await sortie.close();
    if (ecrits === 0) throw new ErreurEnvoi(ENVOI_INTERROMPU, 400, debut);

    // Premier morceau : le vrai format se lit dans les premiers octets.
    if (debut === 0) {
      const format = detecterFormat(await lireDebut(fichier, OCTETS_SIGNATURE));
      if (!format) {
        await effacer(fichier, vignette);
        throw new ErreurEnvoi(messageFormatRefuse(nom), 415);
      }
      const refus = controlerTaille(nom, description.total, format.type);
      if (refus) {
        await effacer(fichier, vignette);
        throw new ErreurEnvoi(refus, 413);
      }
    }

    const recu = debut + ecrits;
    if (recu < description.total) return { termine: false, recu };

    return { termine: true, media: await terminer(acteur, description, nom, { fichier, vignette }, options) };
  } finally {
    enCours.delete(cle);
  }
}

/** Fichier complet : dernier contrôle, dépôt dans le stockage, ligne en base. */
async function terminer(
  acteur: Acteur,
  description: DescriptionMorceau,
  nom: string,
  temporaires: { fichier: string; vignette: string },
  options: OptionsEnvoi,
): Promise<Media> {
  const depot = options.stockage ?? stockageActif();
  const poids = await taille(temporaires.fichier);
  const format = detecterFormat(await lireDebut(temporaires.fichier, OCTETS_SIGNATURE));
  if (!format || poids !== description.total) {
    await effacer(temporaires.fichier, temporaires.vignette);
    throw new ErreurEnvoi(format ? ENVOI_INTERROMPU : messageFormatRefuse(nom), format ? 400 : 415);
  }

  let principal: FichierStocke | null = null;
  let apercu: FichierStocke | null = null;
  try {
    principal = await depot.enregistrer({
      marqueId: description.marqueId,
      extension: format.extension,
      mime: format.mime,
      source: { fichier: temporaires.fichier },
    });
    if (format.type === "VIDEO") apercu = await deposerVignette(depot, description.marqueId, temporaires.vignette);
    return await enregistrerMedia(acteur, {
      marqueId: description.marqueId,
      cle: principal.cle,
      url: principal.url,
      nom,
      format,
      tailleOctets: poids,
      mesures: {
        largeur: description.largeur,
        hauteur: description.hauteur,
        dureeSecondes: description.dureeSecondes,
      },
      vignetteUrl: apercu?.url ?? null,
    });
  } catch (erreur) {
    // Rien ne reste dans le stockage si la ligne n'a pas pu être créée.
    if (principal) await depot.supprimer(principal.cle).catch(() => undefined);
    if (apercu) await depot.supprimer(apercu.cle).catch(() => undefined);
    throw erreur;
  } finally {
    await effacer(temporaires.fichier, temporaires.vignette);
  }
}

/** Dépose l'image d'aperçu reçue pour cet envoi, si elle existe et si c'est bien un JPEG. */
async function deposerVignette(depot: Stockage, marqueId: string, chemin: string): Promise<FichierStocke | null> {
  const poids = await taille(chemin);
  if (poids === 0 || poids > TAILLE_MAX_VIGNETTE) return null;
  const format: FormatAccepte | null = detecterFormat(await lireDebut(chemin, OCTETS_SIGNATURE));
  if (format?.cle !== "jpeg") return null;
  try {
    return await depot.enregistrer({
      marqueId,
      extension: FORMATS.jpeg.extension,
      mime: FORMATS.jpeg.mime,
      source: { fichier: chemin },
    });
  } catch {
    // Une vidéo sans image d'aperçu reste utilisable.
    return null;
  }
}

/**
 * Reçoit l'image d'aperçu d'une vidéo (JPEG capturé dans le navigateur), à
 * envoyer avant le dernier morceau du fichier. Elle n'est gardée que si
 * l'envoi aboutit et que le fichier est bien une vidéo.
 */
export async function recevoirVignette(
  acteur: Acteur,
  description: DescriptionEnvoi,
  corps: AsyncIterable<Uint8Array>,
  options: OptionsEnvoi = {},
): Promise<void> {
  verifierDescription(description);
  await exigerMarquePourAjout(acteur, description.marqueId);
  if (acteur.type !== "utilisateur") throw new ErreurEnvoi(ENVOI_ILLISIBLE, 403);

  const blocs: Uint8Array[] = [];
  let poids = 0;
  for await (const bloc of corps) {
    poids += bloc.byteLength;
    if (poids > TAILLE_MAX_VIGNETTE) throw new ErreurEnvoi("L'image d'aperçu est trop lourde.", 413);
    blocs.push(bloc);
  }
  const image = Buffer.concat(blocs);
  if (detecterFormat(image.subarray(0, OCTETS_SIGNATURE))?.cle !== "jpeg") {
    throw new ErreurEnvoi("L'image d'aperçu n'est pas lisible.", 415);
  }

  const dossier = options.dossier ?? dossierEnvoisParDefaut();
  await mkdir(/* turbopackIgnore: true */ dossier, { recursive: true });
  const sortie = await open(/* turbopackIgnore: true */ chemins(dossier, cleEnvoi(acteur.id, description)).vignette, "w");
  try {
    await sortie.write(image);
  } finally {
    await sortie.close();
  }
}

/** Efface ce qui a été reçu pour un envoi annulé. Sans effet s'il n'y a rien. */
export async function abandonnerEnvoi(
  acteur: Acteur,
  description: DescriptionEnvoi,
  options: OptionsEnvoi = {},
): Promise<void> {
  verifierDescription(description);
  if (acteur.type !== "utilisateur") return;
  const { fichier, vignette } = chemins(options.dossier ?? dossierEnvoisParDefaut(), cleEnvoi(acteur.id, description));
  await effacer(fichier, vignette);
}
