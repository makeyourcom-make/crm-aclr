/**
 * Un article de blog qui n'est pas validé attend dix jours, puis part tout seul
 * (décision d'Arthur du 31.12.2026, tous les clients ; contrat, section 106).
 * Fichier pur : utilisable côté serveur et dans le navigateur.
 */
export const JOURS_SANS_VALIDATION = 10;
/** Nom noté à la place de la personne qui valide. */
export const SANS_VALIDATION = `Sans validation après ${JOURS_SANS_VALIDATION} jours`;

const DELAI_MS = JOURS_SANS_VALIDATION * 24 * 3_600_000;

/** Quand l'article part tout seul, d'après sa date prévue. */
export function departSansValidation(datePrevue: Date | string): Date {
  return new Date(new Date(datePrevue).getTime() + DELAI_MS);
}

/** Les articles prévus jusqu'à cet instant ont fini d'attendre. */
export function limiteSansValidation(maintenant: Date): Date {
  return new Date(maintenant.getTime() - DELAI_MS);
}
