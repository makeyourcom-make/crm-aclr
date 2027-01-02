/**
 * Retours des clients : trois e-mails.
 *  - à l'équipe (tutoiement) : un client a écrit ; Claude propose une correction ;
 *  - au client (vouvoiement) : l'agence lui a répondu.
 */
import { fichePublication, salutation, type PublicationPourEmail } from "@planner/lib/emails/commun";
import { citation, echapper, gabaritEmail, paragraphe, type Email } from "@planner/lib/emails/gabarit";
import { demandeDuClient, etape, publicationActuelle, visuelsCorriges, type TextePourEmail, type VisuelPourEmail } from "@planner/lib/emails/visuels";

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

/** Ce que l'équipe voit de la publication dans l'e-mail (section 107). */
interface Montree {
  visuels: readonly VisuelPourEmail[];
  textes: readonly TextePourEmail[];
  /** Le site qui sert les images réduites. */
  origine: string;
}

export interface DonneesRetourClient extends Commun, Montree {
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
        fichePublication(d.marque, d.publication) +
        etape(1, "La publication aujourd'hui") +
        publicationActuelle(d.visuels, d.textes, d.origine) +
        etape(2, `Ce que demande ${d.demandeur}`) +
        demandeDuClient(d.message, d.origine) +
        paragraphe(d.suspendue ? "La publication est arrêtée : elle ne partira pas tant que tu ne l'as pas validée." : PHRASES[d.situation]),
      bouton: { libelle: "Voir le retour", url: d.lien },
    }),
  };
}

export interface DonneesPropositionRetour extends Commun, Montree {
  demandeur: string;
  demande: string;
  resume: string;
  aLaMain: boolean;
  changements: readonly { libelle: string; avant: string; apres: string }[];
  /** Les visuels après correction, dans l'ordre ; null : inchangés. */
  nouveauxVisuels: readonly VisuelPourEmail[] | null;
  /** Il manque une précision : la question prête à envoyer. */
  question?: string | null;
}

export function emailPropositionRetour(d: DonneesPropositionRetour): Email {
  const debut =
    salutation(d.nom) +
    paragraphe(`${echapper(d.demandeur)} a fait un retour sur cette publication.`) +
    fichePublication(d.marque, d.publication) +
    etape(1, "La publication aujourd'hui") +
    publicationActuelle(d.visuels, d.textes, d.origine) +
    etape(2, `Ce que demande ${d.demandeur}`) +
    demandeDuClient(d.demande, d.origine);
  if (d.question) {
    return {
      sujet: `Retour client, il manque une précision : ${d.marque}, ${d.publication.nom}`,
      html: gabaritEmail({
        titre: "Il manque une précision au client",
        apercu: d.resume,
        tutoiement: true,
        corps:
          debut +
          etape(3, "La question à lui envoyer") +
          paragraphe(`<strong>Ce qui manque :</strong> ${echapper(d.resume)}`) +
          citation(d.question) +
          paragraphe("Rien ne part sans toi : ouvre la publication, modifie la question si tu veux, puis envoie-la. Dès sa réponse, je prépare la correction."),
        bouton: { libelle: "Lire et envoyer la question", url: d.lien },
      }),
    };
  }
  const changements = d.changements
    .map(
      (c) =>
        paragraphe(`<strong>${echapper(c.libelle)}, avant :</strong>`) +
        citation(c.avant || "(vide)") +
        paragraphe(`<strong>${echapper(c.libelle)}, après :</strong>`) +
        citation(c.apres || "(vide)"),
    )
    .join("");
  const corrige =
    etape(3, "La nouvelle publication") +
    (d.nouveauxVisuels ? visuelsCorriges(d.visuels, d.nouveauxVisuels, d.origine) : d.visuels.length > 0 ? paragraphe("Les visuels ne changent pas.") : "") +
    (changements || paragraphe("Le texte ne change pas.")) +
    paragraphe(`<strong>Ce que j'ai fait :</strong> ${echapper(d.resume)}`) +
    (d.suspendue ? paragraphe("La publication est arrêtée : sans ta validation, elle ne part pas.") : "") +
    paragraphe("<strong>Est-ce que tu valides ?</strong> Si oui, le post est corrigé et part à l'heure prévue. Sinon, mets tes propres modifications : tu peux changer le texte avant de valider.");
  const aLaMain =
    etape(3, "À faire par toi") +
    paragraphe(echapper(d.resume)) +
    paragraphe(`Rien n'a été modifié.${d.suspendue ? " La publication est arrêtée : elle ne partira pas tant que tu ne l'as pas validée." : ""}`);
  return {
    sujet: `${d.aLaMain ? "À corriger à la main" : "Retour client, correction prête"} : ${d.marque}, ${d.publication.nom}`,
    html: gabaritEmail({
      titre: d.aLaMain ? "Un client a fait un retour : à toi de jouer" : "Un client a fait un retour, la correction est prête",
      apercu: d.resume,
      tutoiement: true,
      corps: debut + (d.aLaMain ? aLaMain : corrige),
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
