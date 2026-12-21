import { describe, expect, it } from "vitest";

import { derniersMois, libelleMois, moisParDefaut, periodeDuMois, sommeConnue, sommeParJour, totalCompare } from "../portal-stats";

describe("portal-stats", () => {
  it("mois", () => {
    expect(libelleMois("2026-12")).toBe("décembre 2026");
    expect(derniersMois("2027-01-15", 3)).toEqual(["2027-01", "2026-12", "2026-11"]);
  });
  it("ouvre sur le mois écoulé les trois premiers jours", () => {
    expect(moisParDefaut("2027-01-03")).toBe("2026-12");
    expect(moisParDefaut("2027-01-04")).toBe("2027-01");
  });
  it("mois fini : comparé au mois d'avant en entier", () => {
    expect(periodeDuMois("2026-11", "2026-12-21")).toEqual({
      du: "2026-11-01",
      au: "2026-11-30",
      enCours: false,
      moisAvant: "2026-10",
      avant: { du: "2026-10-01", au: "2026-10-31" },
    });
  });
  it("mois en cours : comparé au même nombre de jours déjà comptés", () => {
    expect(periodeDuMois("2026-12", "2026-12-21").avant).toEqual({ du: "2026-11-01", au: "2026-11-20" });
    expect(periodeDuMois("2026-12", "2026-12-21", 2).avant).toEqual({ du: "2026-11-01", au: "2026-11-19" });
    expect(periodeDuMois("2027-03", "2027-03-31").avant).toEqual({ du: "2027-02-01", au: "2027-02-28" });
    expect(periodeDuMois("2026-12", "2026-12-03").avant).toBeNull();
  });
  it("ne compare que si tous les comptes ont le chiffre en entier avant", () => {
    const a = { actuel: 100, avant: 50, complet: true };
    expect(totalCompare([a, { actuel: 10, avant: 5, complet: true }])).toEqual({ actuel: 110, avant: 55 });
    expect(totalCompare([a, { actuel: 10, avant: null, complet: true }])).toEqual({ actuel: 110, avant: null });
    expect(totalCompare([{ ...a, complet: false }])).toEqual({ actuel: 100, avant: null });
    expect(totalCompare([a, { actuel: null, avant: null, complet: false }])).toEqual({ actuel: 100, avant: 50 });
    expect(totalCompare([])).toEqual({ actuel: null, avant: null });
  });
  it("total du groupe : additionne les entités jour par jour", () => {
    const a = [{ jour: "2026-12-01", valeur: 10 }, { jour: "2026-12-02", valeur: 12 }];
    const b = [{ jour: "2026-12-01", valeur: null }, { jour: "2026-12-02", valeur: 5 }];
    const vide = [{ jour: "2026-12-01", valeur: null }, { jour: "2026-12-02", valeur: null }];
    expect(sommeParJour([a, b]).map((p) => p.valeur)).toEqual([10, 17]);
    // Abonnés : pas de bond le jour où une entité commence à être suivie.
    expect(sommeParJour([a, b], true).map((p) => p.valeur)).toEqual([null, 17]);
    expect(sommeParJour([a, vide], true).map((p) => p.valeur)).toEqual([10, 12]);
    expect(sommeConnue([null, 3, 4])).toBe(7);
    expect(sommeConnue([null, null])).toBeNull();
  });
});
