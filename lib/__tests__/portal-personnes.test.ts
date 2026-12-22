import { describe, expect, it } from "vitest";

import { etatEspace, etatPersonne, lirePersonne } from "../portal-personnes";

const base = { isActive: true, passwordHash: null, inviteTokenHash: null };

describe("personnes d'un espace client", () => {
  it("distingue préparée, invitée, active et coupée", () => {
    expect(etatPersonne(base)).toBe("a_inviter");
    expect(etatPersonne({ ...base, inviteTokenHash: "x" })).toBe("invitee");
    // Un nouveau lien envoyé ne ferme pas un accès déjà ouvert.
    expect(etatPersonne({ ...base, inviteTokenHash: "x", passwordHash: "y" })).toBe("active");
    expect(etatPersonne({ ...base, isActive: false, passwordHash: "y" })).toBe("desactivee");
  });

  it("prend l'accès le plus avancé pour l'espace entier", () => {
    expect(etatEspace([])).toBe("aucun");
    expect(etatEspace(["a_inviter", "a_inviter"])).toBe("aucun");
    expect(etatEspace(["a_inviter", "invitee", "desactivee"])).toBe("invite");
    expect(etatEspace(["desactivee", "active"])).toBe("ouvert");
    expect(etatEspace(["desactivee"])).toBe("desactive");
  });

  it("nettoie et refuse les saisies douteuses", () => {
    expect(lirePersonne("  Marie   Test ", " Marie@Exemple.CH ")).toEqual({ ok: true, nom: "Marie Test", email: "marie@exemple.ch" });
    expect(lirePersonne("", "a@exemple.ch").ok).toBe(false);
    for (const e of ["", "marie", "marie@exemple", "a@b.ch, c@d.ch", "Marie <a@b.ch>"]) expect(lirePersonne("Marie", e).ok).toBe(false);
  });
});
