/** « Ce qui a été fait » (contrat, section 64) : domaines et lignes. Fichier pur. */
export const DOMAINES_FAIT = ["site", "blog", "referencement", "fiches", "reseaux", "publicite", "autre"] as const;
export type DomaineFait = (typeof DOMAINES_FAIT)[number];
export const LIBELLE_DOMAINE: Record<DomaineFait, string> = {
  site: "Site internet",
  blog: "Blog",
  referencement: "Référencement",
  fiches: "Fiches Google",
  reseaux: "Réseaux sociaux",
  publicite: "Publicité",
  autre: "Autre",
};

/** Une ligne de « Ce qui a été fait ». */
export interface LigneFait {
  /** Identifiant d'une action notée ; null pour une ligne tirée des publications ou des réponses. */
  id: string | null;
  domaine: DomaineFait;
  texte: string;
  /** Jour de l'action (ISO 8601) ; null pour un total sur la période. */
  le: string | null;
  lien: string | null;
  /** L'entité concernée, quand la liste en réunit plusieurs (total du groupe d'un client). */
  entite?: string;
}
