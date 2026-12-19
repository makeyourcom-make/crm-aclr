/**
 * États d'une publication, dits avec les mots du client (vouvoiement).
 *
 * L'équipe lit « En attente de validation » ; le client lit « En attente de
 * votre validation ». Un échec n'est jamais détaillé : le client apprend
 * seulement que la publication n'est pas partie et que l'agence s'en occupe.
 *
 * Fichier pur : utilisable côté serveur et dans le navigateur.
 */
import type { Teinte } from "@planner/components/commun/teintes";
import type { EtatCombine } from "@planner/lib/publications/etat";

export interface EtatClient {
  /** Libellé du badge. */
  libelle: string;
  /** Phrase courte qui dit ce qui va se passer. */
  detail: string;
  teinte: Teinte;
}

export const ETATS_CLIENT: Record<EtatCombine, EtatClient> = {
  en_attente: {
    libelle: "En attente de votre validation",
    detail: "Elle sera publiée à la date prévue, une fois votre accord donné.",
    teinte: "bleu",
  },
  validation_en_retard: {
    libelle: "En attente de votre validation",
    detail: "L'heure prévue est passée : elle sera publiée dès que vous l'aurez approuvée.",
    teinte: "or",
  },
  modifs_demandees: {
    libelle: "Modification demandée",
    detail: "L'agence prépare une nouvelle version, qui vous sera proposée.",
    teinte: "violet",
  },
  approuvee: {
    libelle: "Approuvée",
    detail: "Elle sera publiée à la date prévue.",
    teinte: "vert",
  },
  programmee: {
    libelle: "Programmée",
    detail: "Elle sera publiée à la date prévue.",
    teinte: "turquoise",
  },
  // Pour le client, un post remis d'avance au réseau est simplement programmé.
  deposee: {
    libelle: "Programmée",
    detail: "Elle sera publiée à la date prévue.",
    teinte: "turquoise",
  },
  en_cours: {
    libelle: "Publication en cours",
    detail: "Elle est en train d'être publiée.",
    teinte: "bleu",
  },
  publiee: {
    libelle: "Publiée",
    detail: "Elle est en ligne.",
    teinte: "vert",
  },
  partielle: {
    libelle: "Publiée en partie",
    detail: "Elle n'est pas encore en ligne partout. L'agence s'en occupe.",
    teinte: "or",
  },
  echec: {
    libelle: "Pas encore publiée",
    detail: "Elle n'est pas partie comme prévu. L'agence s'en occupe.",
    teinte: "navy",
  },
  // Ces trois états ne sont jamais transmis à un client ; le libellé reste
  // neutre si l'un d'eux arrivait malgré tout jusqu'ici.
  brouillon: { libelle: "En préparation", detail: "L'agence la prépare.", teinte: "navy" },
  a_envoyer: { libelle: "En préparation", detail: "L'agence la prépare.", teinte: "navy" },
  annulee: { libelle: "Retirée", detail: "Elle ne sera pas publiée.", teinte: "navy" },
};

/** État d'une publication dans les mots du client. */
export function etatPourClient(etat: EtatCombine): EtatClient {
  return ETATS_CLIENT[etat] ?? ETATS_CLIENT.brouillon;
}

/** Ce qu'un client peut voir : jamais un brouillon, une annulation ni un envoi pas encore fait. */
export function visiblePourClient(publication: {
  statut: string;
  validation: string;
}): boolean {
  return (
    publication.statut !== "BROUILLON" &&
    publication.statut !== "ANNULE" &&
    publication.validation !== "A_ENVOYER"
  );
}
