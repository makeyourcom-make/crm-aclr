/**
 * Petits outils de texte, sans dépendance.
 */

/**
 * Identifiant d'adresse à partir d'un nom : minuscules, sans accent, tirets.
 * @example slugifier("Hôtel de Torgon") → "hotel-de-torgon"
 */
export function slugifier(nom: string): string {
  const slug = nom
    .replace(/[œŒ]/g, "oe")
    .replace(/[æÆ]/g, "ae")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "client";
}

/** Coupe un texte trop long et ajoute des points de suspension. */
export function tronquer(texte: string, longueurMax: number): string {
  if (texte.length <= longueurMax) return texte;
  return `${texte.slice(0, Math.max(0, longueurMax - 1)).trimEnd()}…`;
}
