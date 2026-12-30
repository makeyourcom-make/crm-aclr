/**
 * « Mon activité » (espace client) : avis, commentaires et nouveaux abonnés du
 * client, et les gestes qu'il demande. Mêmes données et mêmes gestes que l'écran
 * « Activité » de l'équipe : ce que l'un traite, l'autre le voit traité.
 *
 * Cloisonnement : les comptes viennent TOUJOURS des marques reliées à
 * l'entreprise de la session. Une activité d'un autre client est « introuvable »,
 * en lecture comme en écriture.
 */
import "server-only";

import { comptesSuivis, demanderGeste, listerActivitesParColonne, type Geste } from "@planner/lib/activites";
import { avecReponsesProposees } from "@planner/lib/activites/reponses-avis";
import {
  etoilesAvis,
  familleActivite,
  recommandationFacebook,
  reponseMax,
  suiviHorsFenetre,
  type ActiviteVue,
  type CompteSuivi,
  type FamilleActivite,
} from "@planner/lib/activites/regles";
import { LIBELLE_LIEN_CRM } from "@planner/lib/crm/espace";
import { prisma } from "@planner/lib/db";
import { RESEAUX } from "@planner/lib/reseaux";

import { etatActivite, gestePrevu, incidentPourClient, signatureClient, type EtatActivite } from "@/lib/portal-activites-vue";
import type { PerimetreClient } from "@/lib/portal-groupe-regles";
import { acteurSysteme, marquesDuClient, type MarqueClient } from "@/lib/portal-statistiques";

export interface ActiviteClient {
  id: string;
  famille: FamilleActivite;
  reseau: CompteSuivi["reseau"];
  reseauNom: string;
  marque: string;
  auteur: string;
  auteurUrl: string | null;
  texte: string | null;
  etoiles: number | null;
  recommande: "oui" | "non" | null;
  /** Adresse du commentaire sur le réseau, ou début de la publication commentée. */
  lien: string | null;
  sous: string | null;
  vueLe: string;
  etat: EtatActivite;
  aime: boolean;
  repondu: boolean;
  suivi: boolean;
  reponse: string | null;
  /** Avis Google : le texte préparé par l'agence, que le client valide ou modifie. */
  reponseProposee: string | null;
  incident: { texte: string; reessayer: boolean } | null;
  aimable: boolean;
  /** Le compte peut envoyer des gestes en ce moment. */
  actif: boolean;
  /** TikTok : l'abonnement en retour se fait dans l'application, depuis le profil. */
  suivreALaMain: boolean;
  reponseMax: number;
}

export interface ActivitesClient {
  marques: MarqueClient[];
  activites: ActiviteClient[];
  /** Comptes d'où rien ne peut partir pour l'instant (accord à redonner, essai). */
  enPause: string[];
}

/** Un accès coupé par l'équipe (lien « Espace client (CRM) » révoqué) coupe aussi l'activité. */
export async function marquesOuvertes(entreprises: PerimetreClient[]): Promise<MarqueClient[]> {
  const marques = await marquesDuClient(entreprises);
  if (marques.length === 0) return [];
  const liens = await prisma.lienPartage.findMany({
    where: { marqueId: { in: marques.map((m) => m.id) }, libelle: LIBELLE_LIEN_CRM },
    orderBy: { createdAt: "desc" },
    select: { marqueId: true, revoqueLe: true },
  });
  return marques.filter((m) => !liens.find((l) => l.marqueId === m.id)?.revoqueLe);
}

const peutAgir = (compte: Pick<CompteSuivi, "pret" | "aBlanc">) => compte.pret && !compte.aBlanc;

function versClient(a: ActiviteVue, compte: CompteSuivi): ActiviteClient {
  const commentaire = a.type === "COMMENTAIRE";
  const recommande = compte.reseau === "FACEBOOK" ? recommandationFacebook(a.publication) : null;
  const etoiles = compte.reseau === "GBP" ? etoilesAvis(a.publication) : null;
  const avis = recommande !== null || compte.reseau === "GBP";
  const lien = commentaire && a.publication?.startsWith("https://") ? a.publication : null;
  const suivreALaMain = !commentaire && suiviHorsFenetre(compte.reseau) !== null;
  const etat = etatActivite(a, compte.sansSuiviEnRetour === null || suivreALaMain);
  return {
    id: a.id,
    famille: familleActivite(a, compte.reseau),
    reseau: compte.reseau,
    reseauNom: compte.reseau === "GBP" ? "Google" : RESEAUX[compte.reseau].libelle,
    marque: compte.marque,
    auteur: a.auteur,
    auteurUrl: a.auteurUrl?.startsWith("https://") ? a.auteurUrl : null,
    texte: a.texte,
    etoiles,
    recommande,
    lien,
    sous: commentaire && !lien && !avis && a.publication ? a.publication.slice(0, 70) : null,
    vueLe: a.vueLe,
    etat,
    aime: a.aimeLe !== null,
    repondu: a.reponduLe !== null,
    suivi: a.suiviLe !== null,
    reponse: a.reponse,
    reponseProposee: etat === "question" ? (a.reponseProposee ?? null) : null,
    incident: etat === "incident" && a.incident ? incidentPourClient(a.incident) : null,
    aimable: commentaire && !avis && compte.sansAime === null,
    actif: peutAgir(compte),
    suivreALaMain,
    reponseMax: reponseMax(compte.reseau),
  };
}

export async function chargerActivitesClient(
  entreprises: PerimetreClient[],
  filtres: { marqueId: string | null; vue: "a_traiter" | "tout" },
): Promise<ActivitesClient> {
  const marques = await marquesOuvertes(entreprises);
  // Une adresse tapée à la main ne peut mener qu'à une marque de CE client.
  const choisies = marques.some((m) => m.id === filtres.marqueId) ? marques.filter((m) => m.id === filtres.marqueId) : marques;
  if (choisies.length === 0) return { marques, activites: [], enPause: [] };
  const acteur = await acteurSysteme();
  const lus = await Promise.all(
    choisies.map(async (m) => {
      const [comptes, activites] = await Promise.all([
        comptesSuivis(acteur, m.id),
        listerActivitesParColonne(acteur, { marqueId: m.id, vue: filtres.vue }).then(avecReponsesProposees),
      ]);
      return { comptes, activites };
    }),
  );
  const comptes = new Map(lus.flatMap((l) => l.comptes).map((c) => [c.canalId, c]));
  const activites = lus
    .flatMap((l) => l.activites)
    .flatMap((a) => {
      const compte = comptes.get(a.canalId);
      return compte ? [versClient(a, compte)] : [];
    })
    .filter((a) => filtres.vue === "tout" || a.etat !== "info")
    // Ce qui n'attend plus que son accord passe devant.
    .sort((a, b) => Number(b.reponseProposee !== null) - Number(a.reponseProposee !== null) || b.vueLe.localeCompare(a.vueLe));
  const enPause = [...comptes.values()]
    .filter((c) => !peutAgir(c))
    .map((c) => `${c.reseau === "GBP" ? "Google" : RESEAUX[c.reseau].libelle}${marques.length > 1 ? ` (${c.marque})` : ""}`);
  return { marques, activites, enPause: [...new Set(enPause)] };
}

export type GesteClient =
  | { type: "repondre"; texte: string }
  | { type: "aimer" }
  | { type: "suivre" }
  | { type: "ignorer" }
  | { type: "remettre" }
  | { type: "annuler" }
  | { type: "reessayer" };

type Resultat = { ok: true } | { ok: false; erreur: string };
const refus = (erreur: string): Resultat => ({ ok: false, erreur });

export async function gesteActiviteClient(entreprises: PerimetreClient[], nom: string | null, activiteId: string, geste: GesteClient): Promise<Resultat> {
  const marques = await marquesOuvertes(entreprises);
  const ligne = await prisma.activite.findFirst({
    where: { id: activiteId, canal: { actif: true, marqueId: { in: marques.map((m) => m.id) } } },
    include: { canal: { select: { marqueId: true, reseau: true } } },
  });
  if (!ligne) return refus("Cette activité est introuvable.");

  const acteur = await acteurSysteme();
  const compte = (await comptesSuivis(acteur, ligne.canal.marqueId)).find((c) => c.canalId === ligne.canalId);
  if (!compte) return refus("Cette activité est introuvable.");
  const date = (d: Date | null) => (d ? d.toISOString() : null);
  const actuelle = {
    ...ligne,
    aimeLe: date(ligne.aimeLe),
    reponduLe: date(ligne.reponduLe),
    suiviLe: date(ligne.suiviLe),
    classeeLe: date(ligne.classeeLe),
  };
  const commentaire = ligne.type === "COMMENTAIRE";

  // La page du client peut dater : l'équipe ou le robot ont pu s'en occuper entre-temps.
  if (commentaire ? ligne.reponduLe : ligne.suiviLe) return refus("C'est déjà fait. Actualisez la page pour le voir.");
  const prevu = gestePrevu(actuelle) && !ligne.incident;
  if (prevu && geste.type !== "annuler") return refus("Un geste est déjà prévu ici. Annulez-le d'abord.");

  if (["repondre", "aimer", "suivre", "reessayer"].includes(geste.type) && !peutAgir(compte)) {
    return refus("Rien ne peut partir de ce compte pour le moment : notre équipe s'en occupe.");
  }

  const aimable = commentaire && compte.sansAime === null && recommandationFacebook(ligne.publication) === null;
  let demande: Geste;
  switch (geste.type) {
    case "repondre": {
      if (!commentaire) return refus("On ne répond qu'à un avis ou à un commentaire.");
      const texte = geste.texte.trim();
      if (!texte) return refus("Écrivez votre réponse.");
      const maximum = reponseMax(ligne.canal.reseau);
      if (texte.length > maximum) return refus(`Votre réponse est trop longue : ${maximum} caractères au plus.`);
      demande = { reponse: texte, premiere: true, classer: false, ...(aimable && !ligne.aimeLe ? { aimer: true } : {}) };
      break;
    }
    case "aimer":
      if (!aimable) return refus("Le J'aime n'est pas possible ici.");
      demande = { aimer: true, classer: false };
      break;
    case "suivre":
      if (commentaire || compte.sansSuiviEnRetour) return refus("L'abonnement en retour n'est pas possible ici.");
      demande = { suivre: true, classer: false };
      break;
    case "ignorer":
      demande = { classer: true };
      break;
    case "remettre":
      demande = { classer: false };
      break;
    case "annuler":
      demande = commentaire ? { reponse: null, ...(ligne.aAimer && !ligne.aimeLe ? { aimer: false } : {}) } : { suivre: false };
      break;
    case "reessayer":
      if (ligne.incident && !incidentPourClient(ligne.incident).reessayer) return refus("Ce geste ne peut pas être refait.");
      demande = { reessayer: true };
      break;
  }
  await demanderGeste({ ...acteur, nom: signatureClient(nom) }, ligne.id, demande);
  return { ok: true };
}
