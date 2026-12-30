/**
 * Les personnes d'un espace client : plusieurs peuvent ouvrir le même espace,
 * chacune avec son adresse et son mot de passe. Fonctions pures, testées.
 */

/** Où en est une personne : préparée sans mail envoyé, invitée, connectable, ou coupée. */
export type EtatPersonne = "a_inviter" | "invitee" | "active" | "desactivee";

export interface PersonneEspace {
  id: string;
  nom: string | null;
  email: string;
  etat: EtatPersonne;
  /** Date (ISO) de sa dernière connexion. */
  derniereConnexion: string | null;
  /** La société où son accès est rangé, quand l'espace en réunit plusieurs. */
  societe: string | null;
  /** Comptes de la Production qu'elle voit ; vide = tous. */
  marqueIds: string[];
}

export function etatPersonne(a: { isActive: boolean; passwordHash: string | null; inviteTokenHash: string | null }): EtatPersonne {
  if (!a.isActive) return "desactivee";
  if (a.passwordHash) return "active";
  return a.inviteTokenHash ? "invitee" : "a_inviter";
}

/** L'accès le plus avancé décide de l'état de l'espace entier. */
export function etatEspace(etats: EtatPersonne[]): "ouvert" | "invite" | "desactive" | "aucun" {
  if (etats.includes("active")) return "ouvert";
  if (etats.includes("invitee")) return "invite";
  if (etats.includes("a_inviter") || etats.length === 0) return "aucun";
  return "desactive";
}

export type SaisiePersonne = { ok: true; nom: string; email: string } | { ok: false; erreur: string };

export function lirePersonne(nomBrut: unknown, emailBrut: unknown): SaisiePersonne {
  const nom = String(nomBrut ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const email = String(emailBrut ?? "").trim().toLowerCase();
  if (nom.length < 2) return { ok: false, erreur: "Écris le nom de la personne." };
  if (email.length > 200 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;.]{2,}$/.test(email)) {
    return { ok: false, erreur: "Cette adresse e-mail n'est pas valable." };
  }
  return { ok: true, nom, email };
}
