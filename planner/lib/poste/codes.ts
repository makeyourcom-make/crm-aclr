/** Où en est un post remis en avance à une fenêtre (contrat, section 37). Fichier pur : lu aussi par les écrans. */
/** Réseaux où la fenêtre dépose les posts d'avance, et où les y retrouver à la main. */
export const RESEAUX_EN_AVANCE: Partial<Record<string, { nom: string; ouRetirer: string }>> = {
  LINKEDIN: { nom: "LinkedIn", ouRetirer: "« Commencer un post », l'horloge, puis « Programmé »" },
  TIKTOK: { nom: "TikTok", ouRetirer: "TikTok Studio, « Publications »" },
};

export const CODE_ATTENTE_FENETRE = "ATTENTE_FENETRE";
export const CODE_PROGRAMME_RESEAU = "PROGRAMME_CHEZ_LE_RESEAU";
export const CODE_DEPART_A_L_HEURE = "DEPART_A_L_HEURE";
/** Annulation demandée : la fenêtre supprime la vidéo programmée chez TikTok (section 49). */
export const CODE_RETRAIT_DEMANDE = "RETRAIT_DEMANDE";
export const CODE_RETRAIT_ECHOUE = "RETRAIT_ECHOUE";
