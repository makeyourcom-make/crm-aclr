/**
 * Envoi direct du navigateur vers Vercel Blob (STORAGE_MODE=blob).
 *
 * Déroulé (celui du CRM voisin, app/api/blob/upload) :
 *   1. le navigateur demande un jeton d'envoi pour un chemin
 *      « <marqueId>/<identifiant au hasard>.<extension> » ;
 *      `autoriserEnvoiBlob` vérifie la session, l'accès au client et le
 *      chemin, puis fixe le type et le poids que le jeton accepte ;
 *   2. le navigateur envoie le fichier directement à Vercel Blob ;
 *   3. le navigateur annonce la fin de l'envoi ; `confirmerEnvoiBlob`
 *      interroge le stockage (le navigateur n'est pas cru sur parole), relit
 *      les premiers octets pour reconnaître le vrai format, contrôle le
 *      poids, puis crée la ligne du média.
 *
 * Un fichier refusé à l'étape 3 est supprimé du stockage.
 * Fichier serveur uniquement.
 */
import type { Media } from "@myc/planner-prisma";
import { z } from "zod";

import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import type { Acteur } from "@planner/lib/permissions";
import { clientBlobVercel, estUrlBlob, type ClientBlob } from "@planner/lib/stockage";

import { enregistrerMedia, exigerMarquePourAjout } from "./index";
import {
  controlerTaille,
  detecterFormat,
  LISTE_FORMATS,
  messageFormatRefuse,
  nettoyerNom,
  OCTETS_SIGNATURE,
  TAILLE_MAX_VIGNETTE,
  TAILLES_MAX,
} from "./regles";

const SESSION_EXPIREE = "Ta session a expiré. Reconnecte-toi, puis renvoie le fichier.";
const ENVOI_ILLISIBLE = "L'envoi n'a pas pu être préparé. Recharge la page, puis renvoie le fichier.";
const FICHIER_ABSENT = "Le fichier n'est pas arrivé jusqu'au stockage. Renvoie-le.";

const ChargeClient = z.object({ marqueId: z.string().trim().min(1).max(80) });

/** Ce que le jeton d'envoi autorise (options de `handleUpload` du SDK). */
export interface AutorisationBlob {
  allowedContentTypes: string[];
  maximumSizeInBytes: number;
  addRandomSuffix: true;
  tokenPayload: string;
}

/**
 * Étape 1 : décide si un jeton d'envoi peut être remis pour ce chemin.
 * Lève `ErreurAcces` ou `ErreurMetier` ; sinon renvoie les limites du jeton.
 */
export async function autoriserEnvoiBlob(
  acteur: Acteur | null,
  chemin: string,
  chargeClient: string | null,
): Promise<AutorisationBlob> {
  if (!acteur) throw new ErreurAcces("interdit", SESSION_EXPIREE);

  let charge: z.infer<typeof ChargeClient>;
  try {
    charge = ChargeClient.parse(JSON.parse(chargeClient ?? ""));
  } catch {
    throw new ErreurMetier(ENVOI_ILLISIBLE);
  }
  const marque = await exigerMarquePourAjout(acteur, charge.marqueId);

  // « <marqueId>/<16 à 64 caractères sûrs>.<extension d'un format accepté> », rien d'autre.
  const forme = /^([A-Za-z0-9_-]{1,80})\/([A-Za-z0-9_-]{16,64})\.([a-z0-9]{2,5})$/.exec(chemin);
  const format = forme ? LISTE_FORMATS.find((f) => f.extension === forme[3]) : undefined;
  if (!forme || forme[1] !== marque.id || !format) throw new ErreurMetier(ENVOI_ILLISIBLE);

  return {
    allowedContentTypes: [format.mime],
    maximumSizeInBytes: TAILLES_MAX[format.type],
    addRandomSuffix: true,
    tokenPayload: JSON.stringify({ marqueId: marque.id, userId: acteur.type === "utilisateur" ? acteur.id : null }),
  };
}

export interface SaisieConfirmationBlob {
  marqueId: string;
  /** Adresse rendue par Vercel Blob à la fin de l'envoi. */
  url: string;
  nom: string;
  largeur?: unknown;
  hauteur?: unknown;
  dureeSecondes?: unknown;
  /** Adresse de l'image d'aperçu d'une vidéo, envoyée de la même façon. */
  vignetteUrl?: string | null;
}

/** Vrai si un média de la médiathèque s'appuie déjà sur cette adresse (fichier ou image d'aperçu). */
async function dejaReference(url: string): Promise<boolean> {
  const nb = await prisma.media.count({ where: { OR: [{ cle: url }, { url }, { vignetteUrl: url }] } });
  return nb > 0;
}

/**
 * Supprime du stockage un fichier refusé. Jamais un fichier déjà rattaché à
 * un média : une adresse venue du navigateur ne doit pas servir à effacer
 * un fichier de la médiathèque.
 */
async function supprimerSansBruit(client: ClientBlob, url: string | null | undefined): Promise<void> {
  if (!url || !estUrlBlob(url)) return;
  try {
    if (await dejaReference(url)) return;
    await client.del(url);
  } catch {
    // Un fichier orphelin dans le stockage ne doit pas faire échouer le geste.
  }
}

/** Vérifie qu'une adresse désigne bien un fichier de ce client dans le stockage. */
async function infosDuFichier(client: ClientBlob, url: string, marqueId: string) {
  if (!estUrlBlob(url)) throw new ErreurMetier(FICHIER_ABSENT);
  let infos: Awaited<ReturnType<ClientBlob["head"]>>;
  try {
    infos = await client.head(url);
  } catch {
    throw new ErreurMetier(FICHIER_ABSENT);
  }
  // Le fichier doit avoir été déposé dans le dossier de ce client.
  if (!infos.pathname.startsWith(`${marqueId}/`)) {
    throw new ErreurAcces("interdit", "Ce fichier n'appartient pas à ce client.");
  }
  return infos;
}

/** Image d'aperçu acceptée (JPEG léger du même client), sinon supprimée et ignorée. */
async function vignetteVerifiee(client: ClientBlob, url: string | null | undefined, marqueId: string): Promise<string | null> {
  if (!url) return null;
  try {
    const infos = await infosDuFichier(client, url, marqueId);
    if (await dejaReference(infos.url)) return null;
    const format = detecterFormat(await client.lireDebut(infos.url, OCTETS_SIGNATURE));
    if (format?.cle === "jpeg" && infos.size > 0 && infos.size <= TAILLE_MAX_VIGNETTE) return infos.url;
    await supprimerSansBruit(client, infos.url);
  } catch {
    // Une vidéo sans image d'aperçu reste utilisable.
  }
  return null;
}

/**
 * Étape 3 : le fichier est dans Vercel Blob ; on le vérifie et on l'enregistre.
 */
export async function confirmerEnvoiBlob(
  acteur: Acteur,
  saisie: SaisieConfirmationBlob,
  options: { client?: ClientBlob } = {},
): Promise<Media> {
  const client = options.client ?? clientBlobVercel();
  const marque = await exigerMarquePourAjout(acteur, saisie.marqueId);
  const nom = nettoyerNom(saisie.nom);
  const infos = await infosDuFichier(client, saisie.url, marque.id);

  if (await dejaReference(infos.url)) throw new ErreurMetier("Ce fichier est déjà dans la médiathèque.");

  let format: ReturnType<typeof detecterFormat>;
  try {
    format = detecterFormat(await client.lireDebut(infos.url, OCTETS_SIGNATURE));
  } catch {
    throw new ErreurMetier(FICHIER_ABSENT);
  }
  const refus = format ? controlerTaille(nom, infos.size, format.type) : messageFormatRefuse(nom);
  if (!format || refus) {
    await supprimerSansBruit(client, infos.url);
    await supprimerSansBruit(client, saisie.vignetteUrl);
    throw new ErreurMetier(refus ?? messageFormatRefuse(nom));
  }

  let vignetteUrl: string | null = null;
  if (format.type === "VIDEO") vignetteUrl = await vignetteVerifiee(client, saisie.vignetteUrl, marque.id);
  else await supprimerSansBruit(client, saisie.vignetteUrl);

  try {
    return await enregistrerMedia(acteur, {
      marqueId: marque.id,
      cle: infos.url,
      url: infos.url,
      nom,
      format,
      tailleOctets: infos.size,
      mesures: { largeur: saisie.largeur, hauteur: saisie.hauteur, dureeSecondes: saisie.dureeSecondes },
      vignetteUrl,
    });
  } catch (erreur) {
    await supprimerSansBruit(client, infos.url);
    await supprimerSansBruit(client, vignetteUrl);
    throw erreur;
  }
}
