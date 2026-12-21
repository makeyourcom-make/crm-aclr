/**
 * Départ de la connexion officielle Meta (contrat, section 17) :
 * `/api/meta/connexion?canal=<id>` (un canal) ou `?tous=1` (« Tout relier »)
 * renvoie vers l'écran d'accord de Meta.
 *
 * Réservé à l'équipe (la session est vérifiée ici, en plus du proxy). Un témoin
 * est posé en cookie : au retour, il prouve que la demande vient de ce navigateur.
 */
import { NextResponse } from "next/server";

import { COOKIE_ORIGINE_META, destinationRetour, lireOrigineClient } from "@planner/lib/connexions/origine";
import { ErreurMetier, messageErreur } from "@planner/lib/erreurs";
import { preparerAutorisationMeta, preparerToutRelierMeta } from "@planner/lib/meta/connexion";
import { COOKIE_RETOUR_META, COOKIE_TEMOIN_META } from "@planner/lib/meta/cookies";
import { estEquipe } from "@planner/lib/permissions";
import { acteurPourEcriture } from "@planner/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(requete: Request) {
  const adresse = new URL(requete.url);
  // Jamais pendant un aperçu « Voir comme » : on ne relie pas un réseau au nom d'un autre.
  const acteur = await acteurPourEcriture();
  if (!acteur || !estEquipe(acteur)) return NextResponse.redirect(new URL("/connexion", adresse));

  const securise = adresse.protocol === "https:";
  // Lancée depuis la fiche d'un client (`&client=<id>`), la connexion y revient ; sinon, sur « Connexions ».
  const origine = lireOrigineClient(adresse.searchParams.get("client"));
  const temoinOrigine = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: securise,
    path: "/api/meta",
    maxAge: origine ? 600 : 0,
  };
  try {
    // `?tous=1` : un seul accord pour tous les canaux encore à la main (« Tout relier »).
    const { adresse: versMeta, temoin } =
      adresse.searchParams.get("tous") === "1"
        ? // `&stats=1` : le même accord, avec en plus la lecture des vues et de la portée (écran « Statistiques »).
          await preparerToutRelierMeta(acteur, new Date(), { statistiques: adresse.searchParams.get("stats") === "1" })
        : await preparerAutorisationMeta(acteur, adresse.searchParams.get("canal") ?? "");
    const reponse = NextResponse.redirect(versMeta);
    reponse.cookies.set(COOKIE_TEMOIN_META, temoin, {
      httpOnly: true,
      sameSite: "lax",
      secure: securise,
      path: "/api/meta",
      maxAge: 600,
    });
    reponse.cookies.set(COOKIE_ORIGINE_META, origine ?? "", temoinOrigine);
    return reponse;
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[meta.connexion]", erreur);
    const destination = destinationRetour(origine, "meta");
    const reponse = NextResponse.redirect(new URL(destination.chemin, adresse));
    reponse.cookies.set(COOKIE_RETOUR_META, JSON.stringify({ ok: false, message: messageErreur(erreur) }), {
      httpOnly: true,
      sameSite: "lax",
      secure: securise,
      path: destination.cheminCookie,
      maxAge: 25,
    });
    return reponse;
  }
}
