/**
 * Noms des cookies de la connexion officielle YouTube (contrat, section 15).
 * Fichier pur : lisible par les routes comme par la page « Connexions ».
 */

/** Témoin posé au départ vers Google, relu au retour (10 minutes, /api/google). */
export const COOKIE_TEMOIN_GOOGLE = "planner_google_temoin";

/** Message court affiché une fois sur « Connexions » après le retour (25 secondes). */
export const COOKIE_RETOUR_YOUTUBE = "planner_youtube_retour";

export interface RetourYoutube {
  ok: boolean;
  message: string;
  /** Titre du message, quand ce n'est pas une chaîne YouTube (site relié à Search Console). */
  titre?: string;
}

/** Lit le message de retour ; null s'il est absent ou illisible. */
export function lireRetourYoutube(valeur: string | undefined | null): RetourYoutube | null {
  if (!valeur) return null;
  try {
    const lu = JSON.parse(valeur) as Partial<RetourYoutube>;
    if (typeof lu.ok !== "boolean" || typeof lu.message !== "string") return null;
    const titre = typeof lu.titre === "string" && lu.titre ? { titre: lu.titre.slice(0, 80) } : {};
    return { ok: lu.ok, message: lu.message.slice(0, 600), ...titre };
  } catch {
    return null;
  }
}
