/**
 * Rappel de publication manuelle : à l'heure prévue, l'auteur reçoit tout ce
 * qu'il faut pour publier à la main (texte, médias, canal), puis clique sur
 * « Marquer comme publiée » (tutoiement).
 */
import { salutation, type PublicationPourEmail } from "@planner/lib/emails/commun";
import {
  citation,
  echapper,
  fiche,
  gabaritEmail,
  liste,
  paragraphe,
  type Email,
} from "@planner/lib/emails/gabarit";

export interface MediaPourEmail {
  nom: string;
  url: string;
}

export interface DonneesRappelPublicationManuelle {
  nom: string;
  marque: string;
  publication: PublicationPourEmail;
  /** Réseau en clair (« Site web »). */
  reseau: string;
  /** Libellé du canal. */
  canal: string;
  /** Format en clair (« Article »). */
  format: string;
  /** Titre propre au canal (article, vidéo), s'il y en a un. */
  titre?: string | null;
  /** Texte à publier sur ce canal. */
  texte: string;
  medias: MediaPourEmail[];
  /** Réglages à reprendre à la main (couverture, lieu, déclaration IA…). */
  reglages?: { libelle: string; valeur: string }[];
  premierCommentaire?: string | null;
  lien: string;
}

export function emailRappelPublicationManuelle(d: DonneesRappelPublicationManuelle): Email {
  const medias =
    d.medias.length > 0
      ? paragraphe("<strong>Médias à joindre :</strong>") +
        liste(
          d.medias.map(
            (m) => `<a href="${echapper(m.url)}" style="color:#2350C9;">${echapper(m.nom)}</a>`,
          ),
        )
      : "";
  return {
    sujet: `À publier maintenant : ${d.marque}, ${d.reseau}`,
    html: gabaritEmail({
      titre: "C'est l'heure de publier à la main",
      apercu: `${d.marque} : ${d.publication.nom}, sur ${d.reseau}.`,
      tutoiement: true,
      corps:
        salutation(d.nom) +
        paragraphe("Cette publication se fait à la main sur ce canal. Voici tout ce qu'il te faut.") +
        fiche([
          { libelle: "Client", valeur: d.marque },
          { libelle: "Canal", valeur: `${d.reseau} · ${d.canal}` },
          { libelle: "Format", valeur: d.format },
          { libelle: "Date prévue", valeur: d.publication.quand ?? "" },
          { libelle: "Titre", valeur: d.titre ?? "" },
        ]) +
        (d.texte.trim()
          ? paragraphe("<strong>Texte à publier :</strong>") + citation(d.texte)
          : "") +
        medias +
        (d.reglages?.length
          ? paragraphe("<strong>Réglages à reprendre :</strong>") + fiche(d.reglages)
          : "") +
        (d.premierCommentaire?.trim()
          ? paragraphe("<strong>Premier commentaire :</strong>") + citation(d.premierCommentaire)
          : "") +
        paragraphe(
          "Une fois la publication en ligne, ouvre-la dans le Planner et clique sur « Marquer comme publiée ».",
        ),
      bouton: { libelle: "Ouvrir la publication", url: d.lien },
    }),
  };
}
