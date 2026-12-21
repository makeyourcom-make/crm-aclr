/**
 * Constantes partagées du Planner. Aucune valeur secrète ici.
 */

/** Nom de l'application (titre d'onglet, e-mails). */
export const APP_NAME = "MYC Planner";

/** Nom court affiché à côté du logo. */
export const NOM_PRODUIT = "Planner";

/** Nom de l'agence. */
export const NOM_AGENCE = "Make Your Com";

/** Fuseau par défaut d'une marque. */
export const FUSEAU_PAR_DEFAUT = "Europe/Zurich";

// ── Connexion ────────────────────────────────────────────────────────────

/** Nombre d'échecs de mot de passe avant blocage. */
export const CONNEXION_ECHECS_MAX = 5;
/** Fenêtre pendant laquelle les échecs se cumulent, et durée du blocage. */
export const CONNEXION_FENETRE_MINUTES = 15;
export const CONNEXION_BLOCAGE_MINUTES = 15;

/** Durée de validité d'un lien de connexion (minutes). */
export const JETON_CONNEXION_MINUTES = 30;
/** Durée de validité d'une invitation (jours). */
export const JETON_INVITATION_JOURS = 7;

// ── Pages d'arrivée ──────────────────────────────────────────────────────

export const ACCUEIL_EQUIPE = "/planner";
export const ACCUEIL_CLIENT = "/planner/espace";
/**
 * Copie lisible par la page du témoin de l'aperçu « Voir comme » : sert seulement à voir que
 * l'aperçu a changé dans un autre onglet. Ne donne aucun droit (lib/session.ts ne la lit pas).
 */
export const COOKIE_APERCU_VISIBLE = "myc_voir_comme_vu";
export const PAGE_CONNEXION = "/planner-acces";
export const ROUTE_DECONNEXION = "/api/auth/logout";
