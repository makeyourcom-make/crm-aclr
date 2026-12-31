/**
 * Passage du moteur de publication (contrat, section 6).
 *
 * Appelé chaque minute par Vercel Cron (vercel.json) ou, en local, par
 * `npm run moteur`. Protégé par `Authorization: Bearer ${CRON_SECRET}` :
 * 403 sans le secret, et 403 aussi si la variable manque côté serveur.
 *
 * La route n'accepte aucun paramètre : un passage traite tout ce qui est dû.
 * La réponse est le résumé du passage ; aucun détail technique n'y figure.
 */
import { planifierSuivis } from "@planner/lib/activites";
import { moteurIci } from "@/lib/production/moteur";
import { secretCronValide } from "@planner/lib/cron";
import { executerPassage } from "@planner/lib/moteur";
import { approuverSansReponse, publierArticlesSansValidation } from "@planner/lib/publications/workflow";
import { reprendreValidees } from "@planner/lib/referencement/agent";
import { prevenirRetours } from "@planner/lib/retours-client/prevenir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Un passage commence des envois pendant 25 secondes (lib/moteur/constantes.ts), puis rend le reste au suivant.
export const maxDuration = 60;

export async function GET(requete: Request) {
  if (!secretCronValide(requete.headers.get("authorization"))) {
    return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403 });
  }

  if (!(await moteurIci())) return Response.json({ ok: true, veille: true });
  try {
    // Accords d'office des clients qui l'ont choisi, avant les envois de ce passage.
    await approuverSansReponse().catch((erreur) => console.error("[cron/tick] validation sans réponse", erreur));
    // Articles de blog restés dix jours sans validation (contrat, section 106).
    await publierArticlesSansValidation().catch((erreur) => console.error("[cron/tick] articles sans validation", erreur));
    const resume = await executerPassage({ source: "cron" });
    // Suivi des activités (contrat, section 25) : lectures dues et gestes en attente, mis dans la file du poste.
    await planifierSuivis().catch((erreur) => console.error("[cron/tick] suivi des activités", erreur));
    // Retours des clients restés sans correction préparée (contrat, section 40).
    await prevenirRetours().catch((erreur) => console.error("[cron/tick] retours des clients", erreur));
    // Modifications de site validées qu'une panne avait arrêtées (contrat, section 93) : deux fois par heure, une à la fois.
    if (new Date().getUTCMinutes() % 30 === 10) await reprendreValidees().catch((erreur) => console.error("[cron/tick] référencement validé", erreur));
    return Response.json(
      { ok: true, ...resume, horodatage: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (erreur) {
    // Seule une panne de la base peut arriver jusqu'ici : le détail reste dans le journal du serveur.
    console.error("[cron/tick] passage interrompu", erreur);
    return Response.json(
      { ok: false, erreur: "Le passage du moteur n'a pas abouti. Il sera refait à la prochaine minute." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
