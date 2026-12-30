import type { PublicationEspace } from "@/lib/planner-espace";

export interface TexteReseau {
  /** Réseaux qui reçoivent exactement ce texte. */
  reseaux: string[];
  titre: string | null;
  texte: string;
}

/**
 * Ce que chaque réseau publiera, tel quel : un compte sans texte à lui reprend le texte commun.
 * Des réseaux au même texte sont réunis ; une story sans texte n'apparaît pas. Pur, testé.
 */
export function textesParReseau(p: Pick<PublicationEspace, "texte" | "reseaux">, nom: (reseau: string) => string): TexteReseau[] {
  const groupes: TexteReseau[] = [];
  for (const r of p.reseaux) {
    const texte = (r.texte?.trim() || p.texte).trim();
    const titre = r.titre?.trim() || null;
    if (!texte && !titre) continue;
    const pareil = groupes.find((g) => g.texte === texte && g.titre === titre);
    const reseau = nom(r.reseau);
    if (!pareil) groupes.push({ reseaux: [reseau], titre, texte });
    else if (!pareil.reseaux.includes(reseau)) pareil.reseaux.push(reseau);
  }
  return groupes;
}
