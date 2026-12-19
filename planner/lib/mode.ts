/**
 * Garde-fou global `MODE_PUBLICATION` (contrat, section 6).
 *
 * - simulation (défaut) : rien ne sort, tous les canaux passent par SIMULATION ;
 * - brouillon : essai à blanc — tout est rempli dans la fenêtre du compte, le bouton final n'est pas cliqué ;
 * - reel : publication réelle.
 *
 * Toute valeur absente ou inconnue retombe sur « simulation » : dans le doute,
 * rien ne part.
 *
 * Fichier pur (types, lecture d'une valeur, libellés). Le mode actif se lit
 * avec `modePublication()` de lib/config.ts.
 */
export type ModePublication = "simulation" | "brouillon" | "reel";

export function lireModePublication(valeur: string | undefined | null): ModePublication {
  const v = (valeur ?? "").trim().toLowerCase();
  if (v === "reel" || v === "réel") return "reel";
  if (v === "brouillon") return "brouillon";
  return "simulation";
}

export const LIBELLES_MODE: Record<ModePublication, { titre: string; detail: string }> = {
  simulation: {
    titre: "Mode simulation",
    detail: "Rien n'est publié sur les réseaux : le Planner fait comme si les publications partaient.",
  },
  brouillon: {
    titre: "Mode essai à blanc",
    detail: "Tout est rempli dans la fenêtre du compte, sans cliquer sur le bouton final. Rien n'est publié.",
  },
  reel: {
    titre: "Mode réel",
    detail: "Les publications partent réellement sur les réseaux.",
  },
};
