/**
 * Connexion à un site Netlify (contrat, section 83). Fichier pur, lisible dans
 * le navigateur : ce que montre l'écran, et la forme de la clé.
 */

/** Page de Netlify où créer la clé (« Personal access tokens »). */
export const PAGE_CLE_NETLIFY = "https://app.netlify.com/user/applications#personal-access-tokens";

/** État de la connexion, sans aucun secret. */
export interface EtatNetlify {
  etat: "RELIE" | "A_REFAIRE" | "NON_RELIE";
  /** Nom du site chez Netlify. */
  nom: string | null;
  /** Dernier test réussi, ISO 8601. */
  verifieLe: string | null;
  /** La clé de l'agence est là et acceptée : rien à coller pour un nouveau site. */
  cleConnue: boolean;
}
export const NETLIFY_NON_RELIE: EtatNetlify = { etat: "NON_RELIE", nom: null, verifieLe: null, cleConnue: false };

/** Une clé Netlify est un seul mot de lettres, chiffres, « _ » et « - ». Null si ce n'en est pas une. */
export function cleNetlify(saisie: string): string | null {
  const propre = saisie.trim();
  return /^[A-Za-z0-9_-]{30,200}$/.test(propre) ? propre : null;
}
