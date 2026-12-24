/**
 * Départ de la connexion officielle d'une chaîne YouTube (contrat, section 15) :
 * `/api/google/connexion?canal=<id>` renvoie vers l'écran d'accord de Google.
 *
 * Ouvert à l'équipe et, depuis son espace (`&espace=<id de la marque>`), à un
 * contact du client qui a le droit de valider : c'est `preparerAutorisation` qui
 * vérifie le droit sur le canal. Un témoin est posé en cookie : au retour, il
 * prouve que la demande vient de ce navigateur.
 *
 * Avec `&pour=recherche`, la même route relie un canal « site web » à Google
 * Search Console, en lecture seule (contrat, section 23). Avec `&pour=ads`, un
 * administrateur donne l'accord Google Ads de l'agence (section 32) ; avec
 * `&pour=analytics`, l'accord Google Analytics (section 88).
 */
import { NextResponse } from "next/server";

import { preparerAccordAnalytics } from "@planner/lib/analytics";
import {
  COOKIE_ORIGINE_GOOGLE,
  destinationRetour,
  ecrireOrigine,
  lireOrigineClient,
  type Origine,
} from "@planner/lib/connexions/origine";
import { ErreurMetier, messageErreur } from "@planner/lib/erreurs";
import { preparerAccordAds } from "@planner/lib/google-ads/connexion";
import { COOKIE_RETOUR_YOUTUBE, COOKIE_TEMOIN_GOOGLE } from "@planner/lib/google/cookies";
import { estEquipe } from "@planner/lib/permissions";
import { acteurPourEcriture } from "@planner/lib/session";
import { preparerAccordRecherche } from "@planner/lib/recherche/connexion";
import { preparerAutorisation } from "@planner/lib/youtube/connexion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(requete: Request) {
  const adresse = new URL(requete.url);
  // Jamais pendant un aperçu « Voir comme » : on ne relie pas un réseau au nom d'un autre.
  const acteur = await acteurPourEcriture();
  if (!acteur) return NextResponse.redirect(new URL("/connexion", adresse));
  const equipe = estEquipe(acteur);

  const securise = adresse.protocol === "https:";
  // Équipe : lancée depuis la fiche d'un client (`&client=<id>`), la connexion y revient ; sinon, sur « Connexions ».
  // Contact du client : elle revient toujours dans son espace.
  const lieu = equipe ? "fiche" : "espace";
  const id = lireOrigineClient(adresse.searchParams.get(equipe ? "client" : "espace"));
  const origine: Origine | null = id ? { lieu, id } : null;
  const temoinOrigine = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: securise,
    path: "/api/google",
    maxAge: origine ? 600 : 0,
  };
  try {
    // `&pour=recherche` : relier un site à Search Console (lecture seule, équipe seulement ; contrat, section 23).
    const canalId = adresse.searchParams.get("canal") ?? "";
    const pour = adresse.searchParams.get("pour");
    const { adresse: versGoogle, temoin } =
      pour === "ads"
        ? await preparerAccordAds(acteur)
        : pour === "analytics"
          ? await preparerAccordAnalytics(acteur)
        : pour === "recherche"
          ? await preparerAccordRecherche(acteur, canalId)
          : await preparerAutorisation(acteur, canalId);
    const reponse = NextResponse.redirect(versGoogle);
    reponse.cookies.set(COOKIE_TEMOIN_GOOGLE, temoin, {
      httpOnly: true,
      sameSite: "lax",
      secure: securise,
      path: "/api/google",
      maxAge: 600,
    });
    reponse.cookies.set(COOKIE_ORIGINE_GOOGLE, ecrireOrigine(origine), temoinOrigine);
    return reponse;
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[google.connexion]", erreur);
    const destination = destinationRetour(origine, "youtube", !equipe);
    const reponse = NextResponse.redirect(new URL(destination.chemin, adresse));
    reponse.cookies.set(COOKIE_RETOUR_YOUTUBE, JSON.stringify({ ok: false, message: messageErreur(erreur) }), {
      httpOnly: true,
      sameSite: "lax",
      secure: securise,
      path: destination.cheminCookie,
      maxAge: 25,
    });
    return reponse;
  }
}
