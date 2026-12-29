import { describe, expect, it } from "vitest";
import { adresseSansEtiquette } from "../adresse-interne";

describe("adresseSansEtiquette", () => {
  it("ramène une adresse à étiquette à sa boîte", () => {
    expect(adresseSansEtiquette("contact+mind@exemple.ch")).toBe("contact@exemple.ch");
    expect(adresseSansEtiquette(" Contact+Humour@Exemple.ch ")).toBe("contact@exemple.ch");
    expect(adresseSansEtiquette("contact+a+b@exemple.ch")).toBe("contact@exemple.ch");
  });
  it("laisse les autres adresses de côté", () => {
    expect(adresseSansEtiquette("contact@exemple.ch")).toBeNull();
    expect(adresseSansEtiquette("+mind@exemple.ch")).toBeNull();
    expect(adresseSansEtiquette("pas une adresse")).toBeNull();
  });
});
