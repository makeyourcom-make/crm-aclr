/**
 * Poste de publication : « as-tu du travail pour moi ? » (contrat, section 14).
 *
 * Appelé toutes les quelques secondes par `npm run poste`, avec
 * `Authorization: Bearer ${POSTE_SECRET}`. Chaque appel vaut battement : c'est
 * ce qui dit à l'application que le poste est en ligne.
 */
import { secretCronValide } from "@planner/lib/cron";
import { battement, prendreTravail, sessionsConnues } from "@planner/lib/poste";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(requete: Request) {
  if (!secretCronValide(requete.headers.get("authorization"), process.env.PLANNER_POSTE_SECRET)) {
    return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403 });
  }
  try {
    const version = new URL(requete.url).searchParams.get("version");
    await battement(version ? version.slice(0, 40) : null);
    // Un poste ancien ne reçoit pas la lecture des chiffres : il ne saurait pas quoi en faire.
    const travail = await prendreTravail(new Date(), { versionPoste: Number(version) || 0 });
    return Response.json({ ok: true, travail, sessions: await sessionsConnues() });
  } catch (erreur) {
    console.error("[poste] prise de travail impossible", erreur);
    return Response.json({ ok: false, erreur: "Le travail n'a pas pu être lu." }, { status: 500 });
  }
}
