/**
 * Le client a demandé une modification : e-mail à l'équipe (tutoiement).
 */
import { fichePublication, salutation, type PublicationPourEmail } from "@planner/lib/emails/commun";
import { citation, echapper, gabaritEmail, paragraphe, type Email } from "@planner/lib/emails/gabarit";

export interface DonneesModificationDemandee {
  /** Destinataire (membre de l'équipe). */
  nom: string;
  marque: string;
  publication: PublicationPourEmail;
  /** Personne qui demande la modification. */
  demandeur: string;
  /** Sa demande, telle qu'elle l'a écrite. */
  commentaire: string;
  /** Lien vers la publication dans le Planner. */
  lien: string;
}

export function emailModificationDemandee(d: DonneesModificationDemandee): Email {
  return {
    sujet: `Modification demandée : ${d.marque}, ${d.publication.nom}`,
    html: gabaritEmail({
      titre: "Une modification est demandée",
      apercu: `${d.demandeur} demande une modification pour ${d.marque}.`,
      tutoiement: true,
      corps:
        salutation(d.nom) +
        paragraphe(
          `${echapper(d.demandeur)} demande une modification sur cette publication. Elle ne partira pas tant qu'elle n'est pas corrigée puis renvoyée en validation.`,
        ) +
        fichePublication(d.marque, d.publication) +
        paragraphe("<strong>Sa demande :</strong>") +
        citation(d.commentaire),
      bouton: { libelle: "Ouvrir la publication", url: d.lien },
    }),
  };
}
