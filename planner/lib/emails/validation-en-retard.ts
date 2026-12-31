/**
 * L'heure prévue est passée sans validation : e-mail à l'équipe (tutoiement).
 * La publication n'est pas partie, et elle n'est pas abandonnée non plus.
 */
import { fichePublication, salutation, type PublicationPourEmail } from "@planner/lib/emails/commun";
import { JOURS_SANS_VALIDATION } from "@planner/lib/blog/delai";
import { gabaritEmail, paragraphe, type Email } from "@planner/lib/emails/gabarit";

export interface DonneesValidationEnRetard {
  nom: string;
  marque: string;
  publication: PublicationPourEmail;
  lien: string;
}

export function emailValidationEnRetard(d: DonneesValidationEnRetard): Email {
  return {
    sujet: `Validation en retard : ${d.marque}, ${d.publication.nom}`,
    html: gabaritEmail({
      titre: "Validation en retard : rien n'est parti",
      apercu: `${d.marque} : l'heure prévue est passée sans l'accord du client.`,
      tutoiement: true,
      corps:
        salutation(d.nom) +
        paragraphe(
          "L'heure prévue pour cette publication est passée, mais le client ne l'a pas encore validée. Elle n'a donc pas été mise en ligne.",
        ) +
        fichePublication(d.marque, d.publication) +
        paragraphe(
          d.publication.article
            ? `Sans validation, cet article sera mis en ligne tout seul ${JOURS_SANS_VALIDATION} jours après sa date prévue. Pour l'empêcher, annule-le ou remets-le en brouillon.`
            : "Trois possibilités : relancer le client, enregistrer son accord s'il te l'a donné de vive voix, ou choisir une nouvelle date.",
        ),
      bouton: { libelle: "Ouvrir la publication", url: d.lien },
    }),
  };
}
