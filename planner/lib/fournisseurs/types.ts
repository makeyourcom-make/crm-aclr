/**
 * Fournisseurs de publication : contrat commun (contrat, section 6).
 *
 * Un fournisseur est ce qui met réellement une cible en ligne : une personne
 * prévenue par e-mail (MANUEL), rien du tout (SIMULATION), une fenêtre connectée
 * (NAVIGATEUR), la connexion officielle YouTube (YOUTUBE) ou Meta (META), ou, autrefois, Metricool.
 * Le moteur (lib/moteur) ne connaît que cette interface.
 *
 * Fichier pur : types et classe d'erreur, sans accès à la base.
 */
import type { FormatCible, Fournisseur, Reseau, TypeMedia } from "@myc/planner-prisma";

import type { ModePublication } from "@planner/lib/mode";
import type { OptionsCible } from "@planner/lib/reseaux";

/** Un média d'une publication, avec une adresse complète (http ou https). */
export interface MediaCible {
  id: string;
  nom: string;
  type: TypeMedia;
  mime: string;
  /** Adresse complète du fichier. Une adresse locale reste locale : c'est au fournisseur de la refuser. */
  url: string;
  largeur: number | null;
  hauteur: number | null;
  dureeSecondes: number | null;
}

/** Tout ce qu'un fournisseur a besoin de savoir pour publier, suivre ou retirer une cible. */
export interface ContexteCible {
  /** Mode de publication du passage (garde-fou global). */
  mode: ModePublication;
  /** Instant du passage. */
  maintenant: Date;
  cible: {
    id: string;
    format: FormatCible;
    /** Titre propre au canal (vidéo YouTube, article, événement). */
    titre: string | null;
    options: OptionsCible;
    /** Numéro de l'essai en cours : 1 pour le premier. */
    tentative: number;
    /** Identifiant chez le fournisseur, dès qu'il est connu. */
    idExterne: string | null;
  };
  publication: {
    id: string;
    /** Nom affichable (libellé interne, sinon début du texte). */
    nom: string;
    /** Instant prévu, en UTC. */
    dateProgrammee: Date;
    /** Fuseau de la marque : l'heure affichée et transmise est dans ce fuseau. */
    fuseau: string;
    premierCommentaire: string | null;
    creeParId: string | null;
  };
  canal: {
    id: string;
    reseau: Reseau;
    libelle: string;
    sousType: string | null;
    /** Fournisseur réglé sur le canal (le fournisseur effectif peut être SIMULATION). */
    fournisseur: Fournisseur;
    metricoolBlogId: string | null;
  };
  marque: { id: string; nom: string };
  /** Texte effectif : celui du canal s'il existe, sinon le texte commun. */
  texte: string;
  /** Faux quand le format ne publie pas de texte (story). */
  textePublie: boolean;
  /** Médias dans l'ordre de publication. */
  medias: MediaCible[];
}

/** Ce que renvoie `publier` quand l'envoi n'a pas échoué. */
export type ResultatPublication =
  | {
      statut: "PUBLIE";
      idExterne?: string | null;
      urlPublique?: string | null;
      /** Précision en clair pour l'historique. */
      note?: string;
    }
  | {
      /** Remise au fournisseur ; la mise en ligne reste à confirmer avec `verifier`. */
      statut: "ENVOYE";
      idExterne: string;
      /** Inutile d'interroger le fournisseur avant cet instant. */
      verifierApres?: Date;
      note?: string;
    }
  | {
      /** Une personne doit terminer à la main. */
      statut: "A_PUBLIER_MANUELLEMENT";
      idExterne?: string | null;
      /** Ce que la personne doit savoir, en clair (affiché sur la cible). */
      note?: string;
      /** Code associé à la note (ex. BROUILLON_METRICOOL). */
      codeNote?: string;
    };

/** Ce que renvoie `verifier` pour une cible déjà remise au fournisseur. */
export type ResultatVerification =
  /** `note` : ce qui reste à faire à la main sur une publication en ligne, en clair. */
  | { statut: "PUBLIE"; urlPublique?: string | null; note?: string }
  | { statut: "ERREUR"; code: string; messageClair: string; detail?: string }
  /** Le fournisseur a fini son travail, mais une personne doit terminer (essai à blanc). */
  | { statut: "A_PUBLIER_MANUELLEMENT"; note: string; codeNote?: string }
  /** Pas encore de nouvelle : on redemandera. */
  | { statut: "EN_ATTENTE"; /** Inutile de redemander avant cet instant. */ verifierApres?: Date; /** Où en est l'attente, pour l'écran (rangé dans `erreurCode`). */ codeNote?: string };

export interface EtatDuFournisseur {
  pret: boolean;
  /** Phrase en français, sans jargon, quand `pret` est faux. */
  raison?: string;
}

export interface FournisseurPublication {
  id: Fournisseur;
  nom: string;
  /** La cible est remise au fournisseur ce nombre de minutes avant l'heure prévue. */
  delaiPreparationMinutes: number;
  /** Délais propres à un réseau dont la voie diffère des autres (fiche Google par Chrome, contrat section 35). */
  delaisParReseau?: Partial<Record<Reseau, { preparationMinutes: number; confirmationMinutes: number }>>;
  /** Réseaux que ce fournisseur sait publier. */
  reseaux: Reseau[];
  /**
   * Vrai si refaire `publier` ne peut jamais créer de doublon en ligne
   * (rien ne sort, ou seule une personne publie). Le moteur s'en sert après
   * un passage interrompu : il reprend l'envoi au lieu de demander une
   * vérification à la main.
   */
  repriseSansRisque?: boolean;
  etat(): Promise<EtatDuFournisseur>;
  /** Lève `ErreurFournisseur` en cas d'échec. */
  publier(ctx: ContexteCible): Promise<ResultatPublication>;
  verifier?(ctx: ContexteCible): Promise<ResultatVerification>;
  annuler?(ctx: ContexteCible): Promise<void>;
}

export interface DonneesErreurFournisseur {
  /** Code stable, en majuscules (ex. MEDIA_HORS_LIGNE). Jamais affiché. */
  code: string;
  /** Vrai : inutile de réessayer tel quel. Faux : panne passagère, le moteur réessaiera. */
  definitive: boolean;
  /** Ce qui s'est passé et quoi faire, en français, pour une personne non technique. */
  messageClair: string;
  /** Détail technique, pour le journal du serveur et l'historique de l'équipe. Jamais de secret. */
  detail?: string;
}

/** Échec d'un fournisseur. Le moteur ne laisse jamais cette erreur remonter. */
export class ErreurFournisseur extends Error {
  readonly code: string;
  readonly definitive: boolean;
  readonly messageClair: string;
  readonly detail: string | null;

  constructor(donnees: DonneesErreurFournisseur) {
    super(donnees.messageClair);
    this.name = "ErreurFournisseur";
    this.code = donnees.code;
    this.definitive = donnees.definitive;
    this.messageClair = donnees.messageClair;
    this.detail = donnees.detail ?? null;
  }
}

/**
 * Fournisseurs qui savent retirer un envoi déjà remis (ils implémentent
 * `annuler`). Liste pure, lisible aussi dans le navigateur ; un test vérifie
 * qu'elle correspond au registre (lib/fournisseurs/index.ts).
 */
export const FOURNISSEURS_AVEC_RETRAIT: readonly Fournisseur[] = ["METRICOOL", "NAVIGATEUR", "YOUTUBE"];

/** Code d'un envoi dont on ne sait pas s'il a abouti : à contrôler avant de relancer. */
export const CODE_A_VERIFIER = "A_VERIFIER";

/** Code d'un envoi que la fenêtre n'a pas pu faire, avant le bouton final : rien n'est parti. */
export const CODE_FENETRE_ECHEC = "FENETRE_ECHEC";
