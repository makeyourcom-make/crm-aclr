/**
 * Vues du module « Clients », telles que les écrans de l'équipe les reçoivent.
 * Tout est sérialisable (dates en chaînes ISO UTC). Ce fichier ne contient que
 * des types : il s'importe partout, y compris dans le navigateur.
 *
 * Ces vues sont réservées à l'équipe : aucune n'est envoyée à un contact
 * client ni à un lien de partage.
 */
import type { EtatNetlify } from "@planner/lib/netlify/regles";
import type { DroitClient, Fournisseur, Reseau, StatutConnexion } from "@myc/planner-prisma";

import type { EtatWordpress } from "@planner/lib/wordpress/regles";
import type { Hebergement } from "@planner/lib/hebergement/regles";
import type { EtatLienPartage } from "@planner/lib/marques/regles";
import type { MarqueVue } from "@planner/lib/publications/vues";

/** Un client dans la liste /clients. */
export interface ClientCarte {
  id: string;
  nom: string;
  couleur: string;
  logoUrl: string | null;
  groupe: string | null;
  archive: boolean;
  validationRequise: boolean;
  /** Réseaux des canaux actifs, sans doublon. */
  reseaux: Reseau[];
  /** Nombre de canaux actifs (où l'on publie). */
  nbCanaux: number;
  /** Un compte Google Ads est choisi : il compte comme un canal relié (contrat, section 32). */
  googleAds: boolean;
  /** Publications programmées (pas encore parties). */
  nbProgrammees: number;
  /** Parmi elles, celles qui attendent la réponse du client. */
  nbEnAttente: number;
  /** Canaux actifs dont la connexion est à refaire. */
  nbCanauxAReconnecter: number;
  /** Canaux actifs sur lesquels le Planner publie lui-même. */
  nbCanauxSynchronises: number;
  /** Canaux actifs qui pourraient être synchronisés et ne le sont pas (ou plus). */
  nbCanauxASynchroniser: number;
  /** « Tout est configuré », coché à la main par un administrateur (contrat, section 78). Null : pas montré à cette personne. */
  configure: boolean | null;
}

/** Un canal dans la fiche d'un client. */
export interface CanalFiche {
  id: string;
  marqueId: string;
  reseau: Reseau;
  sousType: string | null;
  libelle: string;
  urlPublique: string | null;
  actif: boolean;
  ordre: number;
  fournisseur: Fournisseur;
  statutConnexion: StatutConnexion;
  erreurConnexion: string | null;
  /** Numéro de la marque dans Metricool (moteur Metricool uniquement). */
  metricoolBlogId: string | null;
  /** Essai à blanc sur ce canal seul, même en mode réel (canal publié par une fenêtre). */
  aBlanc: boolean;
  /** Nombre de publications qui utilisent ce canal : au-delà de zéro, il ne se supprime plus. */
  nbPublications: number;
  /** Ce qu'un canal « site web » a de plus (Search Console, blog) ; absent pour les autres réseaux. */
  site?: SiteFiche | null;
  /** Ce qu'une « fiche Google » (GBP) a de plus : la fiche Bing Places repliée dessous (contrat section 31) ; absent pour les autres réseaux. */
  ficheBing?: FicheBingGoogle | null;
}

/** La fiche Bing Places d'un client, repliée sous la fiche Google (contrat section 31). Résumé sur 30 jours. Aucun secret. */
export interface FicheBingGoogle {
  /** Nom de l'établissement tel que Bing Places l'affiche. */
  nom: string | null;
  /** La fiche est-elle publiée sur Bing ? */
  publie: boolean;
  /** Reprend-elle automatiquement les données de Google (« Synchronisé avec Google ») ? */
  synchroniseGoogle: boolean;
  /** Vues Bing Places des 30 derniers jours. */
  vues: number;
  /** Total des interactions (dernier état relevé). */
  interactions: number;
  /** Combien d'infos manquent pour que la fiche soit complète. */
  nbInfosManquantes: number;
  /** Dernier relevé Bing Places, ISO 8601. */
  majLe: string;
}

/** Search Console et blog d'un canal « site web » (contrat, sections 23 et 24). Aucun secret. */
export interface SiteFiche {
  /** Le site est-il relié à sa propriété Search Console ? */
  recherche: "RELIE" | "A_REFAIRE" | "NON_RELIE";
  /** Propriété Search Console, en clair (« exemple.ch »). */
  propriete: string | null;
  /** Chiffres Bing du site (contrat section 31), résumé sur 30 jours ; null si le site n'est pas (encore) dans le compte Bing. */
  bing: {
    /** Adresse vérifiée dans Bing. */
    siteUrl: string;
    /** Clics Bing des 30 derniers jours. */
    clics: number;
    /** Impressions Bing des 30 derniers jours. */
    impressions: number;
    /** Dernier relevé Bing, ISO 8601. */
    majLe: string;
  } | null;
  /** Blog servi par le Planner ; null tant qu'il n'est pas réglé. */
  blog: {
    adresse: string;
    nomSite: string | null;
    gabaritArticle: string;
    gabaritListe: string;
    /** La règle à poser une fois sur le site (Netlify, Vercel). */
    relais: { source: string; netlify: string; vercel: string };
  } | null;
  /** Connexion à WordPress (section 81), sans la clé. */
  wordpress: EtatWordpress;
  /** Connexion à Netlify (section 83), sans la clé. */
  netlify: EtatNetlify;
  /** Où le site est hébergé et comment l'agent y entre (section 64) ; null : pas encore renseigné. */
  hebergement: Hebergement | null;
}

/** Une fenêtre connectée, vue depuis la fiche d'un client (bouton « Synchroniser »). */
export interface FenetreFiche {
  id: string;
  reseau: Reseau;
  libelle: string;
  /** Nom du compte connecté, tel que lu dans la fenêtre. */
  compte: string | null;
  statut: StatutConnexion;
  incident: string | null;
  fenetreOuverte: boolean;
  /** Un ordre (ouvrir, vérifier) attend que le poste le prenne. */
  ordreEnAttente: boolean;
  /** Canaux publiés par cette fenêtre, parmi ceux que la personne peut voir. */
  canalIds: string[];
}

/** Un lien de validation sans compte. */
export interface LienPartageVue {
  id: string;
  marqueId: string;
  libelle: string;
  droit: DroitClient;
  etat: EtatLienPartage;
  /** ISO 8601, ou null si le lien n'expire pas. */
  expireLe: string | null;
  revoqueLe: string | null;
  dernierAccesLe: string | null;
  creeLe: string;
  creeParNom: string | null;
  /**
   * Adresse complète à transmettre. Null pour un lien révoqué ou expiré, ou
   * si le lien ne peut plus être relu (clé de chiffrement changée).
   */
  adresse: string | null;
}

/** Tout ce que montre la fiche /clients/[id]. */
export interface FicheClient {
  marque: MarqueVue;
  canaux: CanalFiche[];
  /** Publications programmées, pas encore parties. */
  nbProgrammees: number;
  /** Médias de la médiathèque de ce client. */
  nbMedias: number;
  /** Vrai si la fiche peut être supprimée (aucune publication, aucun média). */
  supprimable: boolean;
}
