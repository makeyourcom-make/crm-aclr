/**
 * Une publication a échoué, en tout ou en partie : e-mail à l'équipe
 * (tutoiement). Le message d'erreur est donné en clair, avec quoi faire.
 */
import { fichePublication, salutation, type PublicationPourEmail } from "@planner/lib/emails/commun";
import { echapper, gabaritEmail, liste, paragraphe, type Email } from "@planner/lib/emails/gabarit";

export interface EchecCible {
  /** Réseau en clair (« Facebook »). */
  reseau: string;
  /** Libellé du canal. */
  canal: string;
  /** Message d'erreur en clair. */
  message: string;
}

export interface DonneesEchecPublication {
  nom: string;
  marque: string;
  publication: PublicationPourEmail;
  /** Vrai si une partie des réseaux a bien publié. */
  partielle: boolean;
  echecs: EchecCible[];
  lien: string;
}

export function emailEchecPublication(d: DonneesEchecPublication): Email {
  const combien =
    d.echecs.length > 1 ? `${d.echecs.length} réseaux en échec` : "un réseau en échec";
  return {
    sujet: d.partielle
      ? `Publiée en partie : ${d.marque}, ${d.publication.nom}`
      : `Échec de publication : ${d.marque}, ${d.publication.nom}`,
    html: gabaritEmail({
      titre: d.partielle
        ? "Une publication n'est partie qu'en partie"
        : "Une publication a échoué",
      apercu: `${d.marque} : ${combien}.`,
      tutoiement: true,
      corps:
        salutation(d.nom) +
        paragraphe(
          d.partielle
            ? "Cette publication est en ligne sur une partie des réseaux, mais pas sur tous."
            : "Cette publication n'a pas pu être mise en ligne.",
        ) +
        fichePublication(d.marque, d.publication) +
        paragraphe("<strong>Ce qui s'est passé :</strong>") +
        liste(
          d.echecs.map(
            (e) =>
              `<strong>${echapper(e.reseau)}</strong> (${echapper(e.canal)})<br>${echapper(e.message)}`,
          ),
        ) +
        paragraphe(
          "Ouvre la publication pour corriger ce qui doit l'être, puis relance l'envoi sur les réseaux en échec.",
        ),
      bouton: { libelle: "Ouvrir la publication", url: d.lien },
    }),
  };
}
