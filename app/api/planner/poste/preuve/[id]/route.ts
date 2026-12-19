/**
 * Capture d'écran prise par le poste à la fin d'un travail. Réservée à
 * l'équipe ayant accès au client concerné (la capture montre son compte).
 */
import { ErreurAcces } from "@planner/lib/erreurs";
import { preuveDuTravail } from "@planner/lib/poste";
import { acteurCourant } from "@planner/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_requete: Request, { params }: { params: Promise<{ id: string }> }) {
  const acteur = await acteurCourant();
  if (!acteur) return new Response(null, { status: 404 });
  const { id } = await params;
  try {
    const preuve = await preuveDuTravail(acteur, id);
    if (!preuve) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(preuve), {
      headers: {
        "content-type": "image/jpeg",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (erreur) {
    if (erreur instanceof ErreurAcces) return new Response(null, { status: 404 });
    console.error("[poste] capture illisible", erreur);
    return new Response(null, { status: 500 });
  }
}
