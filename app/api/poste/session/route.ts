/**
 * Poste de publication : état d'une fenêtre (connectée ou non, ouverte ou
 * non). Protégé par POSTE_SECRET.
 */
import { secretCronValide } from "@planner/lib/cron";
import { SchemaSignalSession, signalerSession } from "@planner/lib/poste";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(requete: Request) {
  if (!secretCronValide(requete.headers.get("authorization"), process.env.PLANNER_POSTE_SECRET)) {
    return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403 });
  }
  const lu = SchemaSignalSession.safeParse(await requete.json().catch(() => null));
  if (!lu.success) {
    return Response.json({ ok: false, erreur: "Signalement illisible." }, { status: 400 });
  }
  try {
    await signalerSession(lu.data);
    return Response.json({ ok: true });
  } catch (erreur) {
    console.error("[poste] état de fenêtre non enregistré", erreur);
    return Response.json({ ok: false, erreur: "L'état n'a pas pu être enregistré." }, { status: 500 });
  }
}
