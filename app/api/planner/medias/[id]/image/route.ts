/**
 * Image d'un média de la médiathèque, par son identifiant : l'image elle-même,
 * ou l'affiche d'une vidéo. Sert à montrer dans l'aperçu d'une publication
 * l'image de couverture choisie pour un Reel ou une vidéo, dont seuls
 * l'identifiant et le nom sont gardés dans les réglages.
 *
 * Réservée à l'équipe ayant accès au client du média ; renvoie vers le fichier.
 */
import { ErreurAcces } from "@planner/lib/erreurs";
import { mediaPourBibliotheque } from "@planner/lib/medias";
import { acteurCourant } from "@planner/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(requete: Request, { params }: { params: Promise<{ id: string }> }) {
  const acteur = await acteurCourant();
  if (!acteur) return new Response(null, { status: 404 });
  const { id } = await params;
  try {
    const media = await mediaPourBibliotheque(acteur, id);
    const adresse = media.type === "IMAGE" ? (media.vignetteUrl ?? media.url) : media.type === "VIDEO" ? media.vignetteUrl : null;
    if (!adresse) return new Response(null, { status: 404 });
    return new Response(null, {
      status: 302,
      headers: { location: new URL(adresse, requete.url).toString(), "cache-control": "private, max-age=300" },
    });
  } catch (erreur) {
    if (erreur instanceof ErreurAcces) return new Response(null, { status: 404 });
    console.error("[medias] image de couverture illisible", erreur);
    return new Response(null, { status: 500 });
  }
}
