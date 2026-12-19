/**
 * Une publication vient d'être approuvée : e-mail à son auteur (tutoiement).
 */
import { fichePublication, salutation, type PublicationPourEmail } from "@planner/lib/emails/commun";
import { echapper, gabaritEmail, paragraphe, type Email } from "@planner/lib/emails/gabarit";

export interface DonneesPublicationApprouvee {
  /** Destinataire (auteur de la publication). */
  nom: string;
  marque: string;
  publication: PublicationPourEmail;
  /** Personne qui a approuvé. */
  approbateur: string;
  /** Vrai si l'accord a été saisi par l'équipe (accord reçu par téléphone, par exemple). */
  interne: boolean;
  lien: string;
}

export function emailPublicationApprouvee(d: DonneesPublicationApprouvee): Email {
  const suite = d.publication.quand
    ? `Elle partira à l'heure prévue : ${echapper(d.publication.quand)}.`
    : "Il lui manque encore une date : choisis-en une pour qu'elle parte.";
  return {
    sujet: `Approuvée : ${d.marque}, ${d.publication.nom}`,
    html: gabaritEmail({
      titre: "Publication approuvée",
      apercu: `${d.approbateur} a approuvé une publication pour ${d.marque}.`,
      tutoiement: true,
      corps:
        salutation(d.nom) +
        paragraphe(
          d.interne
            ? `${echapper(d.approbateur)} a enregistré l'accord du client pour cette publication.`
            : `${echapper(d.approbateur)} a approuvé cette publication.`,
        ) +
        fichePublication(d.marque, d.publication) +
        paragraphe(suite),
      bouton: { libelle: "Ouvrir la publication", url: d.lien },
    }),
  };
}
