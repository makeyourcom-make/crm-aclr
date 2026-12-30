import { describe, expect, it } from "vitest";

import { compteDeLaPersonne } from "../portal-comptes";
import { changementsPossibles, composerReponse, composerRetour, formeDuVisuel, RETOUR_VIDE, type ContexteRetour, type SaisieRetour } from "../portal-retour";

const C: ContexteRetour = { compte: "Gaëdan - Clémo Immo", quand: "Vendredi 8 janvier à 11h00", reseaux: ["Instagram", "Facebook"], forme: "carrousel", nbMedias: 5 };
const s = (plus: Partial<SaisieRetour>): SaisieRetour => ({ ...RETOUR_VIDE, ...plus });

describe("retour préécrit d'un client", () => {
  it("dit le compte, la publication, le réseau, l'image et la date exacts", () => {
    expect(
      composerRetour(C, s({
        points: ["date", "visuel", "texte"], reseaux: ["Facebook"], changements: ["photo", "couleurs"], images: [4, 2], source: "joint", quand: "2027-01-14T18:00",
        reponses: { texte: " Mettre CHF ", visuel: "Plus clair", autre: "ignoré" },
      }), true),
    ).toEqual({
      texte:
        "Compte : Gaëdan - Clémo Immo\nPublication : Vendredi 8 janvier à 11h00, Instagram et Facebook\nTexte (Facebook) : Mettre CHF\n" +
        "Visuel (images 2 et 4 sur 5) : changer la photo, les couleurs. Plus clair\nNouveau fichier : joint à ce message\n" +
        "Date et heure : jeudi 14 janvier 2027 à 18h00 (2027-01-14T18:00)\nFichiers joints : à utiliser dans la publication",
    });
  });

  it("demande le réseau du texte, sauf s'il n'y en a qu'un", () => {
    const texte = s({ points: ["texte"], reponses: { texte: "Bravo" } });
    expect(composerRetour(C, texte)).toEqual({ erreur: "Texte : choisissez le réseau concerné, ou « Tous »." });
    expect(composerRetour(C, { ...texte, reseaux: C.reseaux })).toMatchObject({ texte: expect.stringContaining("Texte (tous les réseaux) : Bravo") });
    expect(composerRetour({ ...C, compte: null, reseaux: ["LinkedIn"] }, texte)).toEqual({ texte: "Publication : Vendredi 8 janvier à 11h00, LinkedIn\nTexte (LinkedIn) : Bravo" });
  });

  it("refuse un visuel vague : quoi, quelle image, quel fichier", () => {
    const v = (plus: Partial<SaisieRetour>) => s({ points: ["visuel"], ...plus });
    expect(composerRetour(C, v({}))).toHaveProperty("erreur", "Visuel : touchez ce qu'il faut changer.");
    expect(composerRetour(C, v({ changements: ["photo"] }))).toHaveProperty("erreur", "Visuel : touchez l'image concernée.");
    expect(composerRetour(C, v({ changements: ["photo"], images: [1] }))).toHaveProperty("erreur", expect.stringContaining("si vous le joignez"));
    expect(composerRetour(C, v({ changements: ["photo"], images: [1], source: "joint" }))).toHaveProperty("erreur", expect.stringContaining("Joignez"));
    expect(composerRetour(C, v({ changements: ["photo"], images: [1], source: "proposer" }))).toHaveProperty("erreur", expect.stringContaining("précisez"));
    expect(composerRetour(C, v({ changements: ["photo"], images: [1], source: "joint" }), true)).toHaveProperty("texte", expect.stringContaining("Visuel (image 1 sur 5) : changer la photo\nNouveau fichier : joint"));
    expect(composerRetour(C, v({ changements: ["ordre"], reponses: { visuel: "La 3 en premier" } }))).toHaveProperty("texte", expect.stringContaining("Visuel : l'ordre des images. La 3 en premier"));
    expect(composerRetour({ ...C, forme: null, nbMedias: 0 }, v({ reponses: { visuel: "Ajouter une photo" } }))).toHaveProperty("texte", expect.stringContaining("Visuel : Ajouter une photo"));
  });

  it("propose ce qui va avec l'image, le carrousel ou la vidéo", () => {
    const cles = (types: string[]) => changementsPossibles(formeDuVisuel(types.map((type) => ({ type })))).map((c) => c.cle);
    expect(cles(["IMAGE"])).toEqual(["photo", "ecrit", "couleurs", "mise_en_page", "forme"]);
    expect(cles(["IMAGE", "IMAGE"])).toContain("ordre");
    expect(cles(["VIDEO"])).toEqual(["video", "couper", "sous_titres", "son", "couverture", "forme"]);
    expect(cles([])).toEqual([]);
  });

  it("dit ce que l'on fait des fichiers joints, et refuse une date vide ou un retour sans point", () => {
    const texte = s({ points: ["texte"], reseaux: ["Instagram"], reponses: { texte: "Comme ici" }, usage: "exemple" });
    expect(composerRetour(C, texte, true)).toMatchObject({ texte: expect.stringContaining("ne pas publier") });
    expect(composerRetour(C, texte)).toMatchObject({ texte: expect.not.stringContaining("Fichiers joints") });
    expect(composerRetour(C, s({ points: ["date"], quand: "2027-13-45T99:00" }))).toHaveProperty("erreur");
    expect(composerRetour(C, RETOUR_VIDE)).toHaveProperty("erreur");
  });

  it("répond à une question par un mot ou un fichier", () => {
    expect(composerReponse(RETOUR_VIDE, false)).toHaveProperty("erreur");
    expect(composerReponse(s({ reponses: { autre: "La façade" } }), false)).toEqual({ texte: "La façade" });
    expect(composerReponse(RETOUR_VIDE, true)).toEqual({ texte: "Voici le fichier demandé.\nFichiers joints : à utiliser dans la publication" });
  });
});

describe("le compte de la personne", () => {
  const m = ["Clémo Immo", "Gaëdan - Clémo Immo"].map((nom) => ({ nom }));
  it("se reconnaît à son prénom, sans l'accent, et jamais au hasard", () => {
    expect(compteDeLaPersonne(m, "Gaedan Hunziker")).toBe(m[1]);
    expect(compteDeLaPersonne(m, "Frank Bonvin")).toBeNull();
    expect(compteDeLaPersonne(m, null)).toBeNull();
    expect(compteDeLaPersonne([m[1]], "Gaëdan")).toBeNull();
    expect(compteDeLaPersonne([m[1], { nom: "Gaëdan perso" }], "Gaëdan")).toBeNull();
  });
});
