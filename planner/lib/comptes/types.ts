/**
 * Vues et saisies des comptes. Fichier sans dépendance d'exécution : un
 * composant client peut l'importer.
 *
 * Les quatre premières interfaces sont le contrat entre modules (elles sont
 * ré-exportées telles quelles par `@/lib/comptes`).
 */
import type { DroitClient, Role, TypeJeton } from "@myc/planner-prisma";

export interface CompteVue {
  id: string;
  nom: string;
  email: string;
  role: Role;
  actif: boolean;
  /** Collaborateur : accès à tous les clients, ou seulement à `marques`. */
  toutesLesMarques: boolean;
  marques: { id: string; nom: string; droit: DroitClient }[];
  /** ISO 8601, ou null si la personne ne s'est jamais connectée. */
  derniereConnexionLe: string | null;
  /** Invitation envoyée, pas encore utilisée. */
  invitationEnAttente: boolean;
  /** Compte bloqué après trop d'essais de mot de passe. */
  bloque: boolean;
}

export interface ContactVue {
  userId: string;
  nom: string;
  email: string;
  droit: DroitClient;
  actif: boolean;
  derniereConnexionLe: string | null;
  invitationEnAttente: boolean;
  /** Le dernier e-mail envoyé à cette adresse n'est pas parti (refusé, ou seulement simulé). */
  invitationNonPartie: boolean;
}

export interface SaisieMembre {
  nom: string;
  email: string;
  role: "ADMIN" | "COLLABORATEUR";
  toutesLesMarques: boolean;
  /** Clients attribués quand `toutesLesMarques` est faux. */
  marqueIds?: string[];
}

export interface SaisieContact {
  marqueId: string;
  nom: string;
  email: string;
  droit: DroitClient;
}

/** Invitation d'un contact sur plusieurs clients d'un coup (page « Équipe », rôle Client). */
export interface SaisieContactClients {
  nom: string;
  email: string;
  /** Le même droit sur chaque client choisi. */
  droit: DroitClient;
  marqueIds: string[];
}

export interface ContactInvite {
  userId: string;
  nom: string;
  email: string;
  droit: DroitClient;
  /** Clients auxquels le contact vient d'être rattaché. */
  clients: { id: string; nom: string }[];
  /** Clients choisis qu'il suivait déjà : laissés tels quels. */
  dejaSuivis: number;
}

/** Clients suivis par un contact, donnés tous d'un coup (page « Équipe », bouton « Clients »). */
export interface SaisieClientsContact {
  userId: string;
  /** Ce qui n'est pas dans la liste est retiré. */
  clients: { marqueId: string; droit: DroitClient }[];
}

/** Ce qui a changé après `definirClientsContact`. */
export interface BilanClientsContact {
  ajoutes: number;
  retires: number;
  droitsModifies: number;
}

// ───────────────────────── Hors contrat : écrans du module ─────────────────────────

/**
 * Compte tel que l'affiche la page « Équipe » : la vue du contrat, plus ce
 * qu'il faut pour dire si l'invitation a expiré.
 */
export interface CompteEquipe extends CompteVue {
  /** L'invitation en attente n'a plus aucun lien valable : il faut la renvoyer. */
  invitationExpiree: boolean;
  /** Le dernier e-mail envoyé à cette adresse n'est pas parti (refusé, ou seulement simulé). */
  invitationNonPartie: boolean;
}

/** Ce que la page `/connexion/lien` a le droit de savoir d'un lien, sans le consommer. */
export type ApercuJeton =
  | {
      etat: "valable";
      type: TypeJeton;
      /** Nom de la personne qui va se connecter. */
      nom: string;
      role: Role;
      /** Invitation d'un membre de l'équipe : le mot de passe se choisit avant d'entrer. */
      motDePasseAChoisir: boolean;
      /** Le compte n'a encore jamais eu de mot de passe (première activation). */
      premiereActivation: boolean;
    }
  | {
      etat: "refuse";
      motif: "inconnu" | "utilise" | "expire" | "desactive";
      /** Le lien appartenait à un membre de l'équipe (null si le lien est inconnu). */
      equipe: boolean | null;
    };
