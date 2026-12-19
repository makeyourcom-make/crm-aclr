/**
 * Chiffres Google Ads d'un client pour sa fiche (contrat, section 32) : 30 derniers
 * jours, sans l'annonce ni les recherches. `?neuf=1` (bouton « Synchroniser ») relit
 * Google sans passer par le quart d'heure de mémoire. Réservé à l'équipe.
 */
import { NextResponse, type NextRequest } from "next/server";

import { ErreurMetier, messageErreur } from "@planner/lib/erreurs";
import { chargerAds, oublierLecturesAds } from "@planner/lib/google-ads/lecture";
import { estEquipe, exigerAccesMarque } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";
import { lireCriteresStats } from "@planner/lib/statistiques/criteres";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SANS_CACHE = { "cache-control": "private, no-store" };

export async function GET(requete: NextRequest) {
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) {
    return NextResponse.json({ erreur: await messageSansSession() }, { status: 401, headers: SANS_CACHE });
  }
  try {
    const marque = await exigerAccesMarque(acteur, requete.nextUrl.searchParams.get("client") ?? "", "lecture");
    if (requete.nextUrl.searchParams.get("neuf") === "1") oublierLecturesAds();
    const ads = await chargerAds(acteur, { ...lireCriteresStats({}), marqueId: marque.id }, new Date(), { detail: false });
    return NextResponse.json({ ads }, { headers: SANS_CACHE });
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[fiche client : google ads]", erreur);
    return NextResponse.json({ erreur: messageErreur(erreur) }, { status: 500, headers: SANS_CACHE });
  }
}
