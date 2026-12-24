import { describe, expect, it } from "vitest";

import {
  actionClient, estClient, estEnRetard, installationAFaire, nomContact, resumeClient, resumeProspect, totalParDevise,
  type ContratResume, type EchangeResume, type FactureResume, type FicheClient, type TacheResume,
} from "../fiche-resume";

const NOW = Date.UTC(2026, 11, 24, 10);
const j = (n: number) => new Date(NOW + n * 86_400_000);
const contrat = (x: Partial<ContratResume> = {}): ContratResume => ({ numero: "C1", statut: "ACTIF", montantMensuel: 29.9, valeurAn1: 358.8, devise: "CHF", dateDebut: j(-400), renouvellement: null, ...x });
const facture = (x: Partial<FactureResume> = {}): FactureResume => ({ numero: "F1", statut: "PAYEE", total: 500, devise: "CHF", dateEcheance: j(-30), ...x });
const echange = (x: Partial<EchangeResume> = {}): EchangeResume => ({ type: "APPEL_SORTANT", statut: "FAIT", date: j(-1), qui: "Lucille Bouin", ...x });
const tache = (x: Partial<TacheResume> = {}): TacheResume => ({ titre: "Article du mois", date: "2027-01-15", retard: false, fait: false, demande: false, ...x });
const fiche = (x: Partial<FicheClient> = {}): FicheClient => ({ contrats: [contrat()], factures: [], echanges: [], taches: [], installation: { production: false, espace: false }, ...x });
const lire = (d: FicheClient) => Object.fromEntries(resumeClient(d, NOW).map((c) => [c.libelle, c]));

describe("client ou prospect", () => {
  it("un contrat actif suffit, même si le statut est resté « à attaquer »", () => {
    expect(estClient("VIERGE", [{ statut: "ACTIF" }])).toBe(true);
    expect(estClient("VIERGE", [{ statut: "ATTENTE_SIGNATURE_CLIENT" }])).toBe(false);
    expect(estClient("SIGNE", [])).toBe(true);
  });
  it("ne répète pas le prénom", () => {
    expect(nomContact("Maria Aldina", "Maria Aldina Dias")).toBe("Maria Aldina Dias");
    expect(nomContact("Ana", "Anatole")).toBe("Ana Anatole");
    expect(nomContact("Paul", null)).toBe("Paul");
  });
});

describe("factures", () => {
  it("en retard le lendemain de l'échéance, pas le jour même", () => {
    expect(estEnRetard(facture({ statut: "ENVOYEE", dateEcheance: j(0) }), NOW)).toBe(false);
    expect(estEnRetard(facture({ statut: "ENVOYEE", dateEcheance: j(-1) }), NOW)).toBe(true);
    expect(estEnRetard(facture({ statut: "PAYEE" }), NOW)).toBe(false);
    expect(estEnRetard(facture({ statut: "BROUILLON" }), NOW)).toBe(false);
  });
  it("le retard passe avant tout le reste", () => {
    const d = fiche({ factures: [facture({ statut: "EN_RETARD", dateEcheance: j(-12) }), facture({ statut: "ENVOYEE", dateEcheance: j(22) })], taches: [tache({ demande: true })] });
    expect(lire(d).Factures).toMatchObject({ valeur: "1 en retard", point: "rouge" });
    expect(lire(d).Factures.detail).toContain("depuis 12 jours");
    expect(actionClient(d, "Paul", NOW)).toMatchObject({ ton: "red" });
    expect(actionClient(d, "Paul", NOW).texte).toContain("appelle Paul");
  });
  it("à jour, à encaisser, aucune", () => {
    expect(lire(fiche({ factures: [facture()] })).Factures.valeur).toBe("À jour");
    expect(lire(fiche({ factures: [facture({ statut: "ENVOYEE", dateEcheance: j(3) })] })).Factures.valeur).toBe("1 à encaisser");
    expect(lire(fiche({ factures: [facture({ statut: "BROUILLON" })] })).Factures.valeur).toBe("Aucune");
  });
  it("ne mélange pas les monnaies", () => {
    const t = totalParDevise([{ montant: 10, devise: "CHF" }, { montant: 5, devise: "EUR" }, { montant: 1, devise: "CHF" }]);
    expect(t).toContain("11.00");
    expect(t).toContain(" + ");
  });
});

describe("coup d'œil", () => {
  it("additionne les contrats actifs et ignore les anciens", () => {
    const c = lire(fiche({ contrats: [contrat({ montantMensuel: 500 }), contrat(), contrat({ statut: "EXPIRE", montantMensuel: 900 })] })).Contrats;
    expect(c.valeur).toContain("529.90");
    expect(c.detail).toBe("2 contrats actifs");
  });
  it("prend la date la plus proche", () => {
    const d = fiche({ contrats: [contrat({ dateDebut: j(17), renouvellement: j(382) })] });
    expect(lire(d)["Prochaine date"]).toMatchObject({ valeur: "10.01.2027", detail: "Début du contrat, dans 17 j" });
    expect(lire({ ...d, echanges: [echange({ type: "RDV_PHYSIQUE", statut: "PLANIFIE", date: j(2) })] })["Prochaine date"].ancre).toBe("historique");
  });
  it("une note ou un rendez-vous manqué n'est pas un échange", () => {
    const d = fiche({ echanges: [echange({ type: "NOTE", date: j(0) }), echange({ type: "RDV_PHYSIQUE", statut: "MANQUE", date: j(0) }), echange()] });
    expect(lire(d)["Dernier échange"]).toMatchObject({ valeur: "Hier", detail: "Appel, Lucille" });
  });
  it("compte ce qui reste, sans ce qui est coché", () => {
    expect(lire(fiche({ taches: [tache(), tache({ retard: true }), tache({ fait: true, retard: true })] }))["À faire"]).toMatchObject({ valeur: "2 choses", detail: "Dont 1 en retard", point: "rouge" });
    expect(lire(fiche())["À faire"].valeur).toBe("Rien");
  });
  it("prospect : cinq cases", () => {
    const r = resumeProspect({ contrats: [], factures: [], echanges: [], etape: { libelle: "RDV pris", detail: "" }, offre: null, fiche: { pct: 80, manque: "Ajoute le site web" } }, NOW);
    expect(r.map((c) => c.valeur)).toEqual(["RDV pris", "Aucune", "Aucun", "Aucune", "80 %"]);
  });
});

describe("nouveau client", () => {
  it("propose la mise en place les 90 premiers jours seulement", () => {
    const rien = { production: false, espace: false };
    expect(installationAFaire([contrat({ dateDebut: j(17) })], rien, NOW)).toEqual({ production: true, espace: true });
    expect(installationAFaire([contrat({ dateDebut: j(17) })], { production: true, espace: false }, NOW)).toEqual({ production: false, espace: true });
    expect(installationAFaire([contrat()], rien, NOW)).toEqual(rien);
    expect(installationAFaire([contrat(), contrat({ dateDebut: j(1) })], rien, NOW)).toEqual(rien);
    expect(installationAFaire([], rien, NOW)).toEqual(rien);
  });
  it("dit quoi faire, puis que tout est à jour", () => {
    expect(actionClient(fiche({ installation: { production: true, espace: true } }), null, NOW).texte).toBe("Nouveau client : relie sa production et ouvre-lui son espace client.");
    expect(actionClient(fiche(), null, NOW).texte).toContain("Tout est à jour");
    expect(actionClient(fiche({ taches: [tache()] }), null, NOW).texte).toBe("Prochaine tâche, le 15.01 : Article du mois");
  });
});
