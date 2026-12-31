/**
 * Libellés français de toutes les énumérations du schéma, et des actions de
 * l'historique. C'est la seule source de textes pour ces valeurs : aucun écran
 * n'affiche un code d'énumération.
 *
 * Le libellé combiné statut + validation du badge (« En attente de
 * validation », « Validation en retard »…) est décrit en section 11 du contrat.
 */
import type {
  DroitClient,
  EtatValidation,
  FormatCible,
  Fournisseur,
  ModeEmail,
  Reseau,
  Role,
  StatutCible,
  StatutConnexion,
  StatutPublication,
  TypeJeton,
  TypeMedia,
} from "@myc/planner-prisma";

export const LIBELLES_ROLE: Record<Role, string> = {
  ADMIN: "Administrateur",
  COLLABORATEUR: "Community manager",
  CLIENT: "Client",
};

export const LIBELLES_DROIT: Record<DroitClient, string> = {
  VALIDATION: "Validation",
  LECTURE: "Lecture seule",
};

export const DESCRIPTIONS_DROIT: Record<DroitClient, string> = {
  VALIDATION: "Peut approuver, demander une modification et commenter",
  LECTURE: "Peut consulter et commenter",
};

export const LIBELLES_RESEAU: Record<Reseau, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  TIKTOK: "TikTok",
  YOUTUBE: "YouTube",
  GBP: "Fiche Google",
  SITE_WEB: "Site web",
};

export const LIBELLES_FOURNISSEUR: Record<Fournisseur, string> = {
  MANUEL: "Publication manuelle",
  SIMULATION: "Simulation",
  METRICOOL: "Metricool",
  NAVIGATEUR: "Fenêtre connectée",
  YOUTUBE: "Connexion YouTube",
  META: "Connexion Meta",
  SITE: "Blog du site",
};

export const LIBELLES_STATUT_CONNEXION: Record<StatutConnexion, string> = {
  CONNECTE: "Connecté",
  A_RECONNECTER: "À reconnecter",
  NON_CONNECTE: "Non connecté",
};

export const LIBELLES_STATUT_PUBLICATION: Record<StatutPublication, string> = {
  BROUILLON: "Brouillon",
  PROGRAMME: "Programmée",
  EN_COURS: "Publication en cours",
  PUBLIE: "Publiée",
  PARTIEL: "Publiée en partie",
  ERREUR: "Échec",
  ANNULE: "Annulée",
};

export const LIBELLES_VALIDATION: Record<EtatValidation, string> = {
  NON_REQUISE: "Validation non requise",
  A_ENVOYER: "À envoyer en validation",
  EN_ATTENTE: "En attente de validation",
  APPROUVEE: "Approuvée",
  MODIFS_DEMANDEES: "Modification demandée",
};

export const LIBELLES_FORMAT: Record<FormatCible, string> = {
  PUBLICATION: "Publication",
  CARROUSEL: "Carrousel",
  REEL: "Reel",
  STORY: "Story",
  VIDEO: "Vidéo",
  SHORT: "Short",
  DOCUMENT: "Document",
  GBP_ACTUALITE: "Actualité",
  GBP_EVENEMENT: "Événement",
  GBP_OFFRE: "Offre",
  ARTICLE: "Article",
};

export const LIBELLES_STATUT_CIBLE: Record<StatutCible, string> = {
  EN_ATTENTE: "En attente",
  PREPARATION: "En préparation",
  ENVOYE: "Envoyée, en cours de confirmation",
  PUBLIE: "Publiée",
  ERREUR: "Échec",
  A_PUBLIER_MANUELLEMENT: "À publier à la main",
  ANNULE: "Annulée",
};

export const LIBELLES_TYPE_MEDIA: Record<TypeMedia, string> = {
  IMAGE: "Image",
  VIDEO: "Vidéo",
  DOCUMENT: "Document",
};

export const LIBELLES_TYPE_JETON: Record<TypeJeton, string> = {
  CONNEXION: "Lien de connexion",
  INVITATION: "Invitation",
};

export const LIBELLES_MODE_EMAIL: Record<ModeEmail, string> = {
  ESSAI: "Essai (non envoyé)",
  REEL: "Envoyé",
};

// ───────────────────────── Historique ─────────────────────────

/**
 * Codes d'action de `Evenement.action` et leur libellé.
 * La phrase affichée est « {auteur} {libellé} » ou le libellé seul quand
 * l'action vient du moteur.
 */
export const LIBELLES_EVENEMENT = {
  // Vie d'une publication
  "publication.creee": "Publication créée",
  "publication.modifiee": "Contenu modifié",
  "publication.programmee": "Publication programmée",
  "publication.remise_en_brouillon": "Remise en brouillon",
  "publication.replanifiee": "Date modifiée",
  "publication.annulee": "Publication annulée",
  "publication.dupliquee": "Publication dupliquée",
  "publication.supprimee": "Publication supprimée",

  // Validation
  "validation.envoyee": "Envoyée en validation",
  "validation.approuvee": "Approuvée par le client",
  "validation.approuvee_interne": "Approuvée en interne (accord du client reçu)",
  "validation.approuvee_tacite": "Approuvée automatiquement, sans réponse du client",
  "validation.article_sans_reponse": "Article mis en ligne automatiquement, 10 jours après la date prévue sans validation",
  "validation.modifs_demandees": "Modification demandée",
  "validation.remise_a_zero": "Validation à refaire après modification du contenu",
  "validation.en_retard": "Validation en retard : la publication n'est pas partie",
  "validation.requise": "Validation du client demandée pour cette publication",
  "validation.non_requise": "Validation du client levée pour cette publication",

  // Commentaires
  "commentaire.ajoute": "Commentaire ajouté",
  "commentaire.interne_ajoute": "Note interne ajoutée",

  // Moteur
  "cible.preparation": "Préparation de l'envoi",
  "cible.envoyee": "Envoyée au réseau",
  "cible.publiee": "Publiée sur le réseau",
  "cible.erreur": "Échec sur un réseau",
  "cible.nouvelle_tentative": "Nouvelle tentative prévue",
  "cible.relancee": "Envoi relancé",
  "cible.a_publier_manuellement": "Rappel envoyé : à publier à la main",
  "cible.publiee_manuellement": "Marquée comme publiée",
  "cible.retiree": "Envoi retiré avant sa mise en ligne",
  "article.retire": "Article retiré du site",
  "publication.publiee": "Publication terminée",
  "publication.partielle": "Publiée en partie",
  "publication.erreur": "Échec de la publication",

  // Client (marque), canaux, contacts
  "marque.creee": "Client créé",
  "marque.modifiee": "Fiche client modifiée",
  "marque.archivee": "Client archivé",
  "marque.restauree": "Client restauré",
  "canal.ajoute": "Canal ajouté",
  "canal.modifie": "Canal modifié",
  "canal.supprime": "Canal supprimé",
  "canal.a_reconnecter": "Canal à reconnecter",
  "contact.invite": "Contact invité",
  "contact.ajoute": "Contact ajouté",
  "contact.retire": "Contact retiré",
  "contact.droit_modifie": "Droit du contact modifié",
  "lien.cree": "Lien de partage créé",
  "lien.revoque": "Lien de partage révoqué",
} as const satisfies Record<string, string>;

export type ActionEvenement = keyof typeof LIBELLES_EVENEMENT;

/** Libellé d'une action d'historique ; texte neutre si le code est inconnu. */
export function libelleEvenement(action: string): string {
  return (LIBELLES_EVENEMENT as Record<string, string>)[action] ?? "Action enregistrée";
}
