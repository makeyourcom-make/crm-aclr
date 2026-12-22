import { describe, expect, it } from "vitest";

import { mailInvitation, type DonneesInvitation } from "../portal-invitation";

const complet: DonneesInvitation = {
  url: "https://exemple.test/espace-client/activation/abc",
  societes: ["Société A", "Société <B>"],
  dejaActif: false,
  site: true,
  blog: true,
  reseaux: true,
  ficheGoogle: true,
  valide: true,
  accordAutomatique: 48,
};

describe("Mail d'invitation à l'espace client", () => {
  it("dit tout, sans grand tiret, et protège les noms", () => {
    const m = mailInvitation(complet);
    for (const t of [m.html, m.text]) {
      for (const mot of ["Vos statistiques", "Votre blog", "réseaux sociaux", "fiche Google", "Vos contrats", "Vos coordonnées", "Mes demandes", "48 heures", complet.url]) expect(t).toContain(mot);
      expect(t).not.toMatch(/[—–]/);
    }
    expect(m.html).not.toContain("<B>");
  });
  it("n'annonce que ce que le client a", () => {
    const { text } = mailInvitation({ ...complet, societes: ["Société A"], blog: false, reseaux: false, valide: false, accordAutomatique: null });
    for (const mot of ["blog", "réseaux sociaux", "valider", "commun à"]) expect(text).not.toContain(mot);
  });
  it("ne promet pas l'accord obligatoire quand il est automatique", () => {
    expect(mailInvitation(complet).text).not.toContain("sans votre accord");
    expect(mailInvitation({ ...complet, accordAutomatique: null }).text).toContain("Rien n'est mis en ligne sans votre accord.");
  });
});
