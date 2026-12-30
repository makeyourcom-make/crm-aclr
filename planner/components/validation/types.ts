/**
 * Types partagés par l'espace client (/espace) et le lien de validation sans
 * compte (/p/[jeton]). Rien que des vues sérialisables : elles passent telles
 * quelles du serveur au navigateur.
 */
import type { LigneFait } from "@planner/lib/fait/domaines";
import type { ResultatAction } from "@planner/lib/erreurs";
import type { EnvoiExemple } from "@planner/lib/exemples";
import type { CommentaireVue, MarqueVue, PublicationVue } from "@planner/lib/publications/vues";
import type { StatistiquesFiches } from "@planner/lib/fiches-google/lecture";
import type { StatistiquesAds } from "@planner/lib/google-ads/lecture";
import type { CriteresStats } from "@planner/lib/statistiques/criteres";
import type { Statistiques } from "@planner/lib/statistiques/lecture";
import type { DetailSite } from "@planner/lib/statistiques/sites";

/**
 * Ce que la personne peut faire :
 *  - `validation` : approuver, demander une modification, commenter ;
 *  - `lecture`    : consulter et commenter ;
 *  - `apercu`     : membre de l'équipe qui regarde l'espace d'un client,
 *                   boutons inactifs.
 */
export type ModeValidation = "validation" | "lecture" | "apercu";

export const ONGLETS = ["a-valider", "calendrier", "publiees", "statistiques"] as const;
export type OngletEspace = (typeof ONGLETS)[number];

/** Publication de la file « À valider », avec ses commentaires visibles et sa date en clair. */
export interface PublicationAValider extends PublicationVue {
  commentaires: CommentaireVue[];
  /** « Jeudi 3 décembre 2026 à 09:00 », dans le fuseau de la marque. */
  quand: string | null;
  /** « demain », « dans 3 jours » ; null au-delà d'une semaine. */
  quandRelatif: string | null;
}

/** Publication du calendrier ou des publiées, avec les échanges et où en est le retour du client. */
export interface PublicationLue extends PublicationVue {
  commentaires: CommentaireVue[];
  /** null : le client n'a rien demandé. */
  retour: "en_cours" | "traite" | null;
  /** L'équipe lui a posé une question : sa réponse est attendue. */
  attendReponse: boolean;
}

export interface DonneesCalendrier {
  /** « 2026-12 ». */
  mois: string;
  /** Jour d'aujourd'hui dans le fuseau de la marque (« 2026-12-01 »). */
  aujourdhui: string;
  publications: PublicationLue[];
}

export interface DonneesPubliees {
  publications: PublicationLue[];
  total: number;
  page: number;
  nbPages: number;
}

/** Onglet « Statistiques » : réseaux, sites (Google et Bing) et Google Ads, sur la même période. */
export interface DonneesStatistiques {
  criteres: CriteresStats;
  /** Jour suisse d'aujourd'hui : dernière date qu'on peut choisir. */
  aujourdhui: string;
  stats: Statistiques;
  sites: DetailSite[];
  ads: StatistiquesAds | null;
  /** Fiches Google du client, d'après les rapports importés ; null : aucune. */
  fiches: StatistiquesFiches | null;
  /** Ce qui a été fait pour le client sur la période (section 64). */
  fait: LigneFait[];
}

/** Tout ce qu'il faut pour afficher l'espace d'une marque. */
export interface DonneesEspace {
  marque: MarqueVue;
  mode: ModeValidation;
  onglet: OngletEspace;
  /** Nombre de publications en attente (pastille de l'onglet). */
  nbAValider: number;
  /** Onglet « À valider ». */
  aValider: PublicationAValider[];
  /** Prochaine publication prévue, pour l'état « rien à valider ». */
  prochaine: { quand: string } | null;
  calendrier: DonneesCalendrier | null;
  publiees: DonneesPubliees | null;
  /** L'onglet « Statistiques » est proposé (espace client connecté, pas le lien sans compte). */
  avecStats: boolean;
  /** Statistiques de la marque, chargées seulement sur l'onglet « Statistiques ». */
  statistiques: DonneesStatistiques | null;
}

export type ResultatValidation = ResultatAction<{ id: string }>;
export type ResultatCommentaire = ResultatAction<{ id: string; commentaires: CommentaireVue[] }>;
export type ResultatToutApprouver = ResultatAction<{
  /** Identifiants des publications approuvées. */
  approuvees: string[];
  /** Nombre de publications qui n'ont pas pu l'être (modifiées entre-temps, par exemple). */
  refusees: number;
}>;

/**
 * Actions serveur passées aux composants : celles de /espace (session) ou
 * celles de /p/[jeton] (jeton du lien, lié côté serveur).
 */
export interface ActionsValidation {
  approuver(saisie: { id: string }): Promise<ResultatValidation>;
  demanderModification(saisie: { id: string; texte: string }): Promise<ResultatValidation>;
  commenter(saisie: { id: string; texte: string }): Promise<ResultatCommentaire>;
  toutApprouver(saisie: { ids: string[] }): Promise<ResultatToutApprouver>;
  /** Image ou vidéo d'exemple jointe à un message (section 80). */
  preparerExemple(saisie: { id: string; type: string; taille: number }): Promise<ResultatAction<EnvoiExemple>>;
}
