import { describe, expect, it } from "vitest";

import { composerRetour, RETOUR_VIDE } from "../portal-retour";

const QUAND = "Vendredi 8 janvier à 11h00";
const DEUX = ["Instagram", "Facebook"];

describe("retour préécrit d'un client", () => {
  it("dit la publication, le réseau et chaque point, toujours dans le même ordre", () => {
    expect(
      composerRetour(QUAND, DEUX, { reseaux: ["Facebook"], points: ["visuel", "texte"], reponses: { texte: " Mettre CHF ", visuel: "Plus clair", autre: "ignoré" } }),
    ).toEqual({ texte: "Publication : Vendredi 8 janvier à 11h00\nRéseau : Facebook\nTexte : Mettre CHF\nVisuel : Plus clair" });
  });

  it("aucun réseau choisi, ou tous : tous les réseaux ; un seul réseau : son nom", () => {
    const s = { ...RETOUR_VIDE, points: ["autre"] as const, reponses: { autre: "Bravo" } };
    expect(composerRetour(QUAND, DEUX, s)).toMatchObject({ texte: expect.stringContaining("Réseau : tous (Instagram, Facebook)") });
    expect(composerRetour(QUAND, DEUX, { ...s, reseaux: DEUX })).toMatchObject({ texte: expect.stringContaining("Réseau : tous") });
    expect(composerRetour(QUAND, ["LinkedIn"], s)).toMatchObject({ texte: expect.stringContaining("Réseau : LinkedIn\n") });
  });

  it("refuse un retour vague", () => {
    expect(composerRetour(QUAND, DEUX, RETOUR_VIDE)).toHaveProperty("erreur");
    expect(composerRetour(QUAND, DEUX, { ...RETOUR_VIDE, points: ["texte"], reponses: { texte: " " } })).toEqual({
      erreur: "Texte : dites-nous en quelques mots ce qu'il faut changer.",
    });
  });
});
