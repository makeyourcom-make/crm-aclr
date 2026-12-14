import { describe, expect, it } from "vitest";

import { derniersMois, ecart, evolution, libelleMois, nombre } from "../portal-stats";

describe("portal-stats", () => {
  it("formate les nombres à la suisse", () => {
    expect(nombre(8050)).toBe("8'050");
    expect(nombre(-1234567)).toBe("-1'234'567");
    expect(nombre(null)).toBe("-");
  });
  it("écart signé", () => {
    expect(ecart(12)).toBe("+12");
    expect(ecart(-3)).toBe("-3");
    expect(ecart(0)).toBeNull();
  });
  it("évolution en % seulement avec une base", () => {
    expect(evolution(150, 100)).toBe(50);
    expect(evolution(10, 0)).toBeNull();
    expect(evolution(10, null)).toBeNull();
  });
  it("mois", () => {
    expect(libelleMois("2026-12")).toBe("décembre 2026");
    expect(derniersMois(new Date(Date.UTC(2027, 0, 15)), 3)).toEqual(["2027-01", "2026-12", "2026-11"]);
  });
});
