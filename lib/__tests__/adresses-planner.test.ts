import { describe, expect, it } from "vitest";

import { cheminDansLeCrm, serviParLeDomainePlanner } from "../adresses-planner";
import { cheminProductionPermis } from "../production/jeton-session";

describe("adresses de l'ancien Planner", () => {
  it("envoie les écrans dans la rubrique Production", () => {
    expect(cheminDansLeCrm("/")).toBe("/planner");
    expect(cheminDansLeCrm("/publications/abc")).toBe("/planner/publications/abc");
    expect(cheminDansLeCrm("/espace")).toBe("/planner/espace");
    expect(cheminDansLeCrm("/api/medias/abc/image")).toBe("/api/planner/medias/abc/image");
  });
  it("laisse en place ce qui a déjà la bonne adresse", () => {
    for (const c of ["/planner", "/planner/clients/x", "/connexion/lien", "/api/google/retour", "/api/planner/medias/x"]) {
      expect(cheminDansLeCrm(c)).toBe(c);
    }
  });
  it("garde le moteur, le poste, les blogs et les liens de validation", () => {
    for (const c of ["/p/jeton", "/blog/site/article", "/api/mcp", "/api/cron/tick", "/api/poste/travail", "/api/crm/espace", "/api/fiches-google/chrome"]) {
      expect(serviParLeDomainePlanner(c)).toBe(true);
    }
    for (const c of ["/", "/planner", "/prospects", "/api/poste/preuve/x", "/api/google/retour", "/paiement", "/blogue"]) {
      expect(serviParLeDomainePlanner(c)).toBe(false);
    }
  });
});

describe("session « Production seule »", () => {
  it("n'ouvre rien du CRM", () => {
    for (const role of ["ADMIN", "COLLABORATEUR", "CLIENT"] as const) {
      for (const c of ["/", "/prospects", "/contrats", "/factures", "/parametres", "/api/sync", "/plannerx"]) {
        expect(cheminProductionPermis(c, role)).toBe(false);
      }
    }
  });
  it("limite un client à son espace", () => {
    expect(cheminProductionPermis("/planner/espace/demandes", "CLIENT")).toBe(true);
    expect(cheminProductionPermis("/planner", "CLIENT")).toBe(false);
    expect(cheminProductionPermis("/planner/clients", "CLIENT")).toBe(false);
    expect(cheminProductionPermis("/api/meta/connexion", "CLIENT")).toBe(false);
    expect(cheminProductionPermis("/planner/clients", "COLLABORATEUR")).toBe(true);
  });
});
