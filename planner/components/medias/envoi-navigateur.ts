/**
 * Envoi d'un fichier depuis le navigateur vers la médiathèque, avec une vraie
 * progression et la possibilité d'annuler.
 *
 *   mode « local » : le fichier part par morceaux de 8 Mo vers
 *     /api/medias/televersement (XMLHttpRequest, pour suivre les octets
 *     réellement envoyés). Un morceau interrompu est renvoyé ; si le serveur
 *     en sait plus ou moins que nous, il dit où reprendre.
 *   mode « blob »  : le fichier part directement vers Vercel Blob, puis
 *     l'action `confirmerEnvoiBlobAction` l'enregistre.
 *
 * Navigateur uniquement.
 */
import { confirmerEnvoiBlobAction } from "@/app/(app)/planner/medias/actions";
import { formatAnnonce, messageFormatRefuse, nettoyerNom, TAILLE_MORCEAU } from "@planner/lib/medias/regles";
import type { ModeStockage } from "@planner/lib/medias/vues";
import type { MediaVue } from "@planner/lib/publications/vues";

import { mesurerFichier, type MesuresFichier } from "./mesures";

const ROUTE_ENVOI = "/api/planner/medias/televersement";
const ROUTE_BLOB = "/api/planner/medias/blob";
const ESSAIS_MAX = 3;
const REPRISES_MAX = 6;
const SEUIL_MULTIPART = 16 * 1024 * 1024;

const CONNEXION_PERDUE = "La connexion a été coupée pendant l'envoi. Vérifie-la, puis renvoie le fichier.";
const SESSION_EXPIREE = "Ta session a expiré. Reconnecte-toi dans un autre onglet, puis renvoie le fichier.";
const ENVOI_DIRECT_ECHOUE =
  "L'envoi vers le stockage a échoué. Vérifie ta connexion, recharge la page, puis renvoie le fichier.";
const REPONSE_ILLISIBLE = "Le serveur n'a pas répondu comme prévu. Réessaie dans un instant.";

/** L'envoi a été annulé par la personne. */
export class EnvoiAnnule extends Error {
  constructor() {
    super("Envoi annulé.");
    this.name = "EnvoiAnnule";
  }
}

/** L'envoi a été refusé ou a échoué : le message est en français, affichable tel quel. */
export class EnvoiRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvoiRefuse";
  }
}

export interface OptionsEnvoiFichier {
  marqueId: string;
  mode: ModeStockage;
  signal: AbortSignal;
  /** Part du fichier déjà envoyée, de 0 à 1. */
  surProgression(part: number): void;
}

type ReponseEnvoi =
  | { ok: true; termine: false; recu: number }
  | { ok: true; termine: true; media: MediaVue }
  | { ok: false; erreur: string; recu?: number };

function identifiantAleatoire(): string {
  const octets = new Uint8Array(16);
  crypto.getRandomValues(octets);
  return Array.from(octets, (o) => o.toString(16).padStart(2, "0")).join("");
}

function patienter(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function lireReponse(xhr: XMLHttpRequest): ReponseEnvoi {
  // Session expirée : le proxy renvoie vers la page de connexion.
  if (xhr.status === 401 || xhr.responseURL.includes("/connexion")) return { ok: false, erreur: SESSION_EXPIREE };
  try {
    const corps: unknown = JSON.parse(xhr.responseText);
    if (corps && typeof corps === "object" && "ok" in corps) return corps as ReponseEnvoi;
  } catch {
    // Réponse qui n'est pas du JSON : traitée ci-dessous.
  }
  return { ok: false, erreur: REPONSE_ILLISIBLE };
}

/** Une requête d'envoi. Rejette `EnvoiAnnule` si l'envoi est annulé, `Error` si le réseau lâche. */
function poster(
  corps: Blob,
  enTetes: Record<string, string>,
  signal: AbortSignal,
  surEnvoi?: (octets: number) => void,
): Promise<ReponseEnvoi> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new EnvoiAnnule());
    const xhr = new XMLHttpRequest();
    const annuler = () => xhr.abort();
    const finir = () => signal.removeEventListener("abort", annuler);

    xhr.open("POST", ROUTE_ENVOI);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    for (const [nom, valeur] of Object.entries(enTetes)) xhr.setRequestHeader(nom, valeur);
    if (surEnvoi) xhr.upload.onprogress = (evenement) => surEnvoi(evenement.loaded);
    xhr.onload = () => {
      finir();
      resolve(lireReponse(xhr));
    };
    xhr.onerror = () => {
      finir();
      reject(new Error("reseau"));
    };
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => {
      finir();
      reject(new EnvoiAnnule());
    };
    signal.addEventListener("abort", annuler, { once: true });
    xhr.send(corps);
  });
}

function mesureEnTete(valeur: number | null): string {
  return valeur === null ? "" : String(valeur);
}

async function envoyerParMorceaux(
  fichier: File,
  mesures: MesuresFichier,
  options: OptionsEnvoiFichier,
): Promise<MediaVue> {
  const total = fichier.size;
  const communs: Record<string, string> = {
    "X-Envoi-Id": identifiantAleatoire(),
    "X-Envoi-Marque": options.marqueId,
    "X-Envoi-Total": String(total),
  };
  const abandonner = () => {
    // Le serveur efface ce qu'il a reçu ; sans réponse attendue.
    void fetch(ROUTE_ENVOI, { method: "DELETE", headers: communs, keepalive: true }).catch(() => undefined);
  };

  try {
    // L'image d'aperçu d'une vidéo part d'abord : le dernier morceau termine l'envoi.
    if (mesures.vignette) {
      await poster(mesures.vignette, { ...communs, "X-Envoi-Partie": "vignette" }, options.signal).catch((erreur) => {
        if (erreur instanceof EnvoiAnnule) throw erreur;
      });
    }

    let debut = 0;
    let essais = 0;
    let reprises = 0;
    while (debut < total) {
      const depart = debut;
      const fin = Math.min(total, depart + TAILLE_MORCEAU);
      let reponse: ReponseEnvoi;
      try {
        reponse = await poster(
          fichier.slice(depart, fin),
          {
            ...communs,
            "X-Envoi-Debut": String(depart),
            "X-Envoi-Nom": encodeURIComponent(nettoyerNom(fichier.name)),
            "X-Envoi-Largeur": mesureEnTete(mesures.largeur),
            "X-Envoi-Hauteur": mesureEnTete(mesures.hauteur),
            "X-Envoi-Duree": mesureEnTete(mesures.dureeSecondes),
          },
          options.signal,
          (octets) => options.surProgression(Math.min(0.99, (depart + Math.min(octets, fin - depart)) / total)),
        );
      } catch (erreur) {
        if (erreur instanceof EnvoiAnnule) throw erreur;
        // Coupure de réseau : on renvoie ce morceau, quelques fois au plus.
        if (++essais > ESSAIS_MAX) throw new EnvoiRefuse(CONNEXION_PERDUE);
        await patienter(700 * essais);
        continue;
      }

      if (reponse.ok && reponse.termine) {
        options.surProgression(1);
        return reponse.media;
      }
      if (reponse.ok) {
        debut = reponse.recu;
        essais = 0;
        options.surProgression(Math.min(0.99, debut / total));
        continue;
      }
      // Le serveur indique où il en est : on reprend là, quelques fois au plus.
      if (typeof reponse.recu === "number" && reponse.recu >= 0 && reponse.recu < total && ++reprises <= REPRISES_MAX) {
        debut = reponse.recu;
        continue;
      }
      throw new EnvoiRefuse(reponse.erreur);
    }
    throw new EnvoiRefuse(REPONSE_ILLISIBLE);
  } catch (erreur) {
    abandonner();
    throw erreur;
  }
}

async function envoyerVersBlob(
  fichier: File,
  mesures: MesuresFichier,
  options: OptionsEnvoiFichier,
): Promise<MediaVue> {
  const nom = nettoyerNom(fichier.name);
  const format = formatAnnonce({ nom: fichier.name, mime: fichier.type });
  if (!format) throw new EnvoiRefuse(messageFormatRefuse(nom));

  const { upload } = await import("@vercel/blob/client");
  const charge = JSON.stringify({ marqueId: options.marqueId });
  try {
    const depose = await upload(`${options.marqueId}/${identifiantAleatoire()}.${format.extension}`, fichier, {
      access: "public",
      handleUploadUrl: ROUTE_BLOB,
      clientPayload: charge,
      contentType: format.mime,
      multipart: fichier.size > SEUIL_MULTIPART,
      abortSignal: options.signal,
      onUploadProgress: (evenement) =>
        options.surProgression(Math.min(0.97, evenement.total > 0 ? evenement.loaded / evenement.total : 0)),
    });

    let vignetteUrl: string | null = null;
    if (mesures.vignette) {
      vignetteUrl = await upload(`${options.marqueId}/${identifiantAleatoire()}.jpg`, mesures.vignette, {
        access: "public",
        handleUploadUrl: ROUTE_BLOB,
        clientPayload: charge,
        contentType: "image/jpeg",
        abortSignal: options.signal,
      })
        .then((image) => image.url)
        .catch(() => null);
    }
    if (options.signal.aborted) throw new EnvoiAnnule();

    const reponse = await confirmerEnvoiBlobAction({
      marqueId: options.marqueId,
      url: depose.url,
      nom,
      largeur: mesures.largeur,
      hauteur: mesures.hauteur,
      dureeSecondes: mesures.dureeSecondes,
      vignetteUrl,
    });
    if (!reponse.ok) throw new EnvoiRefuse(reponse.erreur);
    options.surProgression(1);
    return reponse.media;
  } catch (erreur) {
    if (erreur instanceof EnvoiAnnule || erreur instanceof EnvoiRefuse) throw erreur;
    if (options.signal.aborted) throw new EnvoiAnnule();
    throw new EnvoiRefuse(ENVOI_DIRECT_ECHOUE);
  }
}

/**
 * Envoie un fichier et renvoie le média créé.
 * Rejette `EnvoiAnnule` (annulation) ou `EnvoiRefuse` (message affichable).
 */
export async function envoyerFichier(fichier: File, options: OptionsEnvoiFichier): Promise<MediaVue> {
  const mesures = await mesurerFichier(fichier);
  if (options.signal.aborted) throw new EnvoiAnnule();
  return options.mode === "blob"
    ? envoyerVersBlob(fichier, mesures, options)
    : envoyerParMorceaux(fichier, mesures, options);
}
