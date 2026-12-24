import { describe, expect, it } from "vitest";

import { aRelier, nomProduction, notesDuContrat, suitLeSite, type ClientExistant } from "../production/regles-contrat";

const m = (nom: string, crmProspectId: string | null = "p"): ClientExistant => ({ id: nom, nom, crmProspectId });

describe("production d'un contrat", () => {
  it("relie un client du même nom sans fiche, jamais celui d'une autre entreprise", () => {
    expect(aRelier("Café  Élite", [m("cafe elite", null)])?.id).toBe("cafe elite");
    expect(aRelier("Café Élite", [m("Café Élite", "autre")])).toBeNull();
  });
  it("départage deux entreprises du même nom", () => {
    expect(nomProduction("Le Lac", "Sion", "C-1", [])).toBe("Le Lac");
    expect(nomProduction("Le Lac", "Sion", "C-1", [m("LE LAC")])).toBe("Le Lac (Sion)");
    expect(nomProduction("Le Lac", "Sion", "C-1", [m("Le Lac"), m("Le Lac (Sion)")])).toBe("Le Lac (C-1)");
    expect(nomProduction("Le Lac", null, "C-1", [m("Le Lac")])).toBe("Le Lac (C-1)");
  });
  it("tient dans 80 caractères", () => {
    const long = "A".repeat(120);
    expect(nomProduction(long, "Sion", "C-1", [])).toHaveLength(80);
    expect(nomProduction(long, "Sion", "C-1", [m("A".repeat(80))]).length).toBeLessThanOrEqual(80);
  });
  it("écrit les services du contrat dans les notes, sans grand tiret", () => {
    const c = { numero: "ACLR-1", dateDebut: new Date("2027-01-10T00:00:00Z"), dureeMois: 12, services: ["Gestion et suivi"], categories: ["SITE"] };
    expect(notesDuContrat(c)).toBe("Contrat ACLR-1, dès le 10.01.2027, 12 mois.\nServices prévus :\n- Gestion et suivi");
    expect(notesDuContrat({ ...c, services: [] })).toContain("à préciser");
    expect(notesDuContrat(c)).not.toMatch(/[\u2013\u2014]/);
  });
  it("ne suit le site que si le contrat le prévoit", () => {
    expect(suitLeSite(["SEO"])).toBe(true);
    expect(suitLeSite(["RS", "ADS"])).toBe(false);
  });
});
