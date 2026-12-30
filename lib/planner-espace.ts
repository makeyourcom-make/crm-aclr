/**
 * Publications d'un client, lues et validées dans le MYC Planner
 * (`/api/crm/espace`, secret partagé CRM_ESPACE_SECRET).
 * Serveur uniquement : le secret ne quitte jamais le serveur du CRM.
 */
import "server-only";

import { voitLaMarque, type PerimetreClient } from "@/lib/portal-groupe-regles";

export interface PublicationEspace {
  id: string;
  marqueId: string;
  texte: string;
  dateProgrammee: string | null;
  fuseau: string;
  statut: string;
  validation: string;
  valideeParNom: string | null;
  publieLe: string | null;
  /** Sans réponse, accord automatique à cet instant (ISO) ; null sinon. */
  accordAutoLe: string | null;
  retour: "en_cours" | "traite" | null;
  /** Déjà remise au réseau, qui la sortira tout seul : un retour ne l'arrête plus. */
  deposee?: boolean;
  /** L'équipe lui a posé une question : sa réponse est attendue. */
  attendReponse?: boolean;
  reseaux: { reseau: string; compte: string; format: string; texte: string | null; titre?: string | null; urlPublique: string | null }[];
  medias: { url: string; vignetteUrl: string | null; type: string; largeur: number | null; hauteur: number | null }[];
  commentaires: { auteurNom: string; deMoi: boolean; texte: string; creeLe: string }[];
}

export interface MarqueEspace {
  id: string;
  nom: string;
  couleur: string;
  logoUrl: string | null;
  /** Faux : le client regarde et fait des retours, ses publications partent à leur date. */
  validationRequise: boolean;
  validationTaciteHeures: number | null;
  accesCoupe: boolean;
  aValider: PublicationEspace[];
  programmees: PublicationEspace[];
  publiees: PublicationEspace[];
}

export type EspacePlanner =
  | { etat: "indisponible" }
  | { etat: "ok"; marques: MarqueEspace[] };

const PLANNER = process.env.PLANNER_URL ?? "https://planner.makeyourcom.ch";

async function chargerEspacePlanner(prospectId: string, nom: string | null): Promise<EspacePlanner> {
  const secret = process.env.CRM_ESPACE_SECRET;
  if (!secret) return { etat: "indisponible" };
  try {
    const params = new URLSearchParams({ prospect: prospectId });
    if (nom) params.set("nom", nom);
    const res = await fetch(`${PLANNER}/api/crm/espace?${params}`, {
      headers: { authorization: `Bearer ${secret}` },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { etat: "indisponible" };
    const json = (await res.json()) as { ok: boolean; marques?: MarqueEspace[] };
    if (!json.ok) return { etat: "indisponible" };
    return { etat: "ok", marques: json.marques ?? [] };
  } catch {
    return { etat: "indisponible" };
  }
}

/** Les publications de plusieurs sociétés d'un même client. Une seule illisible : on le dit, plutôt que d'en cacher une. */
export async function chargerEspaces(entreprises: PerimetreClient[], nom: string | null): Promise<EspacePlanner> {
  const lus = await Promise.all(entreprises.map(async (e) => ({ e, lu: await chargerEspacePlanner(e.id, nom) })));
  const marques: MarqueEspace[] = [];
  for (const { e, lu } of lus) {
    if (lu.etat !== "ok") return { etat: "indisponible" };
    marques.push(...lu.marques.filter((m) => voitLaMarque(e, m.id)));
  }
  return { etat: "ok", marques };
}

export type GestePublication = "approuver" | "modifier" | "commenter";

export async function gestePlanner(
  prospectId: string,
  nom: string | null,
  geste: GestePublication,
  publicationId: string,
  texte: string,
): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const secret = process.env.CRM_ESPACE_SECRET;
  if (!secret) return { ok: false, erreur: "Service momentanément indisponible. Réessayez plus tard." };
  try {
    const res = await fetch(`${PLANNER}/api/crm/espace`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ prospect: prospectId, nom, geste, publicationId, texte }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; erreur?: string } | null;
    if (json?.ok) return { ok: true };
    return { ok: false, erreur: json?.erreur ?? "L'action n'a pas abouti. Réessayez dans un instant." };
  } catch {
    return { ok: false, erreur: "L'action n'a pas abouti. Réessayez dans un instant." };
  }
}

/** Le nombre de publications qui attendent l'avis du client (0 si le Planner ne répond pas). */
export function nombreAValider(espace: EspacePlanner): number {
  if (espace.etat !== "ok") return 0;
  return espace.marques.reduce((n, m) => n + m.aValider.length, 0);
}
