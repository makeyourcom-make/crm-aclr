/**
 * Import d'un fichier dans la médiathèque à partir d'un lien (contrat,
 * section 20). C'est par là qu'entrent les images et vidéos fabriquées
 * ailleurs (outil de génération d'images, de vidéos…) quand Claude prépare une
 * publication : il donne le lien du fichier, le Planner va le chercher.
 *
 *   importerMediaDepuisUrl(acteur, { marqueId, url, nom?, convertirEnJpeg? })  → Media
 *
 * Le serveur va chercher une adresse choisie par un tiers : il ne doit jamais
 * servir de relais vers une machine privée. D'où les règles :
 *   - adresse en https seulement, sans identifiant ni port particulier ;
 *   - le nom d'hôte est résolu ici, chaque adresse obtenue doit être publique,
 *     et la connexion se fait vers l'adresse vérifiée (pas de seconde résolution) ;
 *   - chaque redirection repasse par les mêmes règles (4 au plus) ;
 *   - le format est reconnu dans les premiers octets (jamais d'après le nom ou
 *     le type annoncé) et le poids est plafonné pendant la réception.
 *
 * Les mêmes formats que la médiathèque : JPEG, PNG, WebP, GIF, MP4, MOV, PDF.
 */
import { createWriteStream } from "node:fs";
import { mkdir, stat, unlink } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import https from "node:https";
import { isIP } from "node:net";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import type { Readable } from "node:stream";

import type { Media } from "@myc/planner-prisma";

import { ErreurMetier } from "@planner/lib/erreurs";
import { formatTaille } from "@planner/lib/format";
import { enregistrerMedia, exigerMarquePourAjout } from "@planner/lib/medias";
import { convertirEnJpeg, mesurerFichier } from "@planner/lib/medias/mesures-fichier";
import {
  detecterFormat,
  FORMATS,
  MO,
  nettoyerNom,
  OCTETS_SIGNATURE,
  phraseFormats,
  TAILLES_MAX,
  type FormatAccepte,
} from "@planner/lib/medias/regles";
import type { Acteur } from "@planner/lib/permissions";
import { stockage as stockageActif, type Stockage } from "@planner/lib/stockage";

/** Plafond d'un import par lien, tous types confondus (place du dossier temporaire du serveur). */
export const TAILLE_MAX_IMPORT = 400 * MO;
const REDIRECTIONS_MAX = 4;
const DELAI_MS = 240_000;
const ADRESSE_MAX = 2000;

export interface SaisieImportUrl {
  marqueId: string;
  url: string;
  /** Nom à afficher dans la médiathèque ; par défaut, le nom du fichier dans l'adresse. */
  nom?: string | null;
  /** Image PNG, WebP ou GIF : la ranger en JPEG (Instagram n'accepte que ce format). */
  convertirEnJpeg?: boolean;
  /** Image : ne garder qu'une partie (section 79), par exemple la photo d'une publication sans son texte. Rangée en JPEG. */
  cadre?: Cadre | null;
}

/** Parts de l'image de 0 à 1, comptées après l'avoir redressée ; `redresser` : degrés dans le sens des aiguilles d'une montre. */
export interface Cadre {
  gauche: number;
  haut: number;
  droite: number;
  bas: number;
  redresser?: number;
}

export interface ReponseTelechargement {
  statut: number;
  /** En-têtes en minuscules. */
  enTetes: Record<string, string | undefined>;
  corps: Readable;
}

export interface DependancesImport {
  /** Adresses d'un nom d'hôte ; par défaut, la résolution du système. */
  resoudre?: (hote: string) => Promise<string[]>;
  /** Requête GET vers `url`, connexion faite à `adresse` ; par défaut, node:https. */
  telecharger?: (url: URL, adresse: string) => Promise<ReponseTelechargement>;
  /** Dossier des fichiers en cours de réception. */
  dossier?: string;
  stockage?: Stockage;
}

const ADRESSE_REFUSEE =
  "Ce lien ne peut pas être utilisé : il faut l'adresse complète d'un fichier, en https, sur un site public.";
const FICHIER_INJOIGNABLE =
  "Le fichier n'a pas pu être récupéré à cette adresse. Vérifie que le lien ouvre bien le fichier lui-même, sans connexion à un compte.";

// ───────────────────────── Adresse ─────────────────────────

function ipv4Publique(adresse: string): boolean {
  const [a, b] = adresse.split(".").map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // adresses partagées des opérateurs
  if (a === 169 && b === 254) return false; // lien local, dont les services internes des hébergeurs
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 168 || b === 0)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  return true;
}

/** Vrai pour une adresse IP joignable sur Internet (ni locale, ni privée, ni réservée). */
export function estAdressePublique(adresse: string): boolean {
  const famille = isIP(adresse);
  if (famille === 4) return ipv4Publique(adresse);
  if (famille !== 6) return false;
  const a = adresse.toLowerCase();
  // IPv4 écrite en IPv6 (« ::ffff:10.0.0.1 ») : c'est l'IPv4 qui compte.
  const enIpv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (enIpv4) return ipv4Publique(enIpv4[1]);
  if (a === "::" || a === "::1" || a.startsWith("::ffff:")) return false;
  if (/^f[cd]/.test(a)) return false; // adresses privées
  if (/^fe[89ab]/.test(a)) return false; // lien local
  if (a.startsWith("ff")) return false; // diffusion
  if (a.startsWith("64:ff9b:") || a.startsWith("2001:db8:")) return false;
  return true;
}

/** Lit une adresse de fichier et refuse tout ce qui n'est pas du https public ordinaire. */
export function lireAdresse(valeur: string): URL {
  const texte = (valeur ?? "").trim();
  if (!texte || texte.length > ADRESSE_MAX) throw new ErreurMetier(ADRESSE_REFUSEE);
  let url: URL;
  try {
    url = new URL(texte);
  } catch {
    throw new ErreurMetier(ADRESSE_REFUSEE);
  }
  const hote = url.hostname.toLowerCase();
  const refuse =
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    (url.port !== "" && url.port !== "443") ||
    isIP(hote.replace(/^\[|\]$/g, "")) !== 0 ||
    !hote.includes(".") ||
    /\.(local|localhost|internal|lan|home|test|invalid)$/.test(hote);
  if (refuse) throw new ErreurMetier(ADRESSE_REFUSEE);
  return url;
}

export async function resoudreParDefaut(hote: string): Promise<string[]> {
  const adresses = await lookup(hote, { all: true });
  return adresses.map((a) => a.address);
}

/** Adresse IP vérifiée vers laquelle se connecter pour ce nom d'hôte. */
export async function adresseVerifiee(url: URL, resoudre: (hote: string) => Promise<string[]>): Promise<string> {
  let adresses: string[];
  try {
    adresses = await resoudre(url.hostname);
  } catch {
    throw new ErreurMetier(FICHIER_INJOIGNABLE);
  }
  // Une seule adresse privée parmi les réponses suffit à refuser : pas de pari sur celle qui servira.
  if (adresses.length === 0 || !adresses.every(estAdressePublique)) throw new ErreurMetier(ADRESSE_REFUSEE);
  return adresses[0];
}

// ───────────────────────── Réception ─────────────────────────

export function telechargerParDefaut(url: URL, adresse: string): Promise<ReponseTelechargement> {
  return new Promise((resolve, reject) => {
    const famille = isIP(adresse);
    const requete = https.request(
      url,
      {
        method: "GET",
        timeout: 30_000,
        headers: { Accept: "*/*", "User-Agent": "MYC-Planner/1.0" },
        // La connexion part vers l'adresse déjà vérifiée : le nom n'est pas résolu une seconde fois.
        lookup: (_hote, options, rappel) => {
          if (typeof options === "object" && options.all) {
            (rappel as (e: Error | null, a: { address: string; family: number }[]) => void)(null, [
              { address: adresse, family: famille },
            ]);
          } else {
            (rappel as (e: Error | null, a: string, f: number) => void)(null, adresse, famille);
          }
        },
      },
      (reponse) => {
        const enTetes: Record<string, string | undefined> = {};
        for (const [nom, valeur] of Object.entries(reponse.headers)) {
          enTetes[nom.toLowerCase()] = Array.isArray(valeur) ? valeur[0] : valeur;
        }
        resolve({ statut: reponse.statusCode ?? 0, enTetes, corps: reponse });
      },
    );
    requete.on("timeout", () => requete.destroy(new Error("délai dépassé")));
    requete.on("error", reject);
    requete.end();
  });
}

/** Suit les redirections (chacune revérifiée) jusqu'à la réponse qui porte le fichier. */
export async function ouvrir(depart: URL, dependances: DependancesImport): Promise<ReponseTelechargement> {
  const resoudre = dependances.resoudre ?? resoudreParDefaut;
  const telecharger = dependances.telecharger ?? telechargerParDefaut;
  let url = depart;
  for (let saut = 0; saut <= REDIRECTIONS_MAX; saut++) {
    const adresse = await adresseVerifiee(url, resoudre);
    let reponse: ReponseTelechargement;
    try {
      reponse = await telecharger(url, adresse);
    } catch {
      throw new ErreurMetier(FICHIER_INJOIGNABLE);
    }
    if (reponse.statut >= 300 && reponse.statut < 400 && reponse.enTetes.location) {
      reponse.corps.destroy();
      let suite: URL;
      try {
        suite = new URL(reponse.enTetes.location, url);
      } catch {
        throw new ErreurMetier(FICHIER_INJOIGNABLE);
      }
      url = lireAdresse(suite.toString());
      continue;
    }
    if (reponse.statut !== 200) {
      reponse.corps.destroy();
      throw new ErreurMetier(
        reponse.statut === 401 || reponse.statut === 403
          ? "Ce lien demande une connexion ou a expiré : le fichier n'est pas lisible depuis le Planner. Redemande un lien direct vers le fichier."
          : reponse.statut === 404
            ? "Aucun fichier à cette adresse : le lien a peut-être expiré. Redemande un lien direct vers le fichier."
            : FICHIER_INJOIGNABLE,
      );
    }
    return reponse;
  }
  throw new ErreurMetier("Ce lien renvoie d'adresse en adresse sans jamais donner le fichier.");
}

function messageTropLourd(type: FormatAccepte["type"] | null, limite: number): string {
  const quoi = type === "IMAGE" ? "Cette image" : type === "VIDEO" ? "Cette vidéo" : type === "DOCUMENT" ? "Ce document" : "Ce fichier";
  return `${quoi} dépasse ${formatTaille(limite)}, le maximum pour un import par lien. Ajoute le fichier à la main dans la médiathèque du Planner.`;
}

/**
 * Écrit le corps dans `chemin`. Le format est reconnu dès les premiers
 * octets : un fichier refusé ou trop lourd est abandonné sans être reçu en entier.
 */
async function recevoir(
  reponse: ReponseTelechargement,
  chemin: string,
): Promise<{ format: FormatAccepte; taille: number }> {
  const annonce = Number(reponse.enTetes["content-length"]);
  if (Number.isFinite(annonce) && annonce > TAILLE_MAX_IMPORT) {
    reponse.corps.destroy();
    throw new ErreurMetier(messageTropLourd(null, TAILLE_MAX_IMPORT));
  }

  const sortie = createWriteStream(/* turbopackIgnore: true */ chemin, { flags: "wx" });
  const minuterie = setTimeout(() => reponse.corps.destroy(new Error("délai dépassé")), DELAI_MS);
  let debut = Buffer.alloc(0);
  let format: FormatAccepte | null = null;
  let limite = TAILLE_MAX_IMPORT;
  let taille = 0;
  try {
    for await (const morceau of reponse.corps as AsyncIterable<Buffer>) {
      taille += morceau.length;
      if (!format) {
        debut = Buffer.concat([debut, morceau]);
        if (debut.length >= OCTETS_SIGNATURE) {
          format = detecterFormat(debut.subarray(0, OCTETS_SIGNATURE));
          if (!format) throw new ErreurMetier(`Ce lien ne donne pas un fichier accepté. Formats possibles : ${phraseFormats()}.`);
          limite = Math.min(TAILLES_MAX[format.type], TAILLE_MAX_IMPORT);
        }
      }
      if (taille > limite) throw new ErreurMetier(messageTropLourd(format?.type ?? null, limite));
      if (!sortie.write(morceau)) await new Promise<void>((suite) => sortie.once("drain", suite));
    }
    format ??= detecterFormat(debut);
    if (taille === 0) throw new ErreurMetier("Ce lien donne un fichier vide.");
    if (!format) throw new ErreurMetier(`Ce lien ne donne pas un fichier accepté. Formats possibles : ${phraseFormats()}.`);
    await new Promise<void>((fini, echec) => {
      sortie.once("error", echec);
      sortie.end(fini);
    });
    return { format, taille };
  } catch (erreur) {
    reponse.corps.destroy();
    // Refermé pour de bon avant de rendre la main : sinon l'effacement passe avant la création du fichier.
    if (!sortie.closed) await new Promise<void>((fini) => sortie.once("close", fini).destroy());
    if (erreur instanceof ErreurMetier) throw erreur;
    throw new ErreurMetier("La réception du fichier a été interrompue. Réessaie dans un instant.");
  } finally {
    clearTimeout(minuterie);
  }
}

// ───────────────────────── Nom ─────────────────────────

/** Nom affiché : celui demandé, sinon celui du fichier dans l'adresse, avec l'extension du vrai format. */
function nomDuMedia(demande: string | null | undefined, url: URL, format: FormatAccepte): string {
  let brut = (demande ?? "").trim();
  if (!brut) {
    const dernier = url.pathname.split("/").filter(Boolean).pop() ?? "";
    try {
      brut = decodeURIComponent(dernier);
    } catch {
      brut = dernier;
    }
  }
  const sansExtension = brut.replace(/\.[A-Za-z0-9]{2,5}$/, "").trim();
  return nettoyerNom(`${sansExtension || "Fichier importé"}.${format.extension}`);
}

/** Écrit `cible` : la partie choisie de l'image, redressée autour de son centre. */
async function recadrer(source: string, cible: string, c: Cadre): Promise<void> {
  const angle = c.redresser ?? 0;
  if (![c.gauche, c.haut, c.droite, c.bas].every((v) => v >= 0 && v <= 1) || c.droite - c.gauche < 0.1 || c.bas - c.haut < 0.1 || Math.abs(angle) > 20) {
    throw new ErreurMetier("Cadre refusé : gauche, haut, droite et bas entre 0 et 1, un dixième de l'image au moins, 20 degrés au plus.");
  }
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(source).rotate().flatten({ background: "#ffffff" }).toBuffer({ resolveWithObject: true });
  const droite = await sharp(data).rotate(angle, { background: "#ffffff" }).toBuffer({ resolveWithObject: true });
  // L'image tournée est plus grande : le cadre se compte dans l'image de départ, restée au centre.
  const [dx, dy] = [(droite.info.width - info.width) / 2, (droite.info.height - info.height) / 2];
  await sharp(droite.data)
    .extract({
      left: Math.round(dx + c.gauche * info.width),
      top: Math.round(dy + c.haut * info.height),
      width: Math.round((c.droite - c.gauche) * info.width),
      height: Math.round((c.bas - c.haut) * info.height),
    })
    .jpeg({ quality: 92, mozjpeg: true })
    .toFile(cible);
}

// ───────────────────────── Import ─────────────────────────

/**
 * Va chercher le fichier, le range dans le stockage du client et crée sa ligne
 * dans la médiathèque. Refuse un acteur hors équipe, un client hors de portée
 * ou archivé, une adresse non publique, un format non accepté, un fichier trop
 * lourd. Rien n'est gardé en cas d'échec.
 */
export async function importerMediaDepuisUrl(
  acteur: Acteur,
  saisie: SaisieImportUrl,
  dependances: DependancesImport = {},
): Promise<Media> {
  const marque = await exigerMarquePourAjout(acteur, saisie.marqueId);
  const url = lireAdresse(saisie.url);

  const dossier = dependances.dossier ?? path.join(/* turbopackIgnore: true */ os.tmpdir(), "myc-planner-imports");
  await mkdir(/* turbopackIgnore: true */ dossier, { recursive: true });
  const base = path.join(/* turbopackIgnore: true */ dossier, randomBytes(16).toString("hex"));
  const recu = `${base}.part`;
  const converti = `${base}.jpg`;
  const effacer = () =>
    Promise.all([recu, converti, `${base}.cadre.jpg`].map((c) => unlink(/* turbopackIgnore: true */ c).catch(() => undefined)));

  try {
    const reponse = await ouvrir(url, dependances);
    let { format, taille } = await recevoir(reponse, recu);
    let fichier = recu;

    if (saisie.convertirEnJpeg && format.type === "IMAGE" && format.cle !== "jpeg") {
      try {
        await convertirEnJpeg(recu, converti);
      } catch (erreur) {
        console.error("[medias] conversion en JPEG impossible :", erreur);
        throw new ErreurMetier("Cette image n'a pas pu être convertie en JPEG. Fournis-la directement en JPEG.");
      }
      format = FORMATS.jpeg;
      fichier = converti;
      taille = (await stat(/* turbopackIgnore: true */ converti)).size;
    }

    if (saisie.cadre) {
      if (format.type !== "IMAGE") throw new ErreurMetier("Seule une image se recadre.");
      const entier = fichier;
      const partie = `${base}.cadre.jpg`;
      try {
        await recadrer(entier, partie, saisie.cadre);
      } catch (erreur) {
        if (erreur instanceof ErreurMetier) throw erreur;
        throw new ErreurMetier("Cette image n'a pas pu être recadrée.");
      }
      format = FORMATS.jpeg;
      fichier = partie;
      taille = (await stat(/* turbopackIgnore: true */ partie)).size;
    }

    const mesures = await mesurerFichier(fichier, format);
    const depot = dependances.stockage ?? stockageActif();
    const stocke = await depot.enregistrer({
      marqueId: marque.id,
      extension: format.extension,
      mime: format.mime,
      source: { fichier },
    });
    try {
      return await enregistrerMedia(acteur, {
        marqueId: marque.id,
        cle: stocke.cle,
        url: stocke.url,
        nom: nomDuMedia(saisie.nom, url, format),
        format,
        tailleOctets: taille,
        mesures,
      });
    } catch (erreur) {
      await depot.supprimer(stocke.cle).catch(() => undefined);
      throw erreur;
    }
  } finally {
    await effacer();
  }
}
