/**
 * Éléments partagés par les gabarits d'e-mails.
 */
import { echapper, extrait, fiche, paragraphe } from "@planner/lib/emails/gabarit";

/** Ce qu'un e-mail a besoin de savoir d'une publication. Tout est du texte brut. */
export interface PublicationPourEmail {
  /** Nom affichable : libellé interne, sinon début du texte. */
  nom: string;
  /** Date et heure déjà mises en forme dans le fuseau de la marque ; null sans date. */
  quand: string | null;
  /** Réseaux visés, en clair (« Instagram, Facebook »). */
  reseaux: string;
  /** Texte de la publication. */
  texte: string;
  /** Un article de blog : sans validation, il part tout seul dix jours après sa date (section 106). */
  article?: boolean;
}

/** « Bonjour Camille, » (ou « Bonjour, » sans nom). */
export function salutation(nom: string | null | undefined): string {
  const prenom = (nom ?? "").trim().split(/\s+/)[0] ?? "";
  return paragraphe(prenom ? `Bonjour ${echapper(prenom)},` : "Bonjour,");
}

/** Fiche d'une publication : client, date, réseaux. */
export function fichePublication(marque: string, publication: PublicationPourEmail): string {
  return fiche([
    { libelle: "Client", valeur: marque },
    { libelle: "Publication", valeur: publication.nom },
    { libelle: "Date prévue", valeur: publication.quand ?? "Pas encore de date" },
    { libelle: "Réseaux", valeur: publication.reseaux },
  ]);
}

/** Une ligne de liste pour une publication : nom en gras, date, réseaux, extrait. */
export function lignePublication(publication: PublicationPourEmail): string {
  const details = [publication.quand, publication.reseaux].filter(Boolean).join(" · ");
  const apercu = extrait(publication.texte, 140);
  return (
    `<strong>${echapper(publication.nom)}</strong>` +
    (details ? `<br><span style="color:#5B6478;font-size:13px;">${echapper(details)}</span>` : "") +
    (apercu && apercu !== publication.nom
      ? `<br><span style="color:#5B6478;font-size:13px;">${echapper(apercu)}</span>`
      : "")
  );
}
