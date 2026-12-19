/**
 * Mesures d'un fichier relevées dans le navigateur avant l'envoi : largeur et
 * hauteur d'une image ou d'une vidéo, durée d'une vidéo, et une image d'aperçu
 * de la vidéo (un JPEG tiré d'une de ses premières images).
 *
 * Rien ici ne bloque un envoi : ce qui ne peut pas être mesuré (codec que le
 * navigateur ne lit pas, fichier abîmé) reste simplement vide. Le serveur
 * recontrôle la plausibilité des valeurs. Navigateur uniquement.
 */
import { formatAnnonce } from "@planner/lib/medias/regles";

export interface MesuresFichier {
  largeur: number | null;
  hauteur: number | null;
  dureeSecondes: number | null;
  /** Image d'aperçu d'une vidéo (JPEG), si le navigateur a pu la capturer. */
  vignette: Blob | null;
}

const RIEN: MesuresFichier = { largeur: null, hauteur: null, dureeSecondes: null, vignette: null };
const DELAI_IMAGE_MS = 15_000;
const DELAI_VIDEO_MS = 12_000;
const LARGEUR_VIGNETTE = 640;

/** Attend un événement, ou abandonne après un délai. */
function attendre(cible: EventTarget, reussite: string, delai: number): Promise<boolean> {
  return new Promise((resolve) => {
    const finir = (ok: boolean) => {
      clearTimeout(minuterie);
      cible.removeEventListener(reussite, surReussite);
      cible.removeEventListener("error", surEchec);
      resolve(ok);
    };
    const surReussite = () => finir(true);
    const surEchec = () => finir(false);
    const minuterie = setTimeout(() => finir(false), delai);
    cible.addEventListener(reussite, surReussite, { once: true });
    cible.addEventListener("error", surEchec, { once: true });
  });
}

async function mesurerImage(fichier: Blob): Promise<MesuresFichier> {
  const adresse = URL.createObjectURL(fichier);
  try {
    const image = new Image();
    const chargee = attendre(image, "load", DELAI_IMAGE_MS);
    image.src = adresse;
    if (!(await chargee) || !image.naturalWidth || !image.naturalHeight) return RIEN;
    return { ...RIEN, largeur: image.naturalWidth, hauteur: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(adresse);
  }
}

function capturer(video: HTMLVideoElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      const echelle = Math.min(1, LARGEUR_VIGNETTE / video.videoWidth);
      const toile = document.createElement("canvas");
      toile.width = Math.max(1, Math.round(video.videoWidth * echelle));
      toile.height = Math.max(1, Math.round(video.videoHeight * echelle));
      const contexte = toile.getContext("2d");
      if (!contexte) return resolve(null);
      contexte.drawImage(video, 0, 0, toile.width, toile.height);
      toile.toBlob((image) => resolve(image), "image/jpeg", 0.82);
    } catch {
      resolve(null);
    }
  });
}

async function mesurerVideo(fichier: Blob): Promise<MesuresFichier> {
  const adresse = URL.createObjectURL(fichier);
  const video = document.createElement("video");
  try {
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    const pret = attendre(video, "loadedmetadata", DELAI_VIDEO_MS);
    video.src = adresse;
    if (!(await pret) || !video.videoWidth || !video.videoHeight) return RIEN;

    const mesures: MesuresFichier = {
      largeur: video.videoWidth,
      hauteur: video.videoHeight,
      dureeSecondes: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
      vignette: null,
    };

    // Image d'aperçu : un peu après le début, pour éviter un premier plan noir.
    const instant = mesures.dureeSecondes ? Math.min(1, mesures.dureeSecondes / 2) : 0;
    const place = attendre(video, "seeked", DELAI_VIDEO_MS);
    video.currentTime = instant;
    if (await place) mesures.vignette = await capturer(video);
    return mesures;
  } catch {
    return RIEN;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(adresse);
  }
}

/** Mesures d'un fichier choisi par la personne. Ne lève jamais d'erreur. */
export async function mesurerFichier(fichier: File): Promise<MesuresFichier> {
  const format = formatAnnonce({ nom: fichier.name, mime: fichier.type });
  try {
    if (format?.type === "IMAGE") return await mesurerImage(fichier);
    if (format?.type === "VIDEO") return await mesurerVideo(fichier);
  } catch {
    // Mesure impossible : l'envoi continue sans elle.
  }
  return RIEN;
}
