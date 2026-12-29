import { describe, expect, it } from "vitest";

import {
  computePayslip,
  grouperParMois,
  libellePeriode,
  nombreDeForfaits,
  tauxAccidentsNonPro,
} from "../salary-payslip";

const mois = (a: number, m: number) => new Date(Date.UTC(a, m - 1, 1));

describe("prime accidents non professionnels", () => {
  it("s'applique aux commerciales dès décembre 2026, au taux de l'année", () => {
    expect(tauxAccidentsNonPro(mois(2026, 11), "COMMERCIAL")).toBe(0);
    expect(tauxAccidentsNonPro(mois(2026, 12), "COMMERCIAL")).toBe(0.01213);
    expect(tauxAccidentsNonPro(mois(2027, 1), "COMMERCIAL")).toBe(0.01211);
    expect(tauxAccidentsNonPro(mois(2028, 1), "COMMERCIAL")).toBe(0.01211);
    expect(tauxAccidentsNonPro(mois(2026, 12), "ADMIN")).toBe(0);
  });
});

describe("bulletin", () => {
  it("laisse les bulletins déjà établis au même montant", () => {
    const nov = computePayslip({ baseCommission: 606.31, frais: 250, impotSourceRate: 0.05, accidentsNonProRate: 0 });
    expect(nov.montantVerse).toBe(847.17);
    expect(nov.deductions).toHaveLength(4);
    const oct = computePayslip({ baseCommission: 643.88, frais: 250, impotSourceRate: 0.05, accidentsNonProRate: 0 });
    expect(oct.montantVerse).toBe(884.18);
  });

  it("calcule décembre 2026 avec la prime accidents", () => {
    const p = computePayslip({ baseCommission: 351.32, frais: 250, impotSourceRate: 0.05, accidentsNonProRate: 0.01213 });
    expect(p.brut).toBe(391.12);
    expect(p.accidentsNonPro).toBe(4.74);
    expect(p.totalDeductions).toBe(49.84);
    expect(p.montantVerse).toBe(591.28);
  });
});

describe("bulletin reprenant plusieurs mois", () => {
  it("additionne octobre, novembre et décembre 2026", () => {
    const p = computePayslip({ baseCommission: 643.88 + 606.31 + 351.32, frais: 750, impotSourceRate: 0.05, accidentsNonProRate: 0.01213 });
    expect(p.base).toBe(1601.51);
    expect(p.brut).toBe(1782.97);
    expect(p.montantVerse).toBe(p.net + 750);
  });

  it("nomme la période et compte les forfaits", () => {
    expect(libellePeriode([mois(2026, 12), mois(2026, 12)])).toBe("du mois");
    expect(libellePeriode([mois(2026, 12), mois(2026, 10), mois(2026, 11)])).toBe("octobre 2026 à décembre 2026");
    expect(grouperParMois([{ mois: mois(2027, 1) }, { mois: mois(2026, 12) }]).map((g) => g.mois.getUTCFullYear())).toEqual([2026, 2027]);
    expect(nombreDeForfaits(750, 250)).toBe(3);
    expect(nombreDeForfaits(250, 250)).toBe(1);
    expect(nombreDeForfaits(0, 0)).toBe(1);
  });
});
