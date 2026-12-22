import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { creerEnregistreur, type ResultatEnvoi } from "../enregistreur-brouillon";

type Envoi = { id: string; texte: string; enQuittant: boolean };

function monter(opts: { id?: string | null; initial?: string; reponses?: ResultatEnvoi[] } = {}) {
  const envois: Envoi[] = [];
  const reponses = [...(opts.reponses ?? [])];
  const enr = creerEnregistreur<string>({
    id: opts.id ?? null,
    initial: opts.initial ?? "",
    nouvelId: () => "neuf",
    envoyer: async (id, texte, enQuittant) => {
      envois.push({ id, texte, enQuittant });
      await new Promise((r) => setTimeout(r, 300));
      return reponses.shift() ?? "ok";
    },
  });
  return { enr, envois, ecrire: (t: string) => enr.ecrire(t, !t) };
}

describe("enregistrement automatique des brouillons", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("n'enregistre rien tant que rien n'est écrit", async () => {
    const { enr, envois, ecrire } = monter();
    ecrire("");
    await vi.advanceTimersByTimeAsync(10_000);
    enr.quitter();
    expect(await enr.vider()).toBe(true);
    expect(envois).toEqual([]);
    expect(await enr.arreter()).toBeNull();
  });

  it("enregistre pendant une frappe sans pause, toujours dans le même brouillon", async () => {
    const { enr, envois, ecrire } = monter();
    for (let i = 1; i <= 50; i++) {
      ecrire("a".repeat(i));
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(envois.length).toBeGreaterThan(1);
    expect(envois.length).toBeLessThan(6);
    expect(new Set(envois.map((e) => e.id))).toEqual(new Set(["neuf"]));
    expect(envois.at(-1)!.texte).toBe("a".repeat(50));
    expect(enr.existe()).toBe(true);
  });

  it("vider() attend l'envoi en route puis enregistre la dernière version", async () => {
    const { enr, envois, ecrire } = monter();
    ecrire("un");
    await vi.advanceTimersByTimeAsync(2100);
    ecrire("un deux");
    const fini = enr.vider();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await fini).toBe(true);
    expect(envois.map((e) => e.texte)).toEqual(["un", "un deux"]);
  });

  it("ferme l'onglet : part tout de suite, sans doublon", async () => {
    const { enr, envois, ecrire } = monter();
    ecrire("bonjour");
    enr.quitter();
    expect(envois).toEqual([{ id: "neuf", texte: "bonjour", enQuittant: true }]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(envois).toHaveLength(1);
  });

  it("plus rien ne part après arreter(), et tout repart si l'envoi échoue", async () => {
    const { enr, envois, ecrire } = monter();
    ecrire("un");
    await vi.advanceTimersByTimeAsync(2100);
    ecrire("deux");
    const arret = enr.arreter();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await arret).toBe("neuf");
    expect(envois.map((e) => e.texte)).toEqual(["un"]);
    enr.reprendre();
    await vi.advanceTimersByTimeAsync(3000);
    expect(envois.map((e) => e.texte)).toEqual(["un", "deux"]);
  });

  it("réessaie après une panne, pas après un refus", async () => {
    const panne = monter({ reponses: ["echec", "ok"] });
    panne.ecrire("x");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(panne.envois).toHaveLength(2);

    const refus = monter({ reponses: ["refus"] });
    refus.ecrire("x");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(refus.envois).toHaveLength(1);
    refus.ecrire("xy");
    await vi.advanceTimersByTimeAsync(3000);
    expect(refus.envois).toHaveLength(2);
  });

  it("un brouillon repris garde son identifiant et n'est réécrit que s'il change", async () => {
    const { enr, envois, ecrire } = monter({ id: "ancien", initial: "texte" });
    ecrire("texte");
    await vi.advanceTimersByTimeAsync(5000);
    expect(envois).toEqual([]);
    ecrire("");
    await vi.advanceTimersByTimeAsync(5000);
    expect(envois).toEqual([{ id: "ancien", texte: "", enQuittant: false }]);
    expect(await enr.arreter()).toBe("ancien");
  });
});
