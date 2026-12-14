/**
 * Rapports clients (espace client) : libellés des services et lien avec les
 * tâches de rapport du planning. Module partagé client/serveur (aucun import
 * serveur ici).
 */

export const REPORT_SERVICES = ["SEO", "ADS", "RS", "SITE", "CMO"] as const;
export type ReportService = (typeof REPORT_SERVICES)[number];

/** Libellé affiché au client (et dans le CRM). */
export const REPORT_SERVICE_LABEL: Record<ReportService, string> = {
  SEO: "Référencement (SEO)",
  ADS: "Campagnes Google Ads",
  RS: "Réseaux sociaux",
  SITE: "Site internet",
  CMO: "Direction marketing",
};

/** Titre par défaut d'un rapport, selon le service. */
export const REPORT_DEFAULT_TITLE: Record<ReportService, string> = {
  SEO: "Rapport de référencement",
  ADS: "Rapport de campagne Google Ads",
  RS: "Statistiques réseaux sociaux",
  SITE: "Rapport du site internet",
  CMO: "Compte rendu marketing",
};

/**
 * Tâches du planning qui produisent un rapport client, et ce qu'elles
 * publient : service + décalage du mois couvert (-1 = mois écoulé).
 */
export const REPORT_TASK_CODES: Record<string, { service: ReportService; moisOffset: number }> = {
  SEO_RAPPORT: { service: "SEO", moisOffset: 0 },
  ADS_RAPPORT: { service: "ADS", moisOffset: -1 },
  RS_STATS: { service: "RS", moisOffset: 0 },
  CMO_POINT: { service: "CMO", moisOffset: 0 },
};

export function isReportService(s: string): s is ReportService {
  return (REPORT_SERVICES as readonly string[]).includes(s);
}

const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

/** « décembre 2026 » à partir d'une date (UTC). */
export function moisLabel(d: Date): string {
  return `${MOIS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** « AAAA-MM » décalé de `offset` mois à partir d'une date « AAAA-MM-JJ ». */
export function moisFromDate(ymd: string, offset = 0): string {
  const [y, m] = ymd.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Points clés : une ligne par point, sans puces ni lignes vides. */
export function resumePoints(resume: string | null | undefined): string[] {
  return (resume ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean);
}
