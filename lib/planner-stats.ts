/**
 * Statistiques du mois d'un client, lues dans le MYC Planner
 * (`GET /api/crm/statistiques`, secret partagé CRM_STATS_SECRET).
 * Serveur uniquement : le secret ne quitte jamais le serveur du CRM.
 */
import "server-only";

export type Reseau = "FACEBOOK" | "INSTAGRAM" | "LINKEDIN" | "TIKTOK" | "YOUTUBE";

export interface CompteMois {
  reseau: Reseau;
  libelle: string;
  abonnes: number | null;
  evolutionAbonnes: number | null;
  vues: number | null;
  portee: number | null;
  interactions: number | null;
  publications: number;
  avant: { abonnes: number | null; vues: number | null; interactions: number | null } | null;
}

export interface SiteMois {
  libelle: string;
  clics: number;
  impressions: number;
  position: number | null;
  avant: { clics: number; impressions: number; position: number | null } | null;
}

export type StatsPlanner =
  | { etat: "indisponible" }
  | { etat: "non_relie" }
  | {
      etat: "ok";
      mois: string;
      periode: { debut: string; fin: string };
      comptes: CompteMois[];
      sites: SiteMois[];
      suivi: boolean;
    };

const PLANNER = process.env.PLANNER_URL ?? "https://planner.makeyourcom.ch";

export async function chargerStatsPlanner(prospectId: string, mois: string): Promise<StatsPlanner> {
  const secret = process.env.CRM_STATS_SECRET;
  if (!secret) return { etat: "indisponible" };
  try {
    const url = `${PLANNER}/api/crm/statistiques?prospect=${encodeURIComponent(prospectId)}&mois=${encodeURIComponent(mois)}`;
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${secret}` },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { etat: "indisponible" };
    const json = (await res.json()) as {
      ok: boolean;
      relie?: boolean;
      mois?: string;
      periode?: { debut: string; fin: string };
      comptes?: CompteMois[];
      sites?: SiteMois[];
      suivi?: boolean;
    };
    if (!json.ok) return { etat: "indisponible" };
    if (!json.relie) return { etat: "non_relie" };
    return {
      etat: "ok",
      mois: json.mois ?? mois,
      periode: json.periode ?? { debut: `${mois}-01`, fin: `${mois}-01` },
      comptes: json.comptes ?? [],
      sites: json.sites ?? [],
      suivi: !!json.suivi,
    };
  } catch {
    return { etat: "indisponible" };
  }
}
