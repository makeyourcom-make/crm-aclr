import { beforeEach, describe, expect, it } from "vitest";

import { garderCopie, lireCopie, listerCopies, retirerCopie } from "../brouillons-locaux";

function memoire(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
  };
}

let s: Storage;
beforeEach(() => {
  s = memoire();
});
const copie = (t: string, le = Date.now()) => ({ contenu: { t }, le, cree: false });

describe("copie de secours des brouillons", () => {
  it("ne montre jamais les copies d'une autre personne", () => {
    garderCopie(s, "u1", "a", copie("à moi"));
    expect(listerCopies(s, "u2")).toEqual([]);
    expect(lireCopie(s, "u2", "a")).toBeNull();
    expect(listerCopies(s, "u1")).toHaveLength(1);
  });

  it("garde ce qui a été écrit après l'enregistrement confirmé", () => {
    garderCopie(s, "u1", "a", copie("v2"));
    retirerCopie(s, "u1", "a", { t: "v1" });
    expect(lireCopie(s, "u1", "a")).not.toBeNull();
    retirerCopie(s, "u1", "a", { t: "v2" });
    expect(lireCopie(s, "u1", "a")).toBeNull();
  });

  it("abandonne les copies illisibles ou trop vieilles, sans toucher au reste", () => {
    garderCopie(s, "u1", "vieux", copie("x", Date.now() - 40 * 24 * 3600 * 1000));
    s.setItem("brouillon-mail:u1:casse", "{");
    s.setItem("autre", "1");
    garderCopie(s, "u1", "a", copie("ok"));
    garderCopie(s, "u1", "b", copie("ok"));
    expect(listerCopies(s, "u1").map((c) => c.id)).toEqual(["a", "b"]);
    expect(s.length).toBe(3);
  });

  it("un stockage plein ou interdit ne casse rien", () => {
    const interdit = new Proxy({} as Storage, {
      get: () => () => {
        throw new Error("interdit");
      },
    });
    expect(() => garderCopie(interdit, "u1", "a", copie("x"))).not.toThrow();
    expect(listerCopies(interdit, "u1")).toEqual([]);
  });
});
