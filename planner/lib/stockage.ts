/**
 * Stockage des fichiers de la médiathèque.
 *
 *   STORAGE_MODE=local (défaut) : fichiers sous public/uploads/<marqueId>/<nom
 *     tiré au hasard>.<extension>, servis tels quels par Next. Pour le
 *     développement.
 *   STORAGE_MODE=blob : Vercel Blob. Le navigateur y envoie le fichier
 *     directement (lib/medias/blob.ts) ; ce fichier-ci ne sert alors qu'à
 *     supprimer, et à déposer un petit fichier depuis le serveur.
 *
 * Un stockage compatible S3 s'ajoutera en écrivant une troisième
 * implémentation de `Stockage` : rien d'autre ne dépend du mode.
 *
 * Règles tenues ici, quel que soit l'appelant :
 *   - le nom d'origine du fichier ne sert jamais à construire un chemin ;
 *   - une clé ne peut pas sortir du dossier de stockage ;
 *   - les fichiers de démonstration (clé « demo/… ») ne sont jamais supprimés.
 *
 * Fichier serveur uniquement.
 */
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { copyFile, mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { ModeStockage } from "@planner/lib/medias/vues";

export type { ModeStockage } from "@planner/lib/medias/vues";

/** Contenu à stocker : un fichier déjà sur le disque (il est déplacé) ou des octets. */
export type SourceFichier = { fichier: string } | { donnees: Uint8Array };

export interface EntreeStockage {
  /** Client propriétaire : premier segment de la clé. */
  marqueId: string;
  /** Extension du fichier stocké, déduite du format reconnu (jamais du nom d'origine). */
  extension: string;
  mime: string;
  source: SourceFichier;
}

export interface FichierStocke {
  /** Clé à garder en base (`Media.cle`) pour pouvoir supprimer le fichier. */
  cle: string;
  /** Adresse publique du fichier (`Media.url`). */
  url: string;
}

export interface Stockage {
  readonly mode: ModeStockage;
  /** Dépose un fichier sous un nom tiré au hasard et renvoie sa clé et son adresse. */
  enregistrer(entree: EntreeStockage): Promise<FichierStocke>;
  /** Supprime un fichier. Sans effet s'il n'existe plus ou s'il est protégé. */
  supprimer(cle: string): Promise<void>;
  /** Adresse publique d'une clé. */
  urlPublique(cle: string): string;
  /** Clé d'une adresse publique de ce stockage, ou `null` si elle n'en vient pas. */
  cleDepuisUrl(url: string): string | null;
}

/** Erreur de stockage : toujours une panne ou un appel fautif, jamais un message pour l'écran. */
export class ErreurStockage extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurStockage";
  }
}

const PREFIXE_DEMO = "demo/";
const FORME_MARQUE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const FORME_EXTENSION = /^[a-z0-9]{2,5}$/;
const FORME_CLE_LOCALE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\/[A-Za-z0-9][A-Za-z0-9_-]{7,80}\.[a-z0-9]{2,5}$/;
const HOTE_VERCEL_BLOB = /\.blob\.vercel-storage\.com$/i;
/** Au-delà, un fichier part vers Vercel Blob en plusieurs parts. */
const SEUIL_MULTIPART = 16 * 1024 * 1024;

/** Les fichiers de démonstration du seed (public/demo) ne sont jamais supprimés. */
export function estCleProtegee(cle: string): boolean {
  return cle.startsWith(PREFIXE_DEMO);
}

export function lireModeStockage(valeur: string | undefined | null): ModeStockage {
  return (valeur ?? "").trim().toLowerCase() === "blob" ? "blob" : "local";
}

export function modeStockage(): ModeStockage {
  return lireModeStockage(process.env.PLANNER_STORAGE_MODE);
}

function verifierEntree(entree: EntreeStockage): void {
  if (!FORME_MARQUE.test(entree.marqueId)) {
    throw new ErreurStockage("Identifiant de client refusé par le stockage.");
  }
  if (!FORME_EXTENSION.test(entree.extension)) {
    throw new ErreurStockage("Extension refusée par le stockage.");
  }
}

/** Nom de fichier impossible à deviner : 144 bits de hasard. */
function nomAleatoire(extension: string): string {
  return `${randomBytes(18).toString("hex")}.${extension}`;
}

// ───────────────────────── Disque local ─────────────────────────

export interface OptionsStockageLocal {
  /** Dossier des fichiers ; par défaut `public/uploads` du projet. */
  racine?: string;
  /** Début des adresses publiques ; par défaut `/uploads`. */
  prefixeUrl?: string;
}

export function racineLocaleParDefaut(): string {
  return path.join(/* turbopackIgnore: true */ process.cwd(), "public", "uploads");
}

async function deplacer(source: string, destination: string): Promise<void> {
  try {
    await rename(/* turbopackIgnore: true */ source, /* turbopackIgnore: true */ destination);
  } catch (erreur) {
    // Dossier temporaire sur un autre disque : copie, puis effacement.
    if ((erreur as NodeJS.ErrnoException).code !== "EXDEV") throw erreur;
    await copyFile(/* turbopackIgnore: true */ source, /* turbopackIgnore: true */ destination);
    await unlink(/* turbopackIgnore: true */ source).catch(() => undefined);
  }
}

export function creerStockageLocal(options: OptionsStockageLocal = {}): Stockage {
  const racine = path.resolve(/* turbopackIgnore: true */ (options.racine ?? racineLocaleParDefaut()));
  const prefixeUrl = (options.prefixeUrl ?? "/uploads").replace(/\/+$/, "");

  /** Chemin sur le disque d'une clé, ou erreur si la clé sort du dossier. */
  function chemin(cle: string): string {
    if (!FORME_CLE_LOCALE.test(cle) || cle.includes("..")) {
      throw new ErreurStockage("Clé de fichier refusée par le stockage.");
    }
    const absolu = path.resolve(/* turbopackIgnore: true */ racine, ...cle.split("/"));
    if (!absolu.startsWith(racine + path.sep)) {
      throw new ErreurStockage("Clé de fichier refusée par le stockage.");
    }
    return absolu;
  }

  return {
    mode: "local",

    async enregistrer(entree) {
      verifierEntree(entree);
      const cle = `${entree.marqueId}/${nomAleatoire(entree.extension)}`;
      const destination = chemin(cle);
      await mkdir(/* turbopackIgnore: true */ path.dirname(destination), { recursive: true });
      if ("fichier" in entree.source) await deplacer(entree.source.fichier, destination);
      else await writeFile(/* turbopackIgnore: true */ destination, entree.source.donnees, { flag: "wx" });
      return { cle, url: `${prefixeUrl}/${cle}` };
    },

    async supprimer(cle) {
      if (estCleProtegee(cle)) return;
      const cible = chemin(cle);
      try {
        await unlink(/* turbopackIgnore: true */ cible);
      } catch (erreur) {
        if ((erreur as NodeJS.ErrnoException).code !== "ENOENT") throw erreur;
      }
    },

    urlPublique(cle) {
      chemin(cle);
      return `${prefixeUrl}/${cle}`;
    },

    cleDepuisUrl(url) {
      if (!url.startsWith(`${prefixeUrl}/`)) return null;
      const cle = url.slice(prefixeUrl.length + 1);
      return FORME_CLE_LOCALE.test(cle) && !cle.includes("..") ? cle : null;
    },
  };
}

// ───────────────────────── Vercel Blob ─────────────────────────

/** Ce que le stockage Blob demande au SDK : remplaçable par un faux dans les tests. */
export interface ClientBlob {
  put(
    chemin: string,
    corps: Uint8Array | NodeJS.ReadableStream,
    options: { contentType: string; multipart?: boolean },
  ): Promise<{ url: string }>;
  del(url: string): Promise<void>;
  head(url: string): Promise<{ url: string; pathname: string; size: number; contentType: string }>;
  /** Premiers octets d'un fichier public, pour reconnaître son vrai format. */
  lireDebut(url: string, octets: number): Promise<Uint8Array>;
}

/** Client réel : SDK @vercel/blob, chargé seulement quand le mode blob sert. */
export function clientBlobVercel(): ClientBlob {
  return {
    async put(chemin, corps, options) {
      const { put } = await import("@vercel/blob");
      const resultat = await put(chemin, corps as Parameters<typeof put>[1], {
        access: "public",
        token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN,
        contentType: options.contentType,
        addRandomSuffix: false,
        allowOverwrite: false,
        multipart: options.multipart,
      });
      return { url: resultat.url };
    },
    async del(url) {
      const { del } = await import("@vercel/blob");
      await del(url, { token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN });
    },
    async head(url) {
      const { head } = await import("@vercel/blob");
      const infos = await head(url, { token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN });
      return { url: infos.url, pathname: infos.pathname, size: infos.size, contentType: infos.contentType };
    },
    async lireDebut(url, octets) {
      const reponse = await fetch(url, { headers: { Range: `bytes=0-${octets - 1}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
      if (!reponse.ok || !reponse.body) throw new ErreurStockage("Lecture du fichier impossible.");
      // Un hôte qui ignore « Range » renverrait tout le fichier : on s'arrête dès qu'on a assez lu.
      const lecteur = reponse.body.getReader();
      const debut = new Uint8Array(octets);
      let lus = 0;
      try {
        while (lus < octets) {
          const { done, value } = await lecteur.read();
          if (done) break;
          const utile = value.subarray(0, octets - lus);
          debut.set(utile, lus);
          lus += utile.length;
        }
      } finally {
        // Jamais attendu : Next garde une copie de la réponse, et cette fermeture ne se terminerait pas.
        void lecteur.cancel().catch(() => undefined);
      }
      return debut.subarray(0, lus);
    },
  };
}

/** Vrai pour une adresse publique de Vercel Blob (https, hôte de Vercel Blob). */
export function estUrlBlob(url: string): boolean {
  try {
    const adresse = new URL(url);
    return adresse.protocol === "https:" && HOTE_VERCEL_BLOB.test(adresse.hostname);
  } catch {
    return false;
  }
}

/**
 * Stockage Vercel Blob. La clé d'un fichier est son adresse publique : c'est
 * ce que le SDK demande pour le supprimer.
 */
export function creerStockageBlob(client: ClientBlob = clientBlobVercel()): Stockage {
  return {
    mode: "blob",

    async enregistrer(entree) {
      verifierEntree(entree);
      const chemin = `${entree.marqueId}/${nomAleatoire(entree.extension)}`;
      const corps = "fichier" in entree.source ? createReadStream(/* turbopackIgnore: true */ entree.source.fichier) : entree.source.donnees;
      // Fichier lourd venu du disque (import par lien) : envoi en plusieurs parts, repris part par part en cas d'accroc.
      const multipart =
        "fichier" in entree.source &&
        (await stat(/* turbopackIgnore: true */ entree.source.fichier)).size > SEUIL_MULTIPART;
      const { url } = await client.put(chemin, corps, { contentType: entree.mime, multipart });
      if ("fichier" in entree.source) await unlink(/* turbopackIgnore: true */ entree.source.fichier).catch(() => undefined);
      return { cle: url, url };
    },

    async supprimer(cle) {
      if (estCleProtegee(cle) || !estUrlBlob(cle)) return;
      await client.del(cle);
    },

    urlPublique(cle) {
      if (!estUrlBlob(cle)) throw new ErreurStockage("Clé de fichier refusée par le stockage.");
      return cle;
    },

    cleDepuisUrl(url) {
      return estUrlBlob(url) ? url : null;
    },
  };
}

// ───────────────────────── Stockage actif ─────────────────────────

const instances: Partial<Record<ModeStockage, Stockage>> = {};

/** Stockage choisi par `STORAGE_MODE`. */
export function stockage(): Stockage {
  const mode = modeStockage();
  instances[mode] ??= mode === "blob" ? creerStockageBlob() : creerStockageLocal();
  return instances[mode];
}
