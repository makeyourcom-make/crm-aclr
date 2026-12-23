/**
 * Poste de publication : résultat d'un travail (publié, essai à blanc réussi,
 * intervention demandée, erreur), ou chiffres lus dans une fenêtre. Protégé par POSTE_SECRET.
 */
import { secretCronValide } from "@planner/lib/cron";
import { SchemaResultat } from "@planner/lib/poste";
import { nettoyerTextes } from "@planner/lib/poste/texte";
import { rendreResultatPoste } from "@planner/lib/statistiques/fenetres";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(requete: Request) {
  if (!secretCronValide(requete.headers.get("authorization"), process.env.PLANNER_POSTE_SECRET)) {
    return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403 });
  }
  const lu = SchemaResultat.safeParse(nettoyerTextes(await requete.json().catch(() => null)));
  if (!lu.success) {
    return Response.json({ ok: false, erreur: "Résultat illisible." }, { status: 400 });
  }
  try {
    const pris = await rendreResultatPoste(lu.data);
    return Response.json({ ok: true, enregistre: pris });
  } catch (erreur) {
    console.error("[poste] résultat non enregistré", erreur);
    return Response.json({ ok: false, erreur: "Le résultat n'a pas pu être enregistré." }, { status: 500 });
  }
}
