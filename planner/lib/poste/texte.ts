/**
 * Texte lu sur un réseau, rendu enregistrable (contrat, section 87).
 *
 * Un commentaire raccourci peut couper un emoji en deux : la moitié restante n'est pas un
 * caractère valable et la base refuse tout le résultat (comme le caractère nul). On les retire.
 */
export function nettoyerTextes<T>(valeur: T): T {
  if (typeof valeur === "string") return valeur.replace(/\p{Surrogate}|\u0000/gu, "") as T;
  if (Array.isArray(valeur)) return valeur.map((v) => nettoyerTextes(v)) as T;
  if (valeur && typeof valeur === "object") {
    return Object.fromEntries(Object.entries(valeur).map(([cle, v]) => [cle, nettoyerTextes(v)])) as T;
  }
  return valeur;
}
