/**
 * Publications d'un client pour l'espace client du CRM : lecture (GET) et
 * gestes du client (POST : approuver, demander une modification, commenter).
 *
 * Protégé par `Authorization: Bearer ${CRM_ESPACE_SECRET}` (403 sans le
 * secret, tout refusé si la variable manque). Le CRM n'envoie que l'identifiant
 * de la fiche du client connecté et son nom : les droits sont ceux du lien
 * « Espace client (CRM) » de chaque marque reliée (lib/crm/espace.ts).
 */
import { z } from "zod";

import { espaceCrm, gesteCrm } from "@planner/lib/crm/espace";
import { secretCronValide } from "@planner/lib/cron";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const PAS_DE_CACHE = { "Cache-Control": "no-store" };
const PROSPECT = /^[a-z0-9]{10,40}$/i;

function refus() {
  return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403, headers: PAS_DE_CACHE });
}

function autorise(requete: Request): boolean {
  return secretCronValide(requete.headers.get("authorization"), process.env.CRM_ESPACE_SECRET);
}

export async function GET(requete: Request) {
  if (!autorise(requete)) return refus();
  const adresse = new URL(requete.url);
  const prospect = (adresse.searchParams.get("prospect") ?? "").trim();
  const nom = adresse.searchParams.get("nom");
  if (!PROSPECT.test(prospect)) {
    return Response.json({ ok: false, erreur: "Demande invalide." }, { status: 400, headers: PAS_DE_CACHE });
  }
  try {
    const marques = await espaceCrm(prospect, nom);
    return Response.json({ ok: true, marques }, { headers: PAS_DE_CACHE });
  } catch (erreur) {
    console.error("[api/crm/espace] lecture", erreur);
    return Response.json(
      { ok: false, erreur: "Publications indisponibles pour l'instant." },
      { status: 500, headers: PAS_DE_CACHE },
    );
  }
}

const SaisieGeste = z.object({
  prospect: z.string().regex(PROSPECT),
  nom: z.string().max(200).nullable().optional(),
  geste: z.enum(["approuver", "modifier", "commenter"]),
  publicationId: z.string().trim().min(1).max(80),
  texte: z.string().max(10_000).optional().default(""),
});

export async function POST(requete: Request) {
  if (!autorise(requete)) return refus();
  let corps: unknown;
  try {
    corps = await requete.json();
  } catch {
    return Response.json({ ok: false, erreur: "Demande invalide." }, { status: 400, headers: PAS_DE_CACHE });
  }
  const lu = SaisieGeste.safeParse(corps);
  if (!lu.success) {
    return Response.json({ ok: false, erreur: "Demande invalide." }, { status: 400, headers: PAS_DE_CACHE });
  }
  try {
    const { prospect, nom, geste, publicationId, texte } = lu.data;
    const resultat = await gesteCrm(prospect, nom ?? null, geste, publicationId, texte);
    return Response.json(resultat, { status: resultat.ok ? 200 : 422, headers: PAS_DE_CACHE });
  } catch (erreur) {
    console.error("[api/crm/espace] geste", erreur);
    return Response.json(
      { ok: false, erreur: "L'action n'a pas abouti. Réessayez dans un instant." },
      { status: 500, headers: PAS_DE_CACHE },
    );
  }
}
