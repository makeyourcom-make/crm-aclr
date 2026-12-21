/**
 * Ce que le client voit d'une activité (avis, commentaire, nouvel abonné) dans
 * « Mon activité ». Fonctions pures, testées : ni nom de l'équipe, ni message
 * technique du robot ne sortent d'ici.
 */

/** Où en est une ligne : une question à trancher, un geste prévu, un geste manqué, ou plus rien à faire. */
export type EtatActivite = "question" | "attente" | "incident" | "ignoree" | "faite" | "info";

export interface ActiviteBrute {
  type: "COMMENTAIRE" | "ABONNE";
  aAimer: boolean;
  aimeLe: string | null;
  reponse: string | null;
  reponduLe: string | null;
  aSuivre: boolean;
  suiviLe: string | null;
  incident: string | null;
  classeeLe: string | null;
}

/** Un geste demandé et pas encore fait. */
export function gestePrevu(a: ActiviteBrute): boolean {
  return a.type === "COMMENTAIRE" ? (Boolean(a.reponse) && !a.reponduLe) || (a.aAimer && !a.aimeLe) : a.aSuivre && !a.suiviLe;
}

export function etatActivite(a: ActiviteBrute, suiviPossible: boolean): EtatActivite {
  if (a.type === "COMMENTAIRE" ? a.reponduLe : a.suiviLe) return "faite";
  if (a.type === "ABONNE" && !suiviPossible) return "info";
  if (a.classeeLe) return "ignoree";
  if (a.incident) return "incident";
  return gestePrevu(a) ? "attente" : "question";
}

/** Le message du robot, dit simplement au client. */
export function incidentPourClient(incident: string): { texte: string; reessayer: boolean } {
  if (/peut-être/i.test(incident)) {
    return { texte: "Votre réponse est peut-être déjà en ligne. Regardez l'avis sur Google avant de réessayer.", reessayer: true };
  }
  if (/introuvable|trop ancien/i.test(incident)) {
    return { texte: "Ce compte n'a pas été retrouvé parmi vos abonnés récents : l'abonnement en retour n'a pas pu se faire.", reessayer: false };
  }
  return { texte: "Ce geste n'a pas pu être confirmé. Vous pouvez réessayer.", reessayer: true };
}

/** Même suffixe que dans `planner/lib/fait` : une réponse du client n'est pas comptée comme notre travail. */
const SUFFIXE_CLIENT = " (client)";

/** Signature gardée avec le geste : l'équipe voit que c'est le client qui a répondu. */
export function signatureClient(nom: string | null | undefined): string {
  const propre = (nom ?? "").replace(/\s+/g, " ").trim().slice(0, 70);
  return `${propre || "Espace client"}${SUFFIXE_CLIENT}`;
}
