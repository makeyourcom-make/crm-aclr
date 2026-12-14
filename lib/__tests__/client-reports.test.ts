import { describe, expect, it } from "vitest";

import { REPORT_TASK_CODES, moisFromDate, moisLabel, resumePoints } from "../client-reports";

describe("client-reports", () => {
  it("mois couvert : décalage du mois écoulé, y compris en janvier", () => {
    expect(moisFromDate("2026-12-14")).toBe("2026-12");
    expect(moisFromDate("2027-01-05", -1)).toBe("2026-12");
  });
  it("libellé du mois en français", () => {
    expect(moisLabel(new Date(Date.UTC(2026, 11, 1)))).toBe("décembre 2026");
  });
  it("points clés : une ligne par point, puces et vides retirés", () => {
    expect(resumePoints("- 3 mots-clés en page 1\n\n• 2 pages optimisées \r\n")).toEqual([
      "3 mots-clés en page 1",
      "2 pages optimisées",
    ]);
    expect(resumePoints(null)).toEqual([]);
  });
  it("les tâches de rapport du planning sont reconnues", () => {
    expect(REPORT_TASK_CODES.SEO_RAPPORT.service).toBe("SEO");
    expect(REPORT_TASK_CODES.ADS_RAPPORT.moisOffset).toBe(-1);
    expect(REPORT_TASK_CODES.SEO_ARTICLE).toBeUndefined();
  });
});
