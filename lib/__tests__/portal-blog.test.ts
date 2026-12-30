import { describe, expect, it } from "vitest";

import { anneesDuPlan, etatBlog, lisible } from "../portal-blog-regles";
import { entreprisesRegardees } from "../portal-groupe-regles";

describe("Mon blog : état d'un article pour le client", () => {
  it("sans article, montre le sujet à venir", () => {
    expect(etatBlog("Vitrophanie", null)).toBe("a_venir");
    expect(etatBlog("", null)).toBe("a_definir");
    expect(etatBlog("Vitrophanie", { statut: "ANNULE", validation: "NON_REQUISE" })).toBe("a_venir");
  });
  it("ne laisse jamais lire un brouillon ni un article pas encore envoyé au client", () => {
    for (const a of [
      { statut: "BROUILLON", validation: "NON_REQUISE" },
      { statut: "ERREUR", validation: "APPROUVEE" },
      { statut: "PROGRAMME", validation: "A_ENVOYER" },
    ]) {
      expect(etatBlog("x", a)).toBe("preparation");
      expect(lisible(etatBlog("x", a))).toBe(false);
    }
  });
  it("suit la validation puis la mise en ligne", () => {
    const programme = (validation: string) => etatBlog("x", { statut: "PROGRAMME", validation });
    expect(programme("EN_ATTENTE")).toBe("a_valider");
    expect(programme("MODIFS_DEMANDEES")).toBe("correction");
    expect(programme("APPROUVEE")).toBe("programme");
    expect(programme("NON_REQUISE")).toBe("programme");
    expect(etatBlog("x", { statut: "PUBLIE", validation: "APPROUVEE" })).toBe("en_ligne");
  });
  it("écrit l'année du plan", () => {
    expect(anneesDuPlan(["2027-01-01", "2027-12-01"])).toBe("2027");
    expect(anneesDuPlan(["2027-06-01", "2028-05-01"])).toBe("2027 - 2028");
  });
});

describe("Société choisie dans le menu", () => {
  const deux = [
    { id: "fb", nom: "FB", marques: null },
    { id: "lp", nom: "LaPochette", marques: null },
  ];
  it("montre toutes les sociétés, ou celle choisie", () => {
    expect(entreprisesRegardees(deux, undefined)).toEqual(deux);
    expect(entreprisesRegardees(deux, "lp")).toEqual([deux[1]]);
  });
  it("ignore une société qui n'est pas au client", () => {
    expect(entreprisesRegardees(deux, "autre-client")).toEqual(deux);
    expect(entreprisesRegardees([deux[0]], "lp")).toEqual([deux[0]]);
  });
});
