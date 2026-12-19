/**
 * Nom du relecteur sur un lien de validation sans compte (/p/[jeton]).
 *
 * La personne le donne une fois ; il est gardé dans un cookie limité à /p et
 * signe ensuite ses approbations et ses commentaires. Ce nom n'ouvre aucun
 * droit : seul le jeton de l'adresse en donne.
 *
 * Fichier pur : utilisable côté serveur et dans le navigateur.
 */

export const COOKIE_RELECTEUR = "myc_relecteur";
/** Le cookie n'accompagne que les pages de validation par lien. */
export const CHEMIN_COOKIE_RELECTEUR = "/p";
/** Six mois : la personne n'a pas à redonner son nom à chaque envoi. */
export const DUREE_COOKIE_RELECTEUR = 60 * 60 * 24 * 180;

export const NOM_RELECTEUR_MIN = 2;
export const NOM_RELECTEUR_MAX = 80;

/**
 * Nom propre à afficher et à enregistrer, ou null s'il est inutilisable :
 * espaces réunis, caractères de contrôle retirés, 2 à 80 caractères.
 */
export function lireNomRelecteur(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  const nom = valeur
    .replace(/[\u0000-\u001f\u007f<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (nom.length < NOM_RELECTEUR_MIN || nom.length > NOM_RELECTEUR_MAX) return null;
  return nom;
}

/** Message à afficher quand le nom saisi ne convient pas. */
export function erreurNomRelecteur(valeur: unknown): string | null {
  if (lireNomRelecteur(valeur) !== null) return null;
  const longueur = typeof valeur === "string" ? valeur.trim().length : 0;
  if (longueur === 0) return "Indiquez votre nom pour continuer.";
  if (longueur > NOM_RELECTEUR_MAX) return "Ce nom est trop long : 80 caractères au plus.";
  return "Indiquez votre nom complet (au moins 2 lettres).";
}
