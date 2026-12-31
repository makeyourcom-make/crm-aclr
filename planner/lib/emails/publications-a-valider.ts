/**
 * Publications envoyées en validation : e-mail au contact du client
 * (vouvoiement).
 */
import { JOURS_SANS_VALIDATION } from "@planner/lib/blog/delai";
import { NOM_AGENCE } from "@planner/lib/constants";
import { lignePublication, salutation, type PublicationPourEmail } from "@planner/lib/emails/commun";
import { echapper, gabaritEmail, liste, paragraphe, type Email } from "@planner/lib/emails/gabarit";

export interface DonneesPublicationsAValider {
  nom: string;
  /** Nom du client (marque). */
  marque: string;
  publications: PublicationPourEmail[];
  /** Lien vers l'espace de validation. */
  lien: string;
  /** Accord d'office tant d'heures avant la date, sans réponse du client ; null : jamais. */
  accordAutomatique?: number | null;
}

export function emailPublicationsAValider(d: DonneesPublicationsAValider): Email {
  const nb = d.publications.length;
  const une = nb <= 1;
  const articles = d.publications.filter((p) => p.article).length;
  const partSeule = Boolean(d.accordAutomatique) || articles > 0;
  const promesse = partSeule
    ? "Vous pouvez la relire avant sa mise en ligne."
    : "Elle ne sera mise en ligne qu'avec votre accord.";
  const promesses = partSeule
    ? "Vous pouvez les relire avant leur mise en ligne."
    : "Elles ne seront mises en ligne qu'avec votre accord.";
  return {
    sujet: une
      ? `Une publication à valider pour ${d.marque}`
      : `${nb} publications à valider pour ${d.marque}`,
    html: gabaritEmail({
      titre: une
        ? "Une publication attend votre accord"
        : `${nb} publications attendent votre accord`,
      apercu: une
        ? `${d.publications[0]?.nom ?? "Une publication"} : votre accord est attendu.`
        : `Votre accord est attendu pour ${nb} publications.`,
      corps:
        salutation(d.nom) +
        paragraphe(
          une
            ? `L'agence ${echapper(NOM_AGENCE)} a préparé une publication pour ${echapper(d.marque)}. ${promesse}`
            : `L'agence ${echapper(NOM_AGENCE)} a préparé ${nb} publications pour ${echapper(d.marque)}. ${promesses}`,
        ) +
        liste(d.publications.map(lignePublication)) +
        paragraphe(
          "Dans votre espace, vous pouvez approuver chaque publication ou demander une modification.",
        ),
      bouton: {
        libelle: une ? "Voir la publication" : "Voir les publications",
        url: d.lien,
      },
      note: d.accordAutomatique
        ? `Sans réponse de votre part ${d.accordAutomatique} heures avant la date prévue, la publication est considérée comme validée et part à la date prévue.`
        : articles > 0
          ? `Sans réponse de votre part, un article de blog est mis en ligne ${JOURS_SANS_VALIDATION} jours après la date prévue.${articles < nb ? " Les autres publications restent en attente de votre accord." : ""}`
          : "Sans réponse de votre part à l'heure prévue, la publication reste en attente : rien n'est mis en ligne sans votre accord.",
    }),
  };
}
