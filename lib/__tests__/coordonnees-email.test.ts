import { describe, expect, it } from "vitest";

import { preparerEmails } from "../coordonnees-email";

describe("e-mails des coordonnées client", () => {
  it("case cochée : pas d'adresse de facturation à part, même si une ancienne traîne", () => {
    expect(preparerEmails({ email: " a@b.ch ", emailFacturation: "vieux@b.ch", memeEmail: true })).toEqual({
      ok: true,
      email: "a@b.ch",
      emailFacturation: null,
    });
  });
  it("deux adresses différentes : les deux sont gardées", () => {
    expect(preparerEmails({ email: "a@b.ch", emailFacturation: "compta@b.ch", memeEmail: false })).toEqual({
      ok: true,
      email: "a@b.ch",
      emailFacturation: "compta@b.ch",
    });
  });
  it("même adresse tapée deux fois : une seule est gardée", () => {
    expect(preparerEmails({ email: "a@b.ch", emailFacturation: "A@B.ch", memeEmail: false })).toMatchObject({
      emailFacturation: null,
    });
  });
  it("refuse une adresse manquante ou invalide", () => {
    expect(preparerEmails({ email: "", memeEmail: true }).ok).toBe(false);
    expect(preparerEmails({ email: "a@b", memeEmail: true }).ok).toBe(false);
    expect(preparerEmails({ email: "a@b.ch", emailFacturation: "", memeEmail: false }).ok).toBe(false);
    expect(preparerEmails({ email: "a@b.ch", emailFacturation: "compta", memeEmail: false }).ok).toBe(false);
  });
});
