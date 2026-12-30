/**
 * Le retour préécrit d'un client sur une publication (contrat Planner, section 100) :
 * le réseau, ce qui ne va pas, une réponse par point. Le message se suffit à
 * lui-même : l'agence, l'e-mail et l'agent qui prépare la correction le lisent tel quel.
 * Sans base : utilisable dans le navigateur.
 */
export const POINTS_RETOUR = [
  { cle: "texte", bouton: "Le texte", titre: "Texte", question: "Quelle phrase changer, et par quoi ?", exemple: "Exemple : remplacer « à louer » par « à vendre »." },
  { cle: "visuel", bouton: "Le visuel", titre: "Visuel", question: "Qu'est-ce qu'il faut adapter sur l'image ou la vidéo ?", exemple: "Exemple : sur la 2e image, mettre une photo plus lumineuse." },
  { cle: "date", bouton: "La date ou l'heure", titre: "Date et heure", question: "Quel jour et quelle heure préférez-vous ?", exemple: "Exemple : le jeudi 14 janvier à 18h." },
  { cle: "autre", bouton: "Autre chose", titre: "Autre", question: "Dites-nous tout.", exemple: "Exemple : une suggestion, une idée, une précision." },
] as const;
export type PointRetour = (typeof POINTS_RETOUR)[number]["cle"];

export interface SaisieRetour {
  /** Vide : tous les réseaux de la publication. */
  reseaux: readonly string[];
  points: readonly PointRetour[];
  reponses: Partial<Record<PointRetour, string>>;
}
export const RETOUR_VIDE: SaisieRetour = { reseaux: [], points: [], reponses: {} };

export function composerRetour(quand: string, reseauxDeLaPublication: readonly string[], s: SaisieRetour): { texte: string } | { erreur: string } {
  if (s.points.length === 0) return { erreur: "Choisissez ce qu'il faut changer : le texte, le visuel, la date ou autre chose." };
  const lignes: string[] = [];
  for (const p of POINTS_RETOUR) {
    if (!s.points.includes(p.cle)) continue;
    const reponse = (s.reponses[p.cle] ?? "").trim();
    if (reponse.length < 2) return { erreur: `${p.titre} : dites-nous en quelques mots ce qu'il faut changer.` };
    lignes.push(`${p.titre} : ${reponse}`);
  }
  const choisis = reseauxDeLaPublication.filter((r) => s.reseaux.includes(r));
  const tous = choisis.length === 0 || choisis.length === reseauxDeLaPublication.length;
  const reseau = tous && reseauxDeLaPublication.length > 1 ? `tous (${reseauxDeLaPublication.join(", ")})` : (tous ? reseauxDeLaPublication : choisis).join(", ");
  return { texte: [`Publication : ${quand}`, `Réseau : ${reseau}`, ...lignes].join("\n") };
}
