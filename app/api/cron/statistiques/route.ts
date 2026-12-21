/**
 * Relevé quotidien des chiffres des comptes (contrat, section 19).
 *
 * Appelé une fois par jour par Vercel Cron (vercel.json). Protégé comme le
 * moteur : `Authorization: Bearer ${CRON_SECRET}`, 403 sans le secret.
 * La réponse est un résumé ; aucun jeton ni détail technique n'y figure.
 */
import { moteurIci } from "@/lib/production/moteur";
import { secretCronValide } from "@planner/lib/cron";
import { releverTout } from "@planner/lib/statistiques/releve";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Plus de 25 comptes et 40 sites à lire : une minute ne suffit plus (17 décembre 2026).
export const maxDuration = 300;

export async function GET(requete: Request) {
  if (!secretCronValide(requete.headers.get("authorization"))) {
    return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403 });
  }
  if (!(await moteurIci())) return Response.json({ ok: true, veille: true });
  try {
    const resume = await releverTout();
    if (resume.echecs.length > 0) {
      console.warn("[cron/statistiques] comptes sans réponse", resume.echecs.map((e) => `${e.libelle} : ${e.motif}`));
    }
    return Response.json(
      { ok: true, jour: resume.jour, releves: resume.releves, echecs: resume.echecs.length },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (erreur) {
    console.error("[cron/statistiques] relevé interrompu", erreur);
    return Response.json(
      { ok: false, erreur: "Le relevé n'a pas abouti. Il sera refait demain." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
