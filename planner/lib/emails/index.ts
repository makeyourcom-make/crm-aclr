/**
 * Gabarits d'e-mails (contrat, section 8). Chaque fonction renvoie
 * `{ sujet, html }`, à passer à `envoyerEmail` (lib/mailer.ts).
 *
 * E-mails aux clients (vouvoiement) : invitation d'un contact, lien de
 * connexion, publications à valider.
 * E-mails à l'équipe (tutoiement) : invitation d'un collègue, modification
 * demandée, publication approuvée, échec de publication, validation en
 * retard, rappel de publication manuelle.
 */
export type { Email } from "@planner/lib/emails/gabarit";
export type { PublicationPourEmail } from "@planner/lib/emails/commun";
export { emailInvitation, type DonneesInvitation } from "@planner/lib/emails/invitation";
export { emailLienConnexion, type DonneesLienConnexion } from "@planner/lib/emails/lien-connexion";
export {
  emailPublicationsAValider,
  type DonneesPublicationsAValider,
} from "@planner/lib/emails/publications-a-valider";
export {
  emailModificationDemandee,
  type DonneesModificationDemandee,
} from "@planner/lib/emails/modification-demandee";
export {
  emailPublicationApprouvee,
  type DonneesPublicationApprouvee,
} from "@planner/lib/emails/publication-approuvee";
export {
  emailEchecPublication,
  type DonneesEchecPublication,
  type EchecCible,
} from "@planner/lib/emails/echec-publication";
export {
  emailValidationEnRetard,
  type DonneesValidationEnRetard,
} from "@planner/lib/emails/validation-en-retard";
export {
  emailRappelPublicationManuelle,
  type DonneesRappelPublicationManuelle,
  type MediaPourEmail,
} from "@planner/lib/emails/rappel-publication-manuelle";
export {
  emailPropositionRetour,
  emailReponseAuClient,
  emailRetourClient,
  type DonneesPropositionRetour,
  type DonneesReponseAuClient,
  type DonneesRetourClient,
  type SituationRetour,
} from "@planner/lib/emails/retour-client";
