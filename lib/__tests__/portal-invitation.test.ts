import { describe, expect, it } from "vitest";

import { EXEMPLE_INVITATION, mailInvitation, mailNouveauLien, MODELE_INVITATION, type DonneesInvitation } from "../portal-invitation";

const base: DonneesInvitation = { ...EXEMPLE_INVITATION, url: "https://exemple.test/espace-client/activation/abc", societes: ["Société A", "Société <B>"] };

describe("Mail d'invitation à l'espace client", () => {
  it("dit ce que le client a, puis ce qu'il pourrait ajouter", () => {
    const m = mailInvitation(base);
    for (const t of [m.html, m.text]) {
      for (const mot of ["Vos statistiques", "Votre blog", "Vos réseaux sociaux", "création de contenu", "publicité Google et Meta", "48 heures", base.url]) expect(t).toContain(mot);
      expect(t).not.toMatch(/[—–]|\{\{|##/);
    }
    expect(m.html).not.toContain("<B>");
    expect(m.text).toContain("pour toute demande ou modification : site internet, référencement, blog, fiche Google ou autre.");
  });
  it("ne propose pas ce qu'il a déjà, et retire les parties vides avec leur titre", () => {
    const { text } = mailInvitation({ ...base, societes: ["Société A"], reseaux: true, publicite: true, valide: false, accordAutomatique: null });
    for (const mot of ["commun à", "Valider vos contenus", "développer votre activité", "création de contenu"]) expect(text).not.toContain(mot);
    expect(text).toContain("L'équipe MakeYourCom");
  });
  it("ne promet pas l'accord obligatoire quand il est automatique", () => {
    expect(mailInvitation(base).text).not.toContain("sans votre accord");
    expect(mailInvitation({ ...base, blog: false, accordAutomatique: null }).text).toContain("Rien n'est mis en ligne sans votre accord.");
    expect(mailInvitation({ ...base, accordAutomatique: null }).text).toContain("sauf un article de blog resté sans réponse : il paraît 10 jours après la date prévue.");
  });
  it("suit le modèle de l'équipe, sans jamais perdre le lien", () => {
    const m = mailInvitation(base, { objet: "Bienvenue", contenu: "Bonjour,\n\nTexte de l'équipe.\n{{inconnu}}" });
    expect(m.subject).toBe("Bienvenue");
    expect(m.text).toContain("Texte de l'équipe.");
    expect(m.html).toContain(base.url);
    expect(m.html).not.toContain("{{");
    expect(mailNouveauLien(base.url).html).toContain(base.url);
    expect(MODELE_INVITATION.contenu).toContain("{{bouton}}");
  });
});
