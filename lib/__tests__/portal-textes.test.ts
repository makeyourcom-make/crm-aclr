import { describe, expect, it } from "vitest";

import { textesParReseau } from "../portal-textes";

const r = (reseau: string, texte: string | null, titre: string | null = null, format = "PUBLICATION") => ({ reseau, compte: "c", format, texte, titre, urlPublique: null });
const nom = (x: string) => x.toLowerCase();

describe("textes d'une publication, réseau par réseau", () => {
  it("montre le texte propre de chaque réseau, même sans texte commun", () => {
    expect(textesParReseau({ texte: "", reseaux: [r("INSTAGRAM", "Un"), r("FACEBOOK", "Deux")] }, nom)).toEqual([
      { reseaux: ["instagram"], titre: null, texte: "Un" },
      { reseaux: ["facebook"], titre: null, texte: "Deux" },
    ]);
  });
  it("réunit les réseaux au même texte, et reprend le texte commun", () => {
    expect(textesParReseau({ texte: "Commun", reseaux: [r("INSTAGRAM", null), r("FACEBOOK", "Commun"), r("LINKEDIN", "Autre")] }, nom)).toEqual([
      { reseaux: ["instagram", "facebook"], titre: null, texte: "Commun" },
      { reseaux: ["linkedin"], titre: null, texte: "Autre" },
    ]);
  });
  it("garde le titre d'une vidéo et ignore une story sans texte", () => {
    expect(textesParReseau({ texte: "", reseaux: [r("YOUTUBE", "Desc", "Titre"), r("INSTAGRAM", null, null, "STORY")] }, nom)).toEqual([
      { reseaux: ["youtube"], titre: "Titre", texte: "Desc" },
    ]);
  });
});
