/** Phrases des tuiles de statistiques, les mêmes pour l'équipe et pour le client. Fichier pur. */
import { RESEAUX } from "@planner/lib/reseaux";
import { libelleJour } from "@planner/lib/statistiques/criteres";
import type { LigneCompte } from "@planner/lib/statistiques/lecture";

/**
 * Ce que compte la tuile « Publications ». Facebook, Instagram et YouTube donnent
 * toutes les publications parues ; ailleurs, on ne connaît que celles du Planner.
 */
export function detailPublications(
  comptes: readonly Pick<LigneCompte, "reseau" | "publicationsDepuis">[],
  debut: string,
  duree: string,
): string {
  const complets = comptes.filter((c) => c.publicationsDepuis !== null);
  if (complets.length === 0) return `mises en ligne avec MYC Planner, ${duree}`;
  const depuis = complets.map((c) => c.publicationsDepuis as string).sort().at(-1) as string;
  const quand = depuis > debut ? `${duree}, toutes comptées depuis le ${libelleJour(depuis)}` : duree;
  if (complets.length === comptes.length) return `parues sur les comptes, ${quand}`;
  const reseaux = [...new Set(complets.map((c) => RESEAUX[c.reseau].libelle))].join(", ");
  return `toutes celles de ${reseaux} ; ailleurs, celles de MYC Planner · ${quand}`;
}
