/**
 * E-mail propre au module des comptes : lien pour choisir un nouveau mot de
 * passe (membre de l'équipe déjà activé, tutoiement).
 *
 * Les autres e-mails du module (invitation, lien de connexion) viennent de
 * `@/lib/emails`. Celui-ci est assemblé avec les mêmes briques
 * (`gabaritEmail`), en attendant d'y être rangé.
 */
import { APP_NAME } from "@planner/lib/constants";
import { salutation } from "@planner/lib/emails/commun";
import { echapper, gabaritEmail, paragraphe, type Email } from "@planner/lib/emails/gabarit";

export interface DonneesNouveauMotDePasse {
  /** Nom de la personne qui reçoit le lien. */
  nom: string;
  /** Lien à usage unique. */
  lien: string;
  /** Nom de l'administrateur qui envoie le lien. */
  envoyePar: string;
  joursValidite: number;
}

export function emailNouveauMotDePasse(d: DonneesNouveauMotDePasse): Email {
  const jours = `${d.joursValidite} jour${d.joursValidite > 1 ? "s" : ""}`;
  return {
    sujet: `Choisis un nouveau mot de passe pour ${APP_NAME}`,
    html: gabaritEmail({
      titre: "Choisis un nouveau mot de passe",
      apercu: `${d.envoyePar} t'envoie un lien pour choisir un nouveau mot de passe.`,
      tutoiement: true,
      corps:
        salutation(d.nom) +
        paragraphe(
          `${echapper(d.envoyePar)} t'envoie ce lien pour choisir un nouveau mot de passe sur ${echapper(APP_NAME)}.`,
        ) +
        paragraphe(
          "Ton mot de passe actuel reste valable tant que tu n'en as pas choisi un nouveau.",
        ),
      bouton: { libelle: "Choisir mon mot de passe", url: d.lien },
      note: `Ce lien est personnel, il ne sert qu'une fois et reste valable ${jours}. Si tu n'attendais pas ce message, tu peux l'ignorer.`,
    }),
  };
}
