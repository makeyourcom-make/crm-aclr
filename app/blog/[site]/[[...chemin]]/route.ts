/**
 * Le blog d'un site, servi par le Planner (contrat, section 24).
 *
 *   /blog/<canal>                  la liste des articles
 *   /blog/<canal>/<fin d'adresse>  un article
 *   /blog/<canal>/sitemap.xml      le plan pour Google
 *
 * Adresse publique, sans session : le site du client la relaie sous sa propre
 * adresse (`https://exemple.ch/actualites/…`). Elle ne rend que des articles en
 * ligne ; un canal inconnu ou sans blog répond « introuvable », sans rien dire
 * de plus.
 *
 * Les pages portent le HTML du site du client, scripts compris. Ouvertes
 * directement sur l'adresse du Planner par une personne connectée au Planner,
 * elles sont rendues dans un bac à sable (aucun script) : un script du site ne
 * peut jamais agir avec la session de cette personne.
 */
import { repondreBlog } from "@planner/lib/blog/service";
import { urlApplication } from "@planner/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Politique des pages relayées par le site du client : ses scripts et ses styles passent, rien d'exotique. Les images viennent du Planner, nommé ici (en local, son adresse n'est pas en https). */
function politiqueSite(): string {
  return `default-src 'self' ${new URL(urlApplication()).origin} https: data: blob: 'unsafe-inline'; object-src 'none'; base-uri 'self'`;
}
/**
 * Politique des pages ouvertes par une personne connectée au Planner : aucun
 * script, aucune action. Dans un bac à sable, « 'self' » ne désigne plus rien :
 * l'adresse du Planner est donc nommée, pour que ses images s'affichent.
 */
function politiqueBacASable(): string {
  return `sandbox; default-src ${new URL(urlApplication()).origin} https: data: 'unsafe-inline'; script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
}

function porteUneSession(requete: Request): boolean {
  return /(?:^|;\s*)(?:__Secure-|__Host-)?(?:authjs|next-auth)\.session-token(?:\.\d+)?=/.test(requete.headers.get("cookie") ?? "");
}

function entetes(requete: Request, type: string): HeadersInit {
  const connecte = porteUneSession(requete);
  return {
    "content-type": type,
    // Jamais gardé par un relais : la même adresse rend deux politiques selon qui la demande.
    "cache-control": connecte ? "private, no-store" : "public, max-age=0, must-revalidate",
    "content-security-policy": connecte ? politiqueBacASable() : politiqueSite(),
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    vary: "Cookie",
  };
}

const INTROUVABLE = "<!DOCTYPE html><html lang=\"fr\"><head><meta charset=\"UTF-8\"><meta name=\"robots\" content=\"noindex\"><title>Page introuvable</title></head><body><p>Cette page n'existe pas.</p></body></html>";

export async function GET(requete: Request, { params }: { params: Promise<{ site: string; chemin?: string[] }> }) {
  const { site, chemin } = await params;
  const reponse = await repondreBlog(site, chemin ?? []).catch((erreur: unknown) => {
    console.error("[blog]", erreur);
    return null;
  });
  if (!reponse) return new Response(INTROUVABLE, { status: 404, headers: entetes(requete, "text/html; charset=utf-8") });
  return new Response(reponse.corps, { status: reponse.statut, headers: entetes(requete, reponse.type) });
}
