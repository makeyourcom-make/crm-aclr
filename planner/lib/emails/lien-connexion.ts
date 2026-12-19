/**
 * Lien de connexion d'un contact client (vouvoiement).
 */
import { APP_NAME } from "@planner/lib/constants";
import { salutation } from "@planner/lib/emails/commun";
import { echapper, gabaritEmail, paragraphe, type Email } from "@planner/lib/emails/gabarit";

export interface DonneesLienConnexion {
  nom: string;
  /** Lien de connexion (à usage unique). */
  lien: string;
  /** Durée de validité, en minutes. */
  minutesValidite: number;
}

export function emailLienConnexion(d: DonneesLienConnexion): Email {
  return {
    sujet: `Votre lien de connexion à ${APP_NAME}`,
    html: gabaritEmail({
      titre: "Votre lien de connexion",
      apercu: `Il reste valable ${d.minutesValidite} minutes.`,
      corps:
        salutation(d.nom) +
        paragraphe(
          `Vous avez demandé à vous connecter à ${echapper(APP_NAME)}. Cliquez sur le bouton ci-dessous pour ouvrir votre espace.`,
        ),
      bouton: { libelle: "Me connecter", url: d.lien },
      note: `Ce lien ne sert qu'une fois et reste valable ${d.minutesValidite} minutes. Si vous n'avez rien demandé, vous pouvez ignorer ce message : personne ne peut se connecter sans ce lien.`,
    }),
  };
}
