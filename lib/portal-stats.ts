/** Présentation des statistiques de l'espace client (fonctions pures, testées). */

export const RESEAU_LABEL: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  TIKTOK: "TikTok",
  YOUTUBE: "YouTube",
};

const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

/** « 2026-12 » → « décembre 2026 ». */
export function libelleMois(mois: string): string {
  const [a, m] = mois.split("-").map(Number);
  return `${MOIS[m - 1]} ${a}`;
}

/** Les `n` derniers mois, du plus récent au plus ancien (« AAAA-MM »). */
export function derniersMois(aujourdhui: Date, n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(aujourdhui.getUTCFullYear(), aujourdhui.getUTCMonth() - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/** 8050 → « 8'050 » (format suisse). */
export function nombre(n: number | null | undefined): string {
  if (n === null || n === undefined) return "-";
  const s = Math.round(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  return n < 0 ? `-${s}` : s;
}

/** Écart signé lisible : « +12 », « -3 », null si inconnu ou nul. */
export function ecart(n: number | null | undefined): string | null {
  if (n === null || n === undefined || n === 0) return null;
  return n > 0 ? `+${nombre(n)}` : nombre(n);
}

/** Évolution en % face au mois d'avant ; null si pas de base comparable. */
export function evolution(actuel: number | null, avant: number | null | undefined): number | null {
  if (actuel === null || avant === null || avant === undefined || avant === 0) return null;
  return Math.round(((actuel - avant) / avant) * 100);
}
