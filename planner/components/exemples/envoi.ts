/**
 * Envoi d'un exemple depuis le navigateur (contrat, section 80). Une vidéo part avec une planche
 * de douze images : c'est elle que l'agent regarde, il ne lit pas les vidéos. Si le navigateur ne
 * sait pas ouvrir la vidéo, elle part sans planche et une personne la regarde.
 */
import type { ResultatAction } from "@planner/lib/erreurs";
import type { EnvoiExemple } from "@planner/lib/exemples";

export type PreparerExemple = (fichier: { type: string; taille: number }) => Promise<ResultatAction<EnvoiExemple>>;

const IMAGES = 12;
const COLONNES = 4;
const BANDE = 24;
const DELAI_MS = 45_000;

function attendre(cible: EventTarget, evenement: string, delai: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const finir = (geste: () => void) => {
      clearTimeout(garde);
      cible.removeEventListener(evenement, reussi);
      cible.removeEventListener("error", rate);
      geste();
    };
    const reussi = () => finir(resolve);
    const rate = () => finir(() => reject(new Error(evenement)));
    const garde = setTimeout(rate, delai);
    cible.addEventListener(evenement, reussi, { once: true });
    cible.addEventListener("error", rate, { once: true });
  });
}

/** Douze instants de la vidéo côte à côte, avec leur temps ; null si le navigateur ne la lit pas. */
export async function plancheDeVideo(fichier: Blob): Promise<Blob | null> {
  const adresse = URL.createObjectURL(fichier);
  const video = document.createElement("video");
  const fin = Date.now() + DELAI_MS;
  try {
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    const pret = attendre(video, "loadeddata", 15_000);
    video.src = adresse;
    video.load();
    await pret;
    if (!video.videoWidth || !Number.isFinite(video.duration)) return null;
    const large = video.videoWidth > video.videoHeight;
    const [l, h] = large ? [320, 180] : [240, 426];
    const toile = document.createElement("canvas");
    toile.width = COLONNES * l;
    toile.height = Math.ceil(IMAGES / COLONNES) * (h + BANDE);
    const ctx = toile.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, toile.width, toile.height);
    ctx.font = "bold 16px sans-serif";
    let vues = 0;
    for (let i = 0; i < IMAGES && Date.now() < fin; i++) {
      const t = Math.min(video.duration - 0.05, Math.max(0.05, (video.duration * i) / (IMAGES - 1)));
      const place = attendre(video, "seeked", 6_000);
      video.currentTime = Math.max(0, t);
      await place;
      const [x, y] = [(i % COLONNES) * l, Math.floor(i / COLONNES) * (h + BANDE)];
      const e = Math.min(l / video.videoWidth, h / video.videoHeight);
      ctx.drawImage(video, x + (l - video.videoWidth * e) / 2, y + BANDE + (h - video.videoHeight * e) / 2, video.videoWidth * e, video.videoHeight * e);
      ctx.fillStyle = "#fff";
      ctx.fillText(`${t.toFixed(1)} s`, x + 6, y + 17);
      vues++;
    }
    return vues === 0 ? null : await new Promise((r) => toile.toBlob(r, "image/jpeg", 0.8));
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(adresse);
  }
}

/** Envoie le fichier et rend son adresse. Lève une erreur au message affichable. */
export async function envoyerExemple(fichier: File, type: string, preparer: PreparerExemple, avance: (part: number) => void): Promise<string> {
  const prepare = await preparer({ type, taille: fichier.size });
  if (!prepare.ok) throw new Error(prepare.erreur);
  const { put } = await import("@vercel/blob/client");
  if (prepare.planche) {
    const { chemin, jeton } = prepare.planche;
    const image = await plancheDeVideo(fichier);
    if (image) await put(chemin, image, { access: "public", token: jeton, contentType: "image/jpeg" }).catch(() => undefined);
  }
  try {
    const depose = await put(prepare.chemin, fichier, {
      access: "public",
      token: prepare.jeton,
      contentType: type,
      multipart: fichier.size > 16 * 1024 * 1024,
      onUploadProgress: (e) => avance(e.total > 0 ? e.loaded / e.total : 0),
    });
    return depose.url;
  } catch {
    throw new Error("connexion");
  }
}
