import { describe, expect, it } from "vitest";

import { presentContract, type PortalContractInput } from "../portal-contract";

const NOW = new Date("2026-12-14T10:00:00Z");
const base: PortalContractInput = {
  statut: "ACTIF",
  dateDebut: new Date("2026-08-01T00:00:00Z"),
  dureeMois: 12,
  reconductible: true,
  reconductionAuto: false,
  dateResiliation: null,
  montantMensuel: 0,
  montantOneShot: 0,
  devise: "CHF",
  facturationPeriodiciteMois: null,
  renouvellementAnnuelLe: null,
  lignesMeta: null,
  products: [],
  derniereFactureLe: null,
  derniereFactureLignes: [],
};

describe("presentContract", () => {
  it("nomme le contrat d'après le service payé, jamais d'après un service offert", () => {
    const v = presentContract(
      {
        ...base,
        montantMensuel: 1290,
        products: [
          { id: "rs", nom: "Licence Réseaux Sociaux", type: "ONE_SHOT" },
          { id: "cmo", nom: "CMO - Direction Marketing", type: "RECURRENT_MENSUEL" },
        ],
        lignesMeta: [
          { productId: "rs", quantite: 1, offert: true },
          { productId: "cmo", quantite: 1, offert: false },
        ],
      },
      NOW,
    );
    expect(v.services).toEqual(["Direction Marketing", "Licence Réseaux Sociaux (offert)"]);
  });

  it("mensuel avec engagement en cours", () => {
    const v = presentContract(
      { ...base, montantMensuel: 149, dureeMois: 36, dateDebut: new Date("2026-08-20T00:00:00Z") },
      NOW,
    );
    expect(v.kind).toBe("mensuel");
    expect(v.tarif[0]).toContain("149.00 CHF par mois");
    expect(v.renouvellement.valeur).toContain("19 août 2029");
  });

  it("mensuel sans engagement (reconduction auto), nom de refacturation nettoyé", () => {
    const v = presentContract(
      {
        ...base,
        montantMensuel: 25,
        dureeMois: 1,
        reconductionAuto: true,
        products: [{ id: "p", nom: "Refacturation abonnement Supabase", type: "RECURRENT_MENSUEL" }],
      },
      NOW,
    );
    expect(v.services).toEqual(["Abonnement Supabase"]);
    expect(v.renouvellement.valeur).toBe("Chaque mois, automatiquement");
  });

  it("annuel : montant par an, jamais 0.00 par mois", () => {
    const v = presentContract(
      { ...base, montantOneShot: 358.8, renouvellementAnnuelLe: new Date("2027-10-15T00:00:00Z") },
      NOW,
    );
    expect(v.kind).toBe("annuel");
    expect(v.tarif).toEqual(["358.80 CHF par an"]);
    expect(v.renouvellement.valeur).toBe("15 octobre 2027");
  });

  it("annuel sans date fixe : dernière facture + 1 an", () => {
    const v = presentContract(
      { ...base, montantOneShot: 150, devise: "EUR", dureeMois: 1, reconductionAuto: true, derniereFactureLe: new Date("2026-12-02T11:00:00Z") },
      NOW,
    );
    expect(v.tarif).toEqual(["150.00 EUR par an"]);
    expect(v.renouvellement.valeur).toBe("2 décembre 2027");
  });

  it("paiement unique (produit one-shot)", () => {
    const v = presentContract(
      { ...base, montantOneShot: 349, products: [{ id: "f", nom: "Fiche Google", type: "ONE_SHOT" }] },
      NOW,
    );
    expect(v.kind).toBe("unique");
    expect(v.tarif[0]).toBe("349.00 CHF, paiement unique");
    expect(v.services).toEqual(["Fiche Google"]);
  });

  it("non reconduit, facturé par période (LaPochette)", () => {
    const v = presentContract(
      { ...base, montantMensuel: 59, dureeMois: 6, reconductible: false, facturationPeriodiciteMois: 6 },
      NOW,
    );
    expect(v.tarif[0]).toBe("59.00 CHF par mois, facturé 354.00 CHF tous les 6 mois");
    expect(v.renouvellement.valeur).toBe("31 janvier 2027, sans renouvellement");
  });

  it("sans produit : services tirés de la dernière facture, sans la période", () => {
    const v = presentContract(
      {
        ...base,
        montantMensuel: 59,
        derniereFactureLignes: [
          "Forfait de Gestion Web : Évolutions, Entretien et Performances pour le mois de Décembre 2026",
          "Gestion Google Ads - du 27 décembre au 27 janvier 2027",
        ],
      },
      NOW,
    );
    expect(v.services).toEqual([
      "Forfait de Gestion Web : Évolutions, Entretien et Performances",
      "Gestion Google Ads",
    ]);
  });

  it("libellé par ligne (lignesMeta) prioritaire sur le nom produit", () => {
    const v = presentContract(
      {
        ...base,
        montantMensuel: 429.9,
        products: [
          { id: "a", nom: "Site Vitrine", type: "RECURRENT_MENSUEL" },
          { id: "b", nom: "Google Ads", type: "RECURRENT_MENSUEL" },
        ],
        lignesMeta: [
          { productId: "a", quantite: 1, libelle: "Site internet et référencement" },
          { productId: "b", quantite: 1, libelle: "Gestion Google Ads" },
        ],
      },
      NOW,
    );
    expect(v.services).toEqual(["Site internet et référencement", "Gestion Google Ads"]);
  });
});
