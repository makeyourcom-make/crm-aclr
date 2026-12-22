import { describe, expect, it } from "vitest";

import { cheminAvecConnexion, pageDemandee } from "../portal-suite";

describe("Page demandée avant la connexion", () => {
  it("garde une page de l'espace client", () => {
    expect(pageDemandee("/espace-client/blog/cmxyms41k0001jt07vs1n1kih")).toBe("/espace-client/blog/cmxyms41k0001jt07vs1n1kih");
    expect(cheminAvecConnexion("/espace-client/publications")).toBe("/espace-client/login?suite=%2Fespace-client%2Fpublications");
  });
  it("refuse tout le reste", () => {
    for (const s of [null, "", "https://ailleurs.ch", "//ailleurs.ch", "/espace-client//ailleurs.ch", "/espace-client/../prospects", "/prospects", "/espace-client-faux", "/espace-client\\ailleurs"])
      expect(pageDemandee(s)).toBe("/espace-client");
  });
});
