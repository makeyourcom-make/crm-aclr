/**
 * Vues des données, telles que les écrans les reçoivent.
 *
 * Tout est sérialisable (passe d'un composant serveur à un composant client) :
 * les dates sont des chaînes ISO en UTC, les tailles des nombres (jamais de
 * BigInt). Ce fichier ne contient que des types : il s'importe partout.
 *
 * Pour afficher une date : `formatDansFuseau(new Date(p.dateProgrammee), p.fuseau)`.
 *
 * Les champs marqués « équipe » valent null (ou sont vides) pour un contact
 * client et pour un lien de partage : les requêtes de
 * lib/publications/requetes.ts s'en chargent.
 */
import type {
  EtatValidation,
  FormatCible,
  Fournisseur,
  Reseau,
  StatutCible,
  StatutConnexion,
  StatutPublication,
  TypeMedia,
} from "@myc/planner-prisma";

import type { EtatCombine } from "@planner/lib/publications/etat";
import type { OptionsCible } from "@planner/lib/reseaux";

export interface CanalVue {
  id: string;
  marqueId: string;
  reseau: Reseau;
  sousType: string | null;
  libelle: string;
  urlPublique: string | null;
  actif: boolean;
  ordre: number;
  /** Équipe : moteur qui publie ce canal. */
  fournisseur: Fournisseur | null;
  /** Équipe : état de la connexion. */
  statutConnexion: StatutConnexion | null;
  /** Équipe : message de la dernière erreur de connexion. */
  erreurConnexion: string | null;
  /** Équipe : le client a une fenêtre connectée de ce réseau, prête à relayer ce canal. */
  fenetreDeRelais?: boolean;
}

/** Ce qu'il faut pour afficher une marque à côté d'une publication. */
export interface MarqueResume {
  id: string;
  nom: string;
  slug: string;
  couleur: string;
  logoUrl: string | null;
  fuseau: string;
}

export interface MarqueVue extends MarqueResume {
  groupe: string | null;
  description: string | null;
  siteWeb: string | null;
  validationRequise: boolean;
  /** Sans réponse du client : null = blocage ; N = approuvée d'office N heures avant. */
  validationTaciteHeures: number | null;
  archive: boolean;
  /** Équipe : notes internes. */
  notes: string | null;
  canaux: CanalVue[];
  /** Publications visibles de l'acteur pour cette marque. */
  nbPublications: number;
}

export interface MediaVue {
  id: string;
  marqueId: string;
  url: string;
  nom: string;
  type: TypeMedia;
  mime: string;
  tailleOctets: number;
  largeur: number | null;
  hauteur: number | null;
  dureeSecondes: number | null;
  vignetteUrl: string | null;
  creeLe: string;
}

export interface CibleVue {
  id: string;
  canalId: string;
  reseau: Reseau;
  /** Libellé du canal (« @atelier.demo »). */
  canalLibelle: string;
  format: FormatCible;
  /** Texte propre à ce canal ; null = texte commun. */
  texte: string | null;
  titre: string | null;
  options: OptionsCible;
  statut: StatutCible;
  /** Lien vers la publication sur le réseau, une fois publiée. */
  urlPublique: string | null;
  publieLe: string | null;
  /** Équipe : message d'erreur en clair. */
  erreur: string | null;
  /** Équipe : code de l'erreur. */
  erreurCode: string | null;
  /** Équipe : nombre de tentatives. */
  tentatives: number | null;
  /** Équipe : moteur utilisé pour l'envoi. */
  fournisseur: Fournisseur | null;
  /** Équipe : prochaine tentative prévue. */
  prochaineTentativeLe: string | null;
}

export interface CommentaireVue {
  id: string;
  auteurNom: string;
  /** Vrai si l'auteur est la personne (ou le lien) qui regarde. */
  deMoi: boolean;
  texte: string;
  /** Toujours faux pour un client : les notes internes ne lui sont jamais envoyées. */
  interne: boolean;
  creeLe: string;
}

export interface EvenementVue {
  id: string;
  action: string;
  /** Libellé français de l'action. */
  libelle: string;
  auteurNom: string | null;
  /** Équipe : détail de l'action. */
  detail: Record<string, unknown> | null;
  creeLe: string;
}

export interface PublicationVue {
  id: string;
  marque: MarqueResume;
  /** Libellé interne (jamais publié). */
  titre: string | null;
  texte: string;
  /** Instant de publication (ISO, UTC) ; null tant qu'aucune date n'est choisie. */
  dateProgrammee: string | null;
  /** Heure murale saisie, « 2026-12-07T09:00 », dans `fuseau`. */
  heureLocale: string | null;
  fuseau: string;
  statut: StatutPublication;
  validation: EtatValidation;
  /** État combiné du badge, calculé à l'instant de la requête. */
  etat: EtatCombine;
  /** Vrai dès qu'une cible est partie : le contenu ne se modifie plus. */
  verrouillee: boolean;
  validationEnvoyeeLe: string | null;
  valideeLe: string | null;
  valideeParNom: string | null;
  premierCommentaire: string | null;
  publieLe: string | null;
  creeLe: string;
  modifieLe: string;
  /** Équipe : auteur de la publication. */
  creePar: { id: string; nom: string } | null;
  cibles: CibleVue[];
  /** Médias dans l'ordre de publication. */
  medias: MediaVue[];
  /** Commentaires visibles de l'acteur. */
  nbCommentaires: number;
}

export interface PublicationDetail extends PublicationVue {
  commentaires: CommentaireVue[];
  evenements: EvenementVue[];
}

export interface PagePublications {
  publications: PublicationVue[];
  total: number;
  page: number;
  parPage: number;
  nbPages: number;
}

export interface CompteursTableauDeBord {
  /** Brouillons en préparation. */
  brouillons: number;
  /** Programmées, pas encore envoyées en validation. */
  aEnvoyer: number;
  /** En attente de l'accord du client (heure pas encore passée). */
  enAttente: number;
  /** Modification demandée par le client. */
  modifsDemandees: number;
  /** Heure passée sans validation : rien n'est parti. */
  validationsEnRetard: number;
  /** Publications en échec ou publiées en partie. */
  echecs: number;
  /** Publications prêtes à partir dans les 7 prochains jours. */
  semaineAVenir: number;
  /** Équipe : cibles à publier à la main. */
  aPublierManuellement: number;
  /** Équipe : canaux à reconnecter. */
  canauxAReconnecter: number;
}
