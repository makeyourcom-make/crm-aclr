/**
 * Chiffres du mois d'un client pour l'espace client du CRM.
 *
 * Protégé par `Authorization: Bearer ${CRM_STATS_SECRET}` (403 sans le secret,
 * tout refusé si la variable manque). Lecture seule.
 */
import { secretCronValide } from "@planner/lib/cron";
import { statistiquesDuMois } from "@planner/lib/crm/statistiques";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PAS_DE_CACHE = { "Cache-Control": "no-store" };

export async function GET(requete: Request) {
  if (!secretCronValide(requete.headers.get("authorization"), process.env.CRM_STATS_SECRET)) {
    return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403, headers: PAS_DE_CACHE });
  }
  const adresse = new URL(requete.url);
  const prospect = (adresse.searchParams.get("prospect") ?? "").trim();
  const mois = (adresse.searchParams.get("mois") ?? "").trim();
  if (!/^[a-z0-9]{10,40}$/i.test(prospect) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mois)) {
    return Response.json({ ok: false, erreur: "Demande invalide." }, { status: 400, headers: PAS_DE_CACHE });
  }
  try {
    const stats = await statistiquesDuMois(prospect, mois);
    if (!stats) return Response.json({ ok: true, relie: false }, { headers: PAS_DE_CACHE });
    return Response.json({ ok: true, relie: true, ...stats }, { headers: PAS_DE_CACHE });
  } catch (erreur) {
    console.error("[api/crm/statistiques]", erreur);
    return Response.json({ ok: false, erreur: "Chiffres indisponibles pour l'instant." }, { status: 500, headers: PAS_DE_CACHE });
  }
}
