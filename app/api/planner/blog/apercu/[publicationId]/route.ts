/**
 * Aperçu d'un article avant sa mise en ligne (contrat, section 24) : la page
 * entière, dans le gabarit du site, pour la personne connectée qui a le droit
 * de voir la publication.
 *
 * La page porte le HTML du site du client : elle est rendue dans un bac à sable
 * (aucun script), pour qu'un script du site ne puisse jamais agir avec la
 * session du Planner.
 */
import { apercuArticle } from "@planner/lib/blog/service";
import { urlApplication } from "@planner/lib/config";
import { ErreurAcces } from "@planner/lib/erreurs";
import { acteurCourant } from "@planner/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Dans un bac à sable, « 'self' » ne désigne plus rien : l'adresse du Planner est nommée, pour que ses images s'affichent. */
function entetes(): HeadersInit {
  const planner = new URL(urlApplication()).origin;
  return {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "private, no-store",
    "content-security-policy": `sandbox; default-src ${planner} https: data: 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex",
  };
}

function message(texte: string, statut: number): Response {
  return new Response(
    `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Aperçu de l'article</title></head><body style="font-family:system-ui,sans-serif;padding:32px"><p>${texte}</p></body></html>`,
    { status: statut, headers: entetes() },
  );
}

export async function GET(_requete: Request, { params }: { params: Promise<{ publicationId: string }> }) {
  const acteur = await acteurCourant();
  if (!acteur) return message("Connecte-toi au Planner pour voir cet aperçu.", 401);
  const { publicationId } = await params;
  try {
    const apercu = await apercuArticle(acteur, publicationId);
    return new Response(apercu.page, { status: 200, headers: entetes() });
  } catch (erreur) {
    if (erreur instanceof ErreurAcces) return message("Cet article est introuvable.", 404);
    console.error("[blog.apercu]", erreur);
    return message("L'aperçu n'a pas pu être fabriqué. Recharge la page.", 500);
  }
}
