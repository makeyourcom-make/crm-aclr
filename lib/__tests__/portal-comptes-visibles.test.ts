import { describe, expect, it } from "vitest";

import { entreprisesRegardees, filtreMarques, limiterAuxMarques, lireChoixMarques, voitLaMarque } from "../portal-groupe-regles";

const agence = [{ id: "clemo", nom: "Clémo", marques: null }];

describe("comptes visibles par personne", () => {
  it("une personne limitée ne voit que ses comptes", () => {
    const vue = limiterAuxMarques(agence, ["agence", "gaedan"]);
    expect(voitLaMarque(vue[0]!, "gaedan")).toBe(true);
    expect(voitLaMarque(vue[0]!, "farah")).toBe(false);
    expect(filtreMarques(vue)).toEqual({ archive: false, OR: [{ crmProspectId: "clemo", id: { in: ["agence", "gaedan"] } }] });
  });

  it("choisir une société dans le menu garde la limite", () => {
    const vue = limiterAuxMarques([...agence, { id: "autre", nom: "Autre", marques: null }], ["agence"]);
    expect(entreprisesRegardees(vue, "clemo")).toEqual([{ id: "clemo", nom: "Clémo", marques: ["agence"] }]);
  });

  it("sans limite, tout l'espace reste visible comme avant", () => {
    expect(limiterAuxMarques(agence, [])).toEqual(agence);
    expect(voitLaMarque(agence[0]!, "farah")).toBe(true);
    expect(filtreMarques(agence)).toEqual({ archive: false, OR: [{ crmProspectId: "clemo" }] });
  });

  it("lit les cases cochées : jamais un compte d'un autre client, jamais rien par erreur", () => {
    const possibles = [{ id: "agence" }, { id: "gaedan" }, { id: "farah" }];
    expect(lireChoixMarques(["agence", "gaedan", "intrus"], possibles)).toEqual({ ok: true, marqueIds: ["agence", "gaedan"] });
    expect(lireChoixMarques(["agence", "gaedan", "farah"], possibles)).toEqual({ ok: true, marqueIds: [] });
    expect(lireChoixMarques(["intrus"], possibles).ok).toBe(false);
    expect(lireChoixMarques(undefined, possibles).ok).toBe(false);
    // Un client sans compte dans la Production peut quand même avoir un accès.
    expect(lireChoixMarques([], [])).toEqual({ ok: true, marqueIds: [] });
  });
});
