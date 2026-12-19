/**
 * Noms des cookies de la connexion officielle Meta (contrat, section 17).
 * Fichier pur : lisible par les routes comme par la page « Connexions ».
 */

/** Témoin posé au départ vers Meta, relu au retour (10 minutes, /api/meta). */
export const COOKIE_TEMOIN_META = "planner_meta_temoin";

/** Message court affiché une fois sur « Connexions » après le retour (25 secondes). */
export const COOKIE_RETOUR_META = "planner_meta_retour";

export interface RetourMeta {
  ok: boolean;
  message: string;
  /** Titre de l'encart, quand le retour n'est pas celui d'un seul compte (« Tout relier »). */
  titre?: string;
}

/** Lit le message de retour ; null s'il est absent ou illisible. */
export function lireRetourMeta(valeur: string | undefined | null): RetourMeta | null {
  if (!valeur) return null;
  try {
    const lu = JSON.parse(valeur) as Partial<RetourMeta>;
    if (typeof lu.ok !== "boolean" || typeof lu.message !== "string") return null;
    return { ok: lu.ok, message: lu.message.slice(0, 900), ...(typeof lu.titre === "string" ? { titre: lu.titre.slice(0, 80) } : {}) };
  } catch {
    return null;
  }
}
