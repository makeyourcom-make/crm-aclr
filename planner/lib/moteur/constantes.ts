/**
 * Réglages du moteur de publication (contrat, section 6). Fichier pur.
 */

/** Durée du bail : une cible prise par un passage lui appartient pendant ce temps. */
export const BAIL_MINUTES = 5;

/** Nombre d'essais au plus pour une cible (le premier compris). */
export const TENTATIVES_MAX = 4;

/** Attente avant le 2e, le 3e puis le 4e essai, en minutes. */
export const DELAIS_REPRISE_MINUTES = [2, 5, 15] as const;

/** Cibles prises par passage, sauf indication contraire. */
export const LIMITE_PAR_DEFAUT = 25;
export const LIMITE_MAX = 200;

/** Cibles « envoyées » suivies par passage, et baux expirés repris par passage. */
export const LIMITE_SUIVI = 50;

/** Alertes (validation en retard, échec) traitées par passage. */
export const LIMITE_ALERTES = 50;

/**
 * Temps pendant lequel un passage commence de nouveaux envois. Au-delà, les
 * cibles prises mais pas encore traitées sont rendues intactes : le passage
 * suivant (une minute plus tard) les reprendra. Le dernier envoi commencé peut
 * encore durer deux requêtes de 15 secondes (recherche puis création chez
 * Metricool) : 25 + 30 reste sous la durée maximale de la route (60 secondes).
 */
export const BUDGET_MS = 25_000;

/** Une cible « envoyée » est interrogée au plus une fois par ce délai. */
export const INTERVALLE_SUIVI_SECONDES = 60;

/**
 * Sans confirmation du fournisseur ce nombre de minutes après l'heure prévue,
 * la cible passe en échec « à vérifier » : rien ne reste « en cours » sans fin.
 */
export const DELAI_CONFIRMATION_MINUTES = 60;

/** Durée de conservation du journal des passages (une ligne par minute). */
export const JOURS_DE_JOURNAL = 30;

/** Le moteur est dit « en retard » sans passage depuis ce nombre de minutes. */
export const RETARD_MOTEUR_MINUTES = 5;

/** Délai avant l'essai numéro `tentative + 1`, en minutes ; null s'il n'y en a plus. */
export function delaiAvantReprise(tentative: number): number | null {
  if (tentative >= TENTATIVES_MAX) return null;
  const rang = Math.max(1, tentative) - 1;
  return DELAIS_REPRISE_MINUTES[Math.min(rang, DELAIS_REPRISE_MINUTES.length - 1)];
}
