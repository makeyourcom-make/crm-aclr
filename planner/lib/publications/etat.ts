/**
 * État combiné d'une publication (contrat, section 11) : le statut de
 * publication et l'état de validation réunis en UN libellé lisible, celui du
 * badge. Fichier pur : utilisable côté serveur et dans le navigateur.
 *
 *   Brouillon · À envoyer en validation · En attente de validation ·
 *   Modification demandée · Approuvée · Programmée · Programmée d'avance ·
 *   Publication en cours ·
 *   Publiée · Publiée en partie · Échec · Annulée · Validation en retard
 */
import type { EtatValidation, StatutCible, StatutPublication } from "@myc/planner-prisma";

export const ETATS_COMBINES = [
  "brouillon",
  "a_envoyer",
  "en_attente",
  "modifs_demandees",
  "approuvee",
  "programmee",
  "deposee",
  "en_cours",
  "publiee",
  "partielle",
  "echec",
  "annulee",
  "validation_en_retard",
] as const;

export type EtatCombine = (typeof ETATS_COMBINES)[number];

export const LIBELLES_ETAT: Record<EtatCombine, string> = {
  brouillon: "Brouillon",
  a_envoyer: "À envoyer en validation",
  en_attente: "En attente de validation",
  modifs_demandees: "Modification demandée",
  approuvee: "Approuvée",
  programmee: "Programmée",
  deposee: "Programmée d'avance",
  en_cours: "Publication en cours",
  publiee: "Publiée",
  partielle: "Publiée en partie",
  echec: "Échec",
  annulee: "Annulée",
  validation_en_retard: "Validation en retard",
};

/** Explication courte de chaque état (infobulle, légende). Sans tutoiement ni vouvoiement. */
export const DESCRIPTIONS_ETAT: Record<EtatCombine, string> = {
  brouillon: "En préparation, pas encore programmée.",
  a_envoyer: "Programmée, mais pas encore envoyée au client pour validation.",
  en_attente: "Le client doit encore donner son accord.",
  modifs_demandees: "Le client a demandé une modification.",
  approuvee: "Validée : elle partira à l'heure prévue.",
  programmee: "Elle partira à l'heure prévue, sans validation.",
  deposee: "Envoi d'avance commencé : elle sort à l'heure prévue et son contenu ne se modifie plus.",
  en_cours: "L'heure est arrivée : envoi vers les réseaux, ou vérification de la parution.",
  publiee: "Publiée sur tous les réseaux choisis.",
  partielle: "Publiée sur une partie des réseaux, en échec sur les autres.",
  echec: "La publication a échoué.",
  annulee: "Annulée : elle ne sera pas publiée.",
  validation_en_retard: "L'heure prévue est passée sans validation : rien n'est parti.",
};

/** Ce qu'il faut connaître d'une publication pour calculer son état. */
export interface PublicationPourEtat {
  statut: StatutPublication;
  validation: EtatValidation;
  /** Instant prévu (Date ou chaîne ISO) ; null tant qu'aucune date n'est choisie. */
  dateProgrammee: Date | string | null;
}

/**
 * Une publication programmée dont l'heure est passée sans validation.
 * (Règle 6 : elle n'est pas publiée, elle est signalée.)
 */
export function validationEnRetard(
  publication: PublicationPourEtat,
  maintenant: Date = new Date(),
): boolean {
  if (publication.statut !== "PROGRAMME") return false;
  if (publication.validation === "NON_REQUISE" || publication.validation === "APPROUVEE") {
    return false;
  }
  if (!publication.dateProgrammee) return false;
  const instant = new Date(publication.dateProgrammee).getTime();
  return Number.isFinite(instant) && instant <= maintenant.getTime();
}

/** L'heure prévue n'est pas encore là. */
function enAvance(publication: PublicationPourEtat, maintenant: Date): boolean {
  return publication.dateProgrammee !== null && new Date(publication.dateProgrammee).getTime() > maintenant.getTime();
}

/** État combiné, celui que montre le badge. */
export function etatCombine(
  publication: PublicationPourEtat,
  maintenant: Date = new Date(),
): EtatCombine {
  switch (publication.statut) {
    case "BROUILLON":
      return "brouillon";
    case "ANNULE":
      return "annulee";
    case "EN_COURS":
      // Avant l'heure, rien n'est « en train de sortir » : le post est remis d'avance au réseau (sections 35, 37 et 38).
      return enAvance(publication, maintenant) ? "deposee" : "en_cours";
    case "PUBLIE":
      return "publiee";
    case "PARTIEL":
      return "partielle";
    case "ERREUR":
      return "echec";
    case "PROGRAMME":
      break;
  }
  if (validationEnRetard(publication, maintenant)) return "validation_en_retard";
  switch (publication.validation) {
    case "A_ENVOYER":
      return "a_envoyer";
    case "EN_ATTENTE":
      return "en_attente";
    case "MODIFS_DEMANDEES":
      return "modifs_demandees";
    case "APPROUVEE":
      return "approuvee";
    case "NON_REQUISE":
      return "programmee";
  }
}

/** Statuts d'une cible qui n'est pas encore partie (ou qui ne partira pas). */
export const STATUTS_CIBLE_NON_PARTIE: readonly StatutCible[] = ["EN_ATTENTE", "ANNULE"];

/**
 * Règle 7 : le contenu est verrouillé dès qu'une cible est en préparation ou
 * au-delà. Tant que toutes sont en attente, la publication reste modifiable.
 */
export function contenuVerrouille(cibles: readonly { statut: StatutCible }[]): boolean {
  return cibles.some((c) => !STATUTS_CIBLE_NON_PARTIE.includes(c.statut));
}

/**
 * Règle 2 : une publication part si et seulement si elle est programmée,
 * validée (ou sans validation requise) et que l'heure est arrivée.
 */
export function peutPartir(publication: PublicationPourEtat, maintenant: Date = new Date()): boolean {
  if (publication.statut !== "PROGRAMME") return false;
  if (publication.validation !== "NON_REQUISE" && publication.validation !== "APPROUVEE") {
    return false;
  }
  if (!publication.dateProgrammee) return false;
  return new Date(publication.dateProgrammee).getTime() <= maintenant.getTime();
}
