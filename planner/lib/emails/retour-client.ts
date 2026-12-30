/**
 * Retours des clients : trois e-mails.
 *  - à l'équipe (tutoiement) : un client a écrit ; Claude propose une correction ;
 *  - au client (vouvoiement) : l'agence lui a répondu.
 */
import { fichePublication, salutation, type PublicationPourEmail } from "@planner/lib/emails/commun";
import { citation, echapper, gabaritEmail, paragraphe, type Email } from "@planner/lib/emails/gabarit";

/** Ce qu'il est encore possible de faire sur la publication. */
export type SituationRetour = "modifiable" | "deposee" | "publiee";

const PHRASES: Record<SituationRetour, string> = {
  modifiable: "La publication se corrige encore dans le Planner. Elle partira à l'heure prévue si personne ne la change.",
  deposee: "La publication est déjà déposée chez le réseau : pour la corriger, il faut d'abord la retirer là-bas.",
  publiee: "La publication est déjà en ligne : une correction se fait directement sur le réseau.",
};

interface Commun {
  /** Destinataire. */
  nom: string;
  marque: string;
  publication: PublicationPourEmail;
  /** Le retour l'a arrêtée : elle ne part pas sans une validation. */
  suspendue?: boolean;
  lien: string;
}

export interface DonneesRetourClient extends Commun {
  demandeur: string;
  message: string;
  situation: SituationRetour;
}

export function emailRetourClient(d: DonneesRetourClient): Email {
  return {
    sujet: `Retour client : ${d.marque}, ${d.publication.nom}`,
    html: gabaritEmail({
      titre: "Un client a fait un retour",
      apercu: `${d.demandeur} a écrit au sujet d'une publication de ${d.marque}.`,
      tutoiement: true,
      corps:
        salutation(d.nom) +
        paragraphe(`${echapper(d.demandeur)} a fait un retour sur cette publication.`) +
        citation(d.message) +
        fichePublication(d.marque, d.publication) +
        paragraphe(d.suspendue ? "La publication est arrêtée : elle ne partira pas tant que tu ne l'as pas validée." : PHRASES[d.situation]),
      bouton: { libelle: "Voir le retour", url: d.lien },
    }),
  };
}

export interface DonneesPropositionRetour extends Commun {
  demandeur: string;
  demande: string;
  resume: string;
  aLaMain: boolean;
  changements: readonly { libelle: string; avant: string; apres: string }[];
  nouveauxMedias: boolean;
  /** Il manque une précision : la question prête à envoyer. */
  question?: string | null;
}

export function emailPropositionRetour(d: DonneesPropositionRetour): Email {
  const changements = d.changements
    .map(
      (c) =>
        paragraphe(`<strong>${echapper(c.libelle)}, aujourd'hui :</strong>`) +
        citation(c.avant || "(vide)") +
        paragraphe(`<strong>${echapper(c.libelle)}, proposé :</strong>`) +
        citation(c.apres || "(vide)"),
    )
    .join("");
  if (d.question) {
    return {
      sujet: `Retour client, il manque une précision : ${d.marque}, ${d.publication.nom}`,
      html: gabaritEmail({
        titre: "Il manque une précision au client",
        apercu: d.resume,
        tutoiement: true,
        corps:
          salutation(d.nom) +
          paragraphe(`<strong>${echapper(d.demandeur)} a fait un retour sur ce post :</strong>`) +
          citation(d.demande) +
          paragraphe(`<strong>Ce qui manque :</strong> ${echapper(d.resume)}`) +
          paragraphe("<strong>La question que j'ai préparée :</strong>") +
          citation(d.question) +
          fichePublication(d.marque, d.publication) +
          paragraphe("Rien ne part sans toi : ouvre la publication, modifie la question si tu veux, puis envoie-la. Dès sa réponse, je prépare la correction."),
        bouton: { libelle: "Lire et envoyer la question", url: d.lien },
      }),
    };
  }
  return {
    sujet: `${d.aLaMain ? "À corriger à la main" : "Retour client, correction prête"} : ${d.marque}, ${d.publication.nom}`,
    html: gabaritEmail({
      titre: d.aLaMain ? "Un client a fait un retour : à toi de jouer" : "Un client a fait un retour, la correction est prête",
      apercu: d.resume,
      tutoiement: true,
      corps:
        salutation(d.nom) +
        paragraphe(`<strong>${echapper(d.demandeur)} a fait un retour sur ce post :</strong>`) +
        citation(d.demande) +
        paragraphe(`<strong>${d.aLaMain ? "Je ne peux pas le faire seul" : "Voici ce que j'ai préparé"} :</strong> ${echapper(d.resume)}`) +
        changements +
        (d.nouveauxMedias ? paragraphe("Les visuels changent aussi : ils se voient dans le Planner.") : "") +
        fichePublication(d.marque, d.publication) +
        (d.suspendue && !d.aLaMain ? paragraphe("La publication est arrêtée : sans ta validation, elle ne part pas.") : "") +
        paragraphe(
          d.aLaMain
            ? `Rien n'a été modifié.${d.suspendue ? " La publication est arrêtée : elle ne partira pas tant que tu ne l'as pas validée." : ""}`
            : "<strong>Est-ce que tu valides ?</strong> Si oui, le post est corrigé et part à l'heure prévue. Sinon, mets tes propres modifications : tu peux changer le texte avant de valider.",
        ),
      bouton: { libelle: d.aLaMain ? "Ouvrir la publication" : "Valider ou modifier", url: d.lien },
    }),
  };
}

export interface DonneesReponseAuClient extends Commun {
  message: string;
}

export function emailReponseAuClient(d: DonneesReponseAuClient): Email {
  return {
    sujet: `Réponse à votre retour : ${d.marque}`,
    html: gabaritEmail({
      titre: "Nous avons répondu à votre retour",
      apercu: "Votre agence vous a répondu au sujet d'une publication.",
      corps:
        salutation(d.nom) +
        paragraphe("Voici notre réponse au sujet de cette publication :") +
        citation(d.message) +
        fichePublication(d.marque, d.publication),
      bouton: { libelle: "Voir la publication", url: d.lien },
    }),
  };
}
