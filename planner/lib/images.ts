/**
 * Quelles images passent par le service d'images de Next (`/_next/image`) ?
 *
 * Ce service est ouvert sans session : il ne doit retravailler que nos propres
 * fichiers, sinon il servirait de relais vers n'importe quel site. La règle,
 * tenue en miroir de `images.remotePatterns` dans next.config.ts :
 *
 *   - fichier du site (`/uploads/…`, `/demo/…`)        → optimisé ;
 *   - Vercel Blob (`https://….public.blob.vercel-storage.com/…`) → optimisé ;
 *   - toute autre adresse (logo hébergé ailleurs, `blob:`, `data:`) → affichée
 *     telle quelle par le navigateur.
 *
 *   <Image src={url} unoptimized={sansOptimisation(url)} … />
 *
 * Fichier pur : utilisable côté serveur et dans le navigateur.
 */

const HOTE_VERCEL_BLOB = /\.public\.blob\.vercel-storage\.com$/i;

/** Vrai si l'image doit être affichée telle quelle, sans le service d'images de Next. */
export function sansOptimisation(source: string): boolean {
  const adresse = source.trim();
  // Fichier du site : chemin absolu (mais pas « //hote/… », qui désigne un autre site).
  if (adresse.startsWith("/") && !adresse.startsWith("//")) return false;
  try {
    const url = new URL(adresse);
    return !(url.protocol === "https:" && HOTE_VERCEL_BLOB.test(url.hostname));
  } catch {
    return true;
  }
}
