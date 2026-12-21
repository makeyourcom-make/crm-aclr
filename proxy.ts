/**
 * Proxy Next.js : protection des routes et partage des deux noms de domaine.
 *
 * Convention Next 16 : ce fichier s'appelle `proxy.ts` (anciennement
 * `middleware.ts`). Il ne touche ni à la base ni à bcrypt.
 *
 * 1. planner.makeyourcom.ch (ancien site du Planner) : le moteur, le poste, le
 *    connecteur, l'extension, les blogs et les liens de validation y répondent
 *    toujours ; tous les écrans renvoient vers crm.makeyourcom.ch
 *    (lib/adresses-planner.ts).
 * 2. Session « Production seule » (lib/production/jeton-session.ts) : une
 *    personne sans compte CRM n'ouvre que la rubrique Production.
 * 3. Tout le reste : session du CRM, callback `authorized` de auth.config.ts.
 *
 * matcher exclut :
 *   - /api/auth/*            (handler NextAuth lui-même)
 *   - /api/webhooks/*        (webhooks tiers — Resend, etc. - signature HMAC pour l'auth)
 *   - /api/cron/*            (tâches planifiées Vercel Cron — auth par CRON_SECRET,
 *                             pas de session ; sinon le middleware redirige 307 → /login
 *                             et le cron ne s'exécute JAMAIS)
 *   - /api/mcp, /api/poste/{travail,resultat,accord,session,depot}, /api/crm/*,
 *     /api/fiches-google/chrome (moteur de l'ex-Planner : chacune vérifie sa propre clé)
 *   - /api/calendar/feed/*   (abonnement iCalendar — auth par token dans l'URL)
 *   - /api/contrats/[id]/pdf (PDF de contrat — auth par ?token= de signature dans
 *                             l'URL, pour que le CLIENT sans compte puisse l'ouvrir ;
 *                             la route valide elle-même le token ou la session)
 *   - /api/google/callback   (retour OAuth Google — auth par state signé HMAC)
 *   - /confidentialite       (politique de confidentialité publique — OAuth Google)
 *   - /_next/static          (assets statiques)
 *   - /_next/image           (images optimisées)
 *   - /favicon.ico
 *   - tous les fichiers à extension dans /public (svg, png, ico, etc.)
 */
import NextAuth from "next-auth";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";

import { authConfig } from "@/auth.config";
import {
  cheminDansLeCrm,
  HOTE_PLANNER,
  ORIGINE_CRM,
  ORIGINE_PLANNER,
  serviParLeDomainePlanner,
} from "@/lib/adresses-planner";
import {
  accueilProduction,
  cheminProductionPermis,
  COOKIE_PRODUCTION,
  COOKIES_CRM,
  ENTETE_PRODUCTION,
  fabriquerJetonProduction,
  lireJetonProduction,
  OPTIONS_COOKIE_PRODUCTION,
} from "@/lib/production/jeton-session";

const sessionCrm = NextAuth(authConfig).auth as unknown as (
  requete: NextRequest,
  evenement: NextFetchEvent,
) => Promise<Response>;

export default async function proxy(requete: NextRequest, evenement: NextFetchEvent): Promise<Response> {
  const { pathname, search } = requete.nextUrl;

  if (requete.headers.get("host") === HOTE_PLANNER) {
    if (serviParLeDomainePlanner(pathname)) return NextResponse.next();
    const lecture = requete.method === "GET" || requete.method === "HEAD";
    return NextResponse.redirect(new URL(`${cheminDansLeCrm(pathname)}${search}`, ORIGINE_CRM), lecture ? 307 : 303);
  }

  // Une page de blog porte les scripts du site d'un client : jamais sur l'adresse du CRM.
  if (pathname.startsWith("/blog/")) return NextResponse.redirect(new URL(`${pathname}${search}`, ORIGINE_PLANNER));
  // Pages sans session : le lien de validation porte son jeton, /connexion est la porte des clients.
  if (serviParLeDomainePlanner(pathname) || pathname === "/connexion" || pathname === "/connexion/lien") {
    return NextResponse.next();
  }

  // La session du CRM l'emporte toujours. /login reste ouvert (compte de production désactivé, par exemple).
  if (!COOKIES_CRM.some((nom) => requete.cookies.has(nom)) && pathname !== "/login") {
    const production = await lireJetonProduction(requete.cookies.get(COOKIE_PRODUCTION)?.value);
    if (production) {
      if (!cheminProductionPermis(pathname, production.role)) {
        return pathname.startsWith("/api/")
          ? NextResponse.json({ ok: false, erreur: "Accès refusé." }, { status: 403 })
          : NextResponse.redirect(new URL(accueilProduction(production.role), requete.nextUrl));
      }
      const entetes = new Headers(requete.headers);
      entetes.set(ENTETE_PRODUCTION, "1");
      const reponse = NextResponse.next({ request: { headers: entetes } });
      if (production.aRenouveler) {
        reponse.cookies.set(
          COOKIE_PRODUCTION,
          await fabriquerJetonProduction(production.id, production.role),
          OPTIONS_COOKIE_PRODUCTION,
        );
      }
      return reponse;
    }
    if (pathname === "/planner/espace" || pathname.startsWith("/planner/espace/")) {
      const connexion = new URL("/connexion", requete.nextUrl);
      connexion.searchParams.set("callbackUrl", `${pathname}${search}`);
      return NextResponse.redirect(connexion);
    }
  }
  return sessionCrm(requete, evenement);
}

export const config = {
  matcher: [
    "/((?!api/auth|api/webhooks|api/cron|api/mcp$|api/poste/(?:travail|resultat|accord|session|depot)$|api/crm/|api/fiches-google/chrome$|api/blob|api/calendar/feed|api/contrats/[^/]+/pdf|api/google/callback|api/version|api/portal|espace-client|manifest.webmanifest|sign/|confidentialite|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mjs|js|css|woff|woff2|map|pdf|docx|xlsx|pptx|mp4|mov)$).*)",
  ],
};
