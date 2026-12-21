/**
 * Retour de l'écran d'accord de Meta (contrat, section 17). C'est l'adresse à
 * déclarer dans l'application Meta : `<adresse du Planner>/api/meta/retour`.
 *
 * Vérifie la session, le témoin posé au départ et la page ou le compte ouvert, range
 * l'accord (chiffré) dans le canal, puis renvoie vers la fiche du client d'où la
 * connexion est partie (sinon vers « Connexions »), avec un
 * message court (cookie de 25 secondes : rien de lisible dans l'adresse).
 */
import { NextResponse } from "next/server";

import { COOKIE_ORIGINE_META, destinationRetour, lireOrigineClient } from "@planner/lib/connexions/origine";
import { ErreurMetier, messageErreur } from "@planner/lib/erreurs";
import {
  demandeGroupeeMeta,
  terminerAutorisationMeta,
  terminerToutRelierMeta,
  type BilanToutRelier,
  type ConnexionFaite,
} from "@planner/lib/meta/connexion";
import { COOKIE_RETOUR_META, COOKIE_TEMOIN_META, type RetourMeta } from "@planner/lib/meta/cookies";
import { estEquipe } from "@planner/lib/permissions";
import { acteurPourEcriture } from "@planner/lib/session";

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

function messageUnCanal(fait: ConnexionFaite): RetourMeta {
  const quoi = fait.reseau === "INSTAGRAM" ? `Le compte Instagram « ${fait.compte} »` : `La page « ${fait.compte} »`;
  const accord = fait.reseau === "INSTAGRAM" ? "" : "e";
  const phrases = [
    fait.premiereFois && !fait.gardeFenetre
      ? `${quoi} est connecté${accord} au canal « ${fait.libelle} », « à l'essai » : rien n'est publié tant que tu n'as pas décoché « Essai sans publier » dans la fiche du canal.`
      : fait.premiereFois
        ? `${quoi} est connecté${accord} au canal « ${fait.libelle} ».`
        : `${quoi} est reconnecté${accord} au canal « ${fait.libelle} ».`,
  ];
  if (fait.gardeFenetre)
    phrases.push("Sa fenêtre connectée reste en complément : le Planner publie par Meta, et par la fenêtre quand un réglage que Meta ne propose pas est demandé.");
  if (!fait.commentaires) phrases.push("L'autorisation de commenter n'a pas été accordée : le premier commentaire restera à ajouter à la main.");
  return { ok: true, message: phrases.join(" ") };
}

const pluriel = (n: number, un: string, plusieurs: string) => (n > 1 ? `${n} ${plusieurs}` : `${n} ${un}`);

/** Le bilan de « Tout relier » en trois phrases ; le détail est affiché sous l'encart, sur « Connexions ». */
function messageToutRelier(bilan: BilanToutRelier): RetourMeta {
  const phrases: string[] = [];
  if (bilan.relies.length > 0) {
    phrases.push(
      `${pluriel(bilan.relies.length, "canal relié", "canaux reliés")} à Meta, « à l'essai » : rien n'est publié tant que tu n'as pas décoché « Essai sans publier » dans la fiche de chaque canal.`,
    );
  }
  if (bilan.renouveles.length > 0) phrases.push(`${pluriel(bilan.renouveles.length, "accord renouvelé", "accords renouvelés")}.`);
  if (bilan.nonRelies.length > 0) {
    phrases.push(`${pluriel(bilan.nonRelies.length, "canal n'a pas été relié", "canaux n'ont pas été reliés")} : le détail est juste en dessous.`);
  }
  const fait = bilan.relies.length + bilan.renouveles.length;
  if (fait === 0 && bilan.nonRelies.length === 0) phrases.push("Aucun canal à la main n'était à relier.");
  return {
    ok: fait > 0,
    titre: fait > 0 ? "Canaux reliés à Meta" : "Aucun canal n'a été relié",
    message: phrases.join(" "),
  };
}

export async function GET(requete: Request) {
  const adresse = new URL(requete.url);
  // Jamais pendant un aperçu « Voir comme » : on ne relie pas un réseau au nom d'un autre.
  const acteur = await acteurPourEcriture();
  if (!acteur || !estEquipe(acteur)) return NextResponse.redirect(new URL("/connexion", adresse));

  const recu = {
    code: adresse.searchParams.get("code"),
    etat: adresse.searchParams.get("state"),
    temoin: lireCookie(requete, COOKIE_TEMOIN_META),
    erreur: adresse.searchParams.get("error"),
  };
  let retour: RetourMeta;
  try {
    retour = demandeGroupeeMeta(recu.etat)
      ? messageToutRelier(await terminerToutRelierMeta(acteur, recu))
      : messageUnCanal(await terminerAutorisationMeta(acteur, recu));
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[meta.retour]", erreur);
    retour = { ok: false, message: messageErreur(erreur) };
  }

  const securise = adresse.protocol === "https:";
  const destination = destinationRetour(lireOrigineClient(lireCookie(requete, COOKIE_ORIGINE_META)), "meta");
  const reponse = NextResponse.redirect(new URL(destination.chemin, adresse));
  reponse.cookies.set(COOKIE_RETOUR_META, JSON.stringify(retour), {
    httpOnly: true,
    sameSite: "lax",
    secure: securise,
    path: destination.cheminCookie,
    maxAge: 25,
  });
  // Le témoin et l'origine ne servent qu'une fois.
  reponse.cookies.set(COOKIE_ORIGINE_META, "", { httpOnly: true, sameSite: "lax", secure: securise, path: "/api/meta", maxAge: 0 });
  reponse.cookies.set(COOKIE_TEMOIN_META, "", { httpOnly: true, sameSite: "lax", secure: securise, path: "/api/meta", maxAge: 0 });
  return reponse;
}
