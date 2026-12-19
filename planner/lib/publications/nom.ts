/**
 * Nom affichable d'une publication : son libellé interne, sinon le début de
 * son texte. Fichier pur.
 */
import { tronquer } from "@planner/lib/texte";

export function nomPublication(
  publication: { titre?: string | null; texte?: string | null },
  longueur = 60,
): string {
  const titre = (publication.titre ?? "").trim();
  if (titre) return tronquer(titre, longueur);
  const texte = (publication.texte ?? "").replace(/\s+/g, " ").trim();
  if (texte) return tronquer(texte, longueur);
  return "Publication sans titre";
}
