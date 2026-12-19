/**
 * Formes renvoyées par les lectures du module « Pilotage » (tableau de bord et
 * réglages). Tout est sérialisable : dates en chaînes ISO UTC, tailles en
 * nombres. Fichier de types seulement : un composant client peut l'importer.
 */
import type { Fournisseur, Reseau, Role, StatutPublication } from "@myc/planner-prisma";

import type { EtatFournisseur, EtatMoteur, PassageVue } from "@planner/lib/moteur";
import type { EtatCombine } from "@planner/lib/publications/etat";
import type { CompteursTableauDeBord } from "@planner/lib/publications/vues";

// ───────────────────────── Tableau de bord ─────────────────────────

export interface MarqueLigne {
  id: string;
  nom: string;
  couleur: string;
  logoUrl: string | null;
}

/** Une publication dans une liste du tableau de bord. */
export interface LignePublication {
  id: string;
  /** Libellé interne, sinon début du texte. */
  nom: string;
  marque: MarqueLigne;
  /** ISO UTC ; null tant qu'aucune date n'est choisie. */
  dateProgrammee: string | null;
  fuseau: string;
  etat: EtatCombine;
  reseaux: Reseau[];
}

/** Publication programmée que le client n'a pas approuvée, en retard ou à moins de 24 heures. */
export interface LigneRetard extends LignePublication {
  /** Vrai : l'heure est passée, rien n'est parti. Faux : l'heure approche. */
  enRetard: boolean;
}

export interface EchecCanal {
  cibleId: string;
  reseau: Reseau;
  canal: string;
  /** Raison en clair, telle que le moteur l'a écrite. */
  raison: string;
}

/** Publication en échec, ou publiée en partie. */
export interface LigneEchec extends LignePublication {
  echecs: EchecCanal[];
  /** Nombre de canaux sur lesquels elle est tout de même partie. */
  nbPubliees: number;
}

/** Publication qui attend un geste (envoi en validation, réponse du client, correction). */
export interface LigneAttente extends LignePublication {
  /** Depuis quand elle attend (ISO UTC). */
  depuis: string | null;
}

/** Un envoi que quelqu'un doit publier à la main sur le réseau. */
export interface LigneManuelle {
  cibleId: string;
  publicationId: string;
  nom: string;
  marque: MarqueLigne;
  reseau: Reseau;
  canal: string;
  dateProgrammee: string | null;
  fuseau: string;
  /** Depuis quand le rappel est parti (ISO UTC). */
  depuis: string;
}

export interface JourAgenda {
  /** Jour dans le fuseau de la marque, « 2026-12-07 ». */
  jour: string;
  publications: LignePublication[];
}

export interface CanalAReconnecter {
  id: string;
  reseau: Reseau;
  libelle: string;
  /** Ce que la dernière vérification a dit, si elle a laissé un message. */
  raison: string | null;
}

export interface GroupeCanaux {
  marque: MarqueLigne;
  canaux: CanalAReconnecter[];
}

/** Liste coupée : `plus` dit s'il en reste au-delà de ce qui est affiché. */
export interface ListeCoupee<T> {
  lignes: T[];
  plus: boolean;
}

/** État du moteur tel que le tableau de bord le montre. */
export type LectureMoteur = { lu: true; etat: EtatMoteur } | { lu: false };

export interface TableauDeBord {
  compteurs: CompteursTableauDeBord;
  /** Publications non approuvées dont l'heure approche (moins de 24 heures), hors retard. */
  nbBientotEnRetard: number;
  retards: ListeCoupee<LigneRetard>;
  echecs: ListeCoupee<LigneEchec>;
  modifsDemandees: ListeCoupee<LigneAttente>;
  aEnvoyer: ListeCoupee<LigneAttente>;
  enAttente: ListeCoupee<LigneAttente>;
  aPublierALaMain: ListeCoupee<LigneManuelle>;
  agenda: { jours: JourAgenda[]; plus: boolean };
  canauxAReconnecter: GroupeCanaux[];
  /** Pour la liste de démarrage. */
  demarrage: { nbClients: number; nbCanaux: number; nbPublications: number };
  moteur: LectureMoteur;
}

// ───────────────────────── Réglages ─────────────────────────

/** Résultat d'une lecture du moteur, qui peut ne pas être encore branché. */
export type Lecture<T> = { ok: true; valeur: T } | { ok: false };

export interface EtatDesMoteurs {
  fournisseurs: Lecture<EtatFournisseur[]>;
  passages: Lecture<PassageVue[]>;
  moteur: Lecture<EtatMoteur>;
}

export interface LigneEmail {
  id: string;
  /** ISO UTC. */
  quand: string;
  destinataire: string;
  sujet: string;
  /** « simule » : écrit dans le journal sans partir ; « envoye » ; « echec ». */
  issue: "simule" | "envoye" | "echec";
  erreur: string | null;
}

export interface PageEmails {
  emails: LigneEmail[];
  total: number;
  page: number;
  parPage: number;
  nbPages: number;
}

export interface LienEmail {
  libelle: string;
  url: string;
}

export interface ApercuEmail extends LigneEmail {
  /** Document prêt pour un cadre isolé (scripts retirés, liens inertes). */
  html: string;
  liens: LienEmail[];
}

export interface LigneActivite {
  /** Clé unique dans la liste. */
  cle: string;
  /** ISO UTC. */
  quand: string;
  qui: string;
  quoi: string;
  /** Complément lisible (réseau concerné, moyen de connexion…). */
  precision: string | null;
  marque: { id: string; nom: string } | null;
  /** La publication concernée, si elle existe encore. */
  publication: { id: string; nom: string } | null;
}

export interface PageActivite {
  lignes: LigneActivite[];
  /** Curseur de la page suivante (plus ancienne), ou null à la fin. */
  suite: string | null;
}

export interface FiltresActivite {
  marqueId?: string | null;
  /** Identifiant d'un compte, ou « moteur » pour les gestes automatiques. */
  personne?: string | null;
  curseur?: string | null;
  parPage?: number;
}

export interface ChoixFiltresActivite {
  marques: { id: string; nom: string; archive: boolean }[];
  personnes: { id: string; nom: string; role: Role; actif: boolean }[];
}

export interface ChiffresDonnees {
  clients: { actifs: number; archives: number };
  canaux: {
    total: number;
    aReconnecter: number;
    parMoteur: { fournisseur: Fournisseur; nombre: number }[];
  };
  publications: { total: number; parStatut: { statut: StatutPublication; nombre: number }[] };
  medias: { total: number; tailleOctets: number };
  comptes: { equipe: number; contacts: number };
  emails: number;
}
