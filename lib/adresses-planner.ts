/**
 * Adresses de l'ancien site planner.makeyourcom.ch, vues depuis le CRM.
 *
 * Le nom de domaine reste en service : c'est lui que connaissent Google, Meta,
 * le poste des fenêtres, l'extension Chrome, le connecteur Claude, les blogs des
 * sites et les liens de validation. Le CRM y répond désormais lui-même. Seuls
 * les ÉCRANS déménagent : ils renvoient vers crm.makeyourcom.ch.
 *
 * Fichier pur, lu par le proxy : ni base, ni session.
 */
export const HOTE_PLANNER = "planner.makeyourcom.ch";
export const ORIGINE_PLANNER = `https://${HOTE_PLANNER}`;
export const ORIGINE_CRM = "https://crm.makeyourcom.ch";

/** Premier dossier des écrans du Planner, servis sous /planner dans le CRM. */
const ECRANS = new Set([
  "calendrier-marketing",
  "calendrier",
  "clients",
  "publications",
  "statistiques",
  "espace",
  "connexions",
  "equipe",
  "medias",
  "reglages",
  "activites",
]);

/** Routes du Planner appelées par ses écrans, servies sous /api/planner dans le CRM. */
const API_DES_ECRANS = ["/api/medias/", "/api/statistiques/", "/api/blog/apercu/", "/api/poste/preuve/"];

/** Chemin du CRM qui remplace un chemin du Planner. Un chemin déjà au bon endroit reste tel quel. */
export function cheminDansLeCrm(chemin: string): string {
  if (chemin === "/") return "/planner";
  if (ECRANS.has(chemin.split("/")[1])) return `/planner${chemin}`;
  if (API_DES_ECRANS.some((p) => chemin.startsWith(p))) return chemin.replace("/api/", "/api/planner/");
  return chemin;
}

/**
 * Ce que planner.makeyourcom.ch sert lui-même, sans renvoi : le moteur, le
 * poste, le connecteur, l'extension (tous protégés par leur propre clé), les
 * blogs et les liens de validation sans compte.
 */
export function serviParLeDomainePlanner(chemin: string): boolean {
  return (
    chemin.startsWith("/blog/") ||
    chemin.startsWith("/p/") ||
    chemin === "/api/mcp" ||
    chemin.startsWith("/api/cron/") ||
    chemin.startsWith("/api/crm/") ||
    (chemin.startsWith("/api/poste/") && !chemin.startsWith("/api/poste/preuve/")) ||
    chemin === "/api/fiches-google/chrome"
  );
}
