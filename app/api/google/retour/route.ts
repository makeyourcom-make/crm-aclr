/**
 * Retour de l'écran d'accord de Google (contrat, section 15). C'est l'adresse à
 * déclarer dans Google Cloud : `<adresse du Planner>/api/google/retour`.
 *
 * Vérifie la session, le témoin posé au départ et la chaîne autorisée, range
 * l'accord (chiffré) dans le canal, puis renvoie vers la fiche du client d'où la
 * connexion est partie (sinon vers « Connexions »), ou vers l'espace du client
 * quand c'est lui qui a connecté sa chaîne, avec un
 * message court (cookie de 25 secondes : rien de lisible dans l'adresse).
 */
import { NextResponse } from "next/server";

import { estRetourAnalytics, terminerAccordAnalytics } from "@planner/lib/analytics";
import { COOKIE_ORIGINE_GOOGLE, destinationRetour, lireOrigine } from "@planner/lib/connexions/origine";
import { ErreurMetier, messageErreur } from "@planner/lib/erreurs";
import { estRetourAds, terminerAccordAds } from "@planner/lib/google-ads/connexion";
import { COOKIE_RETOUR_YOUTUBE, COOKIE_TEMOIN_GOOGLE } from "@planner/lib/google/cookies";
import { estEquipe } from "@planner/lib/permissions";
import { acteurPourEcriture } from "@planner/lib/session";
import { estRetourRecherche, terminerAccordRecherche } from "@planner/lib/recherche/connexion";
import { terminerAutorisation } from "@planner/lib/youtube/connexion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function lireCookie(requete: Request, nom: string): string | null {
  const entete = requete.headers.get("cookie") ?? "";
  for (const morceau of entete.split(";")) {
    const [cle, ...valeur] = morceau.trim().split("=");
    if (cle === nom) return decodeURIComponent(valeur.join("="));
  }
  return null;
}

export async function GET(requete: Request) {
  const adresse = new URL(requete.url);
  // Jamais pendant un aperçu « Voir comme » : on ne relie pas un réseau au nom d'un autre.
  const acteur = await acteurPourEcriture();
  if (!acteur) return NextResponse.redirect(new URL("/connexion", adresse));
  const equipe = estEquipe(acteur);

  let retour: { ok: boolean; message: string; titre?: string };
  const pourRecherche = estRetourRecherche(adresse.searchParams.get("state"));
  if (estRetourAds(adresse.searchParams.get("state"))) {
    // Accord Google Ads de l'agence (contrat, section 32) : même adresse de retour que YouTube.
    try {
      const fait = await terminerAccordAds(acteur, {
        code: adresse.searchParams.get("code"),
        etat: adresse.searchParams.get("state"),
        temoin: lireCookie(requete, COOKIE_TEMOIN_GOOGLE),
        erreur: adresse.searchParams.get("error"),
      });
      retour = fait.probleme
        ? { ok: false, titre: "Accord Google Ads gardé, mais les comptes ne sont pas encore lisibles", message: fait.probleme }
        : {
            ok: true,
            titre: "Google Ads est relié",
            message:
              fait.comptes === 0
                ? "L'accord est donné, mais ce compte Google ne voit aucun compte Google Ads de client. Redonne l'accord avec le compte qui gère les campagnes."
                : `${fait.comptes} compte${fait.comptes > 1 ? "s" : ""} Google Ads visible${fait.comptes > 1 ? "s" : ""}. Choisis maintenant celui de ce client, sous « Google Ads ».`,
          };
    } catch (erreur) {
      if (!(erreur instanceof ErreurMetier)) console.error("[google.retour.ads]", erreur);
      retour = { ok: false, titre: "Google Ads n'est pas relié", message: messageErreur(erreur) };
    }
  } else if (estRetourAnalytics(adresse.searchParams.get("state"))) {
    // Accord Google Analytics de l'agence (contrat, section 88).
    try {
      const fait = await terminerAccordAnalytics(acteur, {
        code: adresse.searchParams.get("code"),
        etat: adresse.searchParams.get("state"),
        temoin: lireCookie(requete, COOKIE_TEMOIN_GOOGLE),
        erreur: adresse.searchParams.get("error"),
      });
      retour = fait.probleme
        ? { ok: false, titre: "Accord Google Analytics gardé, mais les chiffres ne sont pas encore lisibles", message: fait.probleme }
        : { ok: true, titre: "Google Analytics est relié", message: `${fait.sites} site${fait.sites > 1 ? "s" : ""} visible${fait.sites > 1 ? "s" : ""} dans ce compte. Chaque client est reconnu tout seul, à la prochaine analyse de son site.` };
    } catch (erreur) {
      if (!(erreur instanceof ErreurMetier)) console.error("[google.retour.analytics]", erreur);
      retour = { ok: false, titre: "Google Analytics n'est pas relié", message: messageErreur(erreur) };
    }
  } else if (pourRecherche) {
    // Liaison d'un site à Search Console (contrat, section 23) : même adresse de retour que YouTube.
    try {
      const fait = await terminerAccordRecherche(acteur, {
        code: adresse.searchParams.get("code"),
        etat: adresse.searchParams.get("state"),
        temoin: lireCookie(requete, COOKIE_TEMOIN_GOOGLE),
        erreur: adresse.searchParams.get("error"),
      });
      retour = {
        ok: true,
        titre: "Site relié à Search Console",
        message:
          `Le site « ${fait.libelle} » est relié à sa propriété Search Console « ${fait.propriete} ». Ses chiffres de recherche sont lus chez Google : ils sont dans « Statistiques ».` +
          (fait.autres.length > 0
            ? ` Le même compte Google suit aussi ${fait.autres.length} autre${fait.autres.length > 1 ? "s" : ""} site${fait.autres.length > 1 ? "s" : ""} de tes clients : ${fait.autres.length > 1 ? "ils sont reliés" : "il est relié"} aussi (${fait.autres.join(", ")}).`
            : ""),
      };
    } catch (erreur) {
      if (!(erreur instanceof ErreurMetier)) console.error("[google.retour.recherche]", erreur);
      retour = { ok: false, titre: "Le site n'est pas relié à Search Console", message: messageErreur(erreur) };
    }
  } else
  try {
    const fait = await terminerAutorisation(acteur, {
      code: adresse.searchParams.get("code"),
      etat: adresse.searchParams.get("state"),
      temoin: lireCookie(requete, COOKIE_TEMOIN_GOOGLE),
      erreur: adresse.searchParams.get("error"),
    });
    retour = {
      ok: true,
      message: !equipe
        ? `Votre chaîne YouTube « ${fait.chaine} » est connectée. Merci : vous n'avez rien d'autre à faire.`
        : fait.essaiEnPrive
        ? `La chaîne « ${fait.chaine} » est connectée au canal « ${fait.libelle} », en « essai en privé » : les vidéos y arriveront en privé. Quand un essai t'a convaincu, décoche « Essai en privé sur cette chaîne » dans la fiche du canal.`
        : `La chaîne « ${fait.chaine} » est reconnectée au canal « ${fait.libelle} ».`,
    };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[google.retour]", erreur);
    retour = { ok: false, message: messageErreur(erreur) };
  }

  const securise = adresse.protocol === "https:";
  const destination = destinationRetour(lireOrigine(lireCookie(requete, COOKIE_ORIGINE_GOOGLE)), "youtube", !equipe);
  const reponse = NextResponse.redirect(new URL(destination.chemin, adresse));
  reponse.cookies.set(COOKIE_RETOUR_YOUTUBE, JSON.stringify(retour), {
    httpOnly: true,
    sameSite: "lax",
    secure: securise,
    path: destination.cheminCookie,
    maxAge: 25,
  });
  // Le témoin et l'origine ne servent qu'une fois.
  reponse.cookies.set(COOKIE_ORIGINE_GOOGLE, "", { httpOnly: true, sameSite: "lax", secure: securise, path: "/api/google", maxAge: 0 });
  reponse.cookies.set(COOKIE_TEMOIN_GOOGLE, "", { httpOnly: true, sameSite: "lax", secure: securise, path: "/api/google", maxAge: 0 });
  return reponse;
}
