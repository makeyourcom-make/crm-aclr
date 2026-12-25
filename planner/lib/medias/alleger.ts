/**
 * Copie allégée d'une image trop lourde pour un réseau (Meta : 4 Mo sur Facebook, 8 Mo sur Instagram).
 *
 * Même image, même cadrage : seuls le nombre de points (2048 au plus, ce que Facebook et Instagram
 * montrent) et la compression changent. L'original de la médiathèque n'est jamais touché : la copie
 * est un fichier à part, déposé pour l'envoi. Un GIF n'est pas repris (il perdrait son animation).
 *
 * Rend l'adresse de la copie, ou null si l'image n'a pas pu être allégée : l'appelant garde son refus.
 * Fichier serveur uniquement.
 */
import { stockage, type Stockage } from "@planner/lib/stockage";

const COTE_MAX = 2048;
const QUALITES = [92, 85, 75];
/** Au-delà, on ne charge pas l'image en mémoire. */
const POIDS_SOURCE_MAX = 60 * 1024 * 1024;

export async function allegerImage(
  image: { url: string; mime: string },
  marqueId: string,
  poidsMax: number,
  lire: (url: string, options?: RequestInit) => Promise<Response> = fetch,
  depot: Pick<Stockage, "enregistrer"> = stockage(),
): Promise<string | null> {
  if (image.mime.toLowerCase() === "image/gif") return null;
  try {
    const reponse = await lire(image.url, { signal: AbortSignal.timeout(30_000) });
    if (!reponse.ok) return null;
    const source = Buffer.from(await reponse.arrayBuffer());
    if (source.length === 0 || source.length > POIDS_SOURCE_MAX) return null;
    const { default: sharp } = await import("sharp");
    for (const quality of QUALITES) {
      const donnees = await sharp(source)
        .rotate()
        .resize({ width: COTE_MAX, height: COTE_MAX, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
      if (donnees.length > poidsMax) continue;
      const { url } = await depot.enregistrer({ marqueId, extension: "jpg", mime: "image/jpeg", source: { donnees } });
      return url;
    }
    return null;
  } catch (erreur) {
    console.error("[medias] image non allégée", erreur);
    return null;
  }
}
