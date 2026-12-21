import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const RACINE = path.resolve(__dirname, "../../app/(app)/planner");

function pages(dossier: string): string[] {
  return fs.readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const chemin = path.join(dossier, e.name);
    if (e.isDirectory()) return pages(chemin);
    return e.name === "page.tsx" ? [chemin] : [];
  });
}

describe("gardes de la rubrique Production", () => {
  it("le cadre commun ne renvoie jamais un client vers l'espace client (boucle sans fin)", () => {
    const code = fs.readFileSync(path.join(RACINE, "layout.tsx"), "utf8");
    expect(code).not.toMatch(/await exiger(Equipe|Admin)\(/);
  });

  it("chaque page de l'équipe a sa propre garde, l'espace client la sienne", () => {
    const toutes = pages(RACINE);
    expect(toutes.length).toBeGreaterThan(10);
    for (const page of toutes) {
      const relatif = path.relative(RACINE, page);
      const garde = relatif.startsWith("espace") ? /await exigerClient\(/ : /await exiger(Equipe|Admin)\(/;
      expect(fs.readFileSync(page, "utf8"), relatif).toMatch(garde);
    }
  });
});

describe("vue complète « Voir comme »", () => {
  const lire = (f: string) => fs.readFileSync(path.resolve(__dirname, "../..", f), "utf8");

  it("les témoins portent les mêmes noms que dans le Planner", () => {
    const crm = lire("lib/apercu-cookies.ts");
    const planner = lire("planner/lib/session.ts") + lire("planner/lib/constants.ts");
    const noms = [...crm.matchAll(/= "(myc_[a-z_]+)"/g)].map((m) => m[1]);
    expect(noms).toHaveLength(3);
    for (const nom of noms) expect(planner).toContain(`"${nom}"`);
  });

  it("l'œil ouvre la vue du CRM, même après une recopie du Planner", () => {
    expect(lire("planner/components/equipe/bouton-voir-comme.tsx")).toContain("planner/crm-voir-comme");
    expect(lire("scripts/sync-planner.mjs")).toContain("planner/crm-voir-comme");
  });
});
