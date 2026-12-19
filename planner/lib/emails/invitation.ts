/**
 * Invitation à rejoindre le Planner.
 *
 * - Contact d'un client : vouvoiement, accès à son espace de validation.
 * - Membre de l'équipe : tutoiement.
 */
import { APP_NAME, NOM_AGENCE } from "@planner/lib/constants";
import { salutation } from "@planner/lib/emails/commun";
import { echapper, gabaritEmail, paragraphe, type Email } from "@planner/lib/emails/gabarit";

export interface DonneesInvitation {
  /** Nom de la personne invitée. */
  nom: string;
  /** Lien d'activation (à usage unique). */
  lien: string;
  /** Nom de la personne qui invite. */
  invitePar: string;
  /** Vrai pour un membre de l'équipe, faux pour un contact client. */
  pourEquipe: boolean;
  /** Clients concernés (contact client). */
  clients?: string[];
  /** Durée de validité du lien, en jours. */
  joursValidite: number;
}

function enumerer(noms: string[]): string {
  if (noms.length <= 1) return noms.join("");
  return `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
}

export function emailInvitation(d: DonneesInvitation): Email {
  const jours = `${d.joursValidite} jour${d.joursValidite > 1 ? "s" : ""}`;

  if (d.pourEquipe) {
    return {
      sujet: `${d.invitePar} t'invite sur ${APP_NAME}`,
      html: gabaritEmail({
        titre: `Bienvenue dans l'équipe sur ${APP_NAME}`,
        apercu: `${d.invitePar} t'a créé un compte. Active-le en un clic.`,
        tutoiement: true,
        corps:
          salutation(d.nom) +
          paragraphe(
            `${echapper(d.invitePar)} t'a créé un compte sur ${echapper(APP_NAME)}, l'outil où ${echapper(NOM_AGENCE)} prépare, fait valider et publie les publications des clients.`,
          ) +
          paragraphe("Active ton compte pour choisir ton mot de passe et commencer."),
        bouton: { libelle: "Activer mon compte", url: d.lien },
        note: `Ce lien est personnel, il ne sert qu'une fois et reste valable ${jours}.`,
      }),
    };
  }

  const clients = (d.clients ?? []).filter((c) => c.trim() !== "");
  const pour = clients.length > 0 ? ` de ${echapper(enumerer(clients))}` : "";
  return {
    sujet: `${NOM_AGENCE} vous invite à valider vos publications`,
    html: gabaritEmail({
      titre: "Votre espace de validation est prêt",
      apercu: "Consultez et validez vos publications avant leur mise en ligne.",
      corps:
        salutation(d.nom) +
        paragraphe(
          `${echapper(d.invitePar)}, de l'agence ${echapper(NOM_AGENCE)}, vous invite à consulter et à valider les publications${pour} avant leur mise en ligne.`,
        ) +
        paragraphe(
          "Dans votre espace, vous voyez chaque publication telle qu'elle paraîtra. Vous pouvez l'approuver, demander une modification ou laisser un commentaire.",
        ),
      bouton: { libelle: "Ouvrir mon espace", url: d.lien },
      note: `Ce lien vous est personnel, il ne sert qu'une fois et reste valable ${jours}. Aucun mot de passe n'est nécessaire : vous recevrez un nouveau lien à chaque connexion.`,
    }),
  };
}
