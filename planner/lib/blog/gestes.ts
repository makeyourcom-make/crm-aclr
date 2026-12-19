/**
 * Gestes de la barre d'outils de l'éditeur d'article (contrat, section 24) :
 * poser un repère de mise en forme autour de la sélection, en tête de ligne,
 * ou comme bloc à part. Fichier pur.
 */

export type Geste =
  | { type: "entourer"; avant: string; apres: string; defaut: string }
  | { type: "ligne"; debut: string; defaut: string }
  | { type: "bloc"; texte: string };

/** Applique un geste de la barre d'outils au texte, autour de la sélection. Rend le texte et la nouvelle sélection. */
export function appliquerGeste(texte: string, debut: number, fin: number, geste: Geste): { texte: string; debut: number; fin: number } {
  const choisi = texte.slice(debut, fin);
  if (geste.type === "entourer") {
    const contenu = choisi || geste.defaut;
    const suivant = `${texte.slice(0, debut)}${geste.avant}${contenu}${geste.apres}${texte.slice(fin)}`;
    return { texte: suivant, debut: debut + geste.avant.length, fin: debut + geste.avant.length + contenu.length };
  }
  if (geste.type === "ligne") {
    // Chaque ligne touchée par la sélection reçoit le repère en tête.
    const debutLigne = texte.lastIndexOf("\n", debut - 1) + 1;
    const finLigne = texte.indexOf("\n", fin);
    const jusque = finLigne === -1 ? texte.length : finLigne;
    const lignes = (texte.slice(debutLigne, jusque) || geste.defaut).split("\n");
    const marquees = lignes
      .map((ligne, i) => `${geste.debut === "1. " ? `${i + 1}. ` : geste.debut}${ligne.replace(/^(#{1,3}\s+|[-*•]\s+|\d{1,3}[.)]\s+|>\s?)/, "")}`)
      .join("\n");
    const suivant = `${texte.slice(0, debutLigne)}${marquees}${texte.slice(jusque)}`;
    return { texte: suivant, debut: debutLigne, fin: debutLigne + marquees.length };
  }
  // Un bloc vit sur ses propres lignes, séparé du reste par une ligne vide.
  const avant = texte.slice(0, debut).replace(/\s+$/, "");
  const apres = texte.slice(fin).replace(/^\s+/, "");
  const suivant = `${avant}${avant ? "\n\n" : ""}${geste.texte}${apres ? "\n\n" : "\n"}${apres}`;
  const position = avant.length + (avant ? 2 : 0) + geste.texte.length;
  return { texte: suivant, debut: position, fin: position };
}
