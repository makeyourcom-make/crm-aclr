/**
 * Poste de publication : où envoyer une vidéo montée et sa couverture (contrat,
 * section 47). Protégé par POSTE_SECRET, et seulement pour un montage en cours.
 *
 * POST { travailId, fichier } : un jeton d'envoi direct vers le stockage.
 * PUT  ?travailId=…&fichier=… : les octets du fichier, en développement seulement.
 */
import { autoriserDepot, recevoirDepotLocal, SchemaDepotPoste } from "@planner/lib/agent/montage";
import { secretCronValide } from "@planner/lib/cron";
import { ErreurMetier } from "@planner/lib/erreurs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function servir(requete: Request, lire: () => Promise<unknown>, faire: (s: ReturnType<typeof SchemaDepotPoste.parse>) => Promise<object>) {
  if (!secretCronValide(requete.headers.get("authorization"), process.env.PLANNER_POSTE_SECRET)) {
    return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403 });
  }
  const lu = SchemaDepotPoste.safeParse(await lire());
  if (!lu.success) return Response.json({ ok: false, erreur: "Demande illisible." }, { status: 400 });
  try {
    return Response.json({ ok: true, ...(await faire(lu.data)) });
  } catch (erreur) {
    if (erreur instanceof ErreurMetier) return Response.json({ ok: false, erreur: erreur.message }, { status: 409 });
    console.error("[poste] dépôt refusé", erreur);
    return Response.json({ ok: false, erreur: "Le fichier n'a pas pu être reçu." }, { status: 500 });
  }
}

export async function POST(requete: Request) {
  return servir(requete, () => requete.json().catch(() => null), autoriserDepot);
}

export async function PUT(requete: Request) {
  return servir(
    requete,
    async () => Object.fromEntries(new URL(requete.url).searchParams),
    async (s) => recevoirDepotLocal(s, new Uint8Array(await requete.arrayBuffer())),
  );
}
