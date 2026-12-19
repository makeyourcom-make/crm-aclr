/**
 * Range dans le casier (lib/bing-places/stockage.ts) ce que la fenêtre connectée
 * a lu sur Bing Places (contrat, section 31).
 *
 * Le poste rend sa lecture dans le canal libre `donnees` du résultat (comme les
 * moments TikTok). Ici on valide ce qu'il a lu, on le met en forme et on le garde
 * sous la fiche Google (`GBP`) du client. Si la fiche n'est plus dans le compte
 * Bing Places (`present: false`), on oublie le casier.
 *
 * Rien n'est jamais publié : Bing Places se lit seulement.
 */
import { z } from "zod";

import { garderFicheBing, oublierFicheBing, type FicheBing } from "@planner/lib/bing-places/stockage";

/** Ce que le parcours du poste (poste/parcours/gbp.mjs) rend pour une fiche Bing Places. */
const SchemaLecture = z.object({
  /** Faux : la fiche n'a pas été trouvée dans le compte Bing Places → on oublie le casier. */
  present: z.boolean().default(true),
  nom: z.string().trim().min(1).max(200).nullish(),
  publie: z.boolean().default(false),
  synchroniseGoogle: z.boolean().default(false),
  /** Vues jour par jour ; les clés mal formées et les nombres négatifs sont écartés. */
  vuesParJour: z.record(z.string(), z.unknown()).default({}),
  interactions: z
    .array(z.object({ element: z.unknown(), nombre: z.unknown() }))
    .default([]),
  infosManquantes: z.array(z.unknown()).default([]),
});

/** Garde un entier positif, ou null si la valeur n'en est pas un. */
function entierPositif(valeur: unknown): number | null {
  const n = typeof valeur === "number" ? valeur : Number(valeur);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * Met en forme la lecture brute du poste en une fiche Bing Places prête à ranger.
 * `maintenant` horodate le relevé. Rend null si la lecture n'est pas exploitable.
 */
export function ficheDepuisLecture(brut: unknown, maintenant: Date): FicheBing | null {
  const lu = SchemaLecture.safeParse(brut);
  if (!lu.success || !lu.data.present) return null;
  const d = lu.data;

  const vuesParJour: Record<string, number> = {};
  for (const [jour, valeur] of Object.entries(d.vuesParJour)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) continue;
    const n = entierPositif(valeur);
    if (n !== null) vuesParJour[jour] = n;
  }

  const interactions = d.interactions
    .map((i) => ({ element: String((i as { element?: unknown }).element ?? "").trim().slice(0, 60), nombre: entierPositif((i as { nombre?: unknown }).nombre) }))
    .filter((i): i is { element: string; nombre: number } => i.element.length > 0 && i.nombre !== null)
    .sort((a, b) => b.nombre - a.nombre)
    .slice(0, 20);

  const infosManquantes = d.infosManquantes
    .map((s) => String(s ?? "").trim().slice(0, 400))
    .filter((s) => s.length > 0)
    .slice(0, 20);

  return {
    nom: d.nom ? d.nom.trim().slice(0, 200) : null,
    publie: d.publie,
    synchroniseGoogle: d.synchroniseGoogle,
    vuesParJour,
    interactions,
    infosManquantes,
    majLe: maintenant.toISOString(),
  };
}

/**
 * Range la lecture Bing Places rendue par le poste pour le canal (fiche Google).
 * Fiche absente du compte Bing Places → le casier est oublié. Rend la fiche gardée,
 * ou null si rien n'a été gardé.
 */
export async function rangerFicheBing(canalId: string, brut: unknown, maintenant: Date = new Date()): Promise<FicheBing | null> {
  const fiche = ficheDepuisLecture(brut, maintenant);
  if (!fiche) {
    await oublierFicheBing(canalId);
    return null;
  }
  await garderFicheBing(canalId, fiche);
  return fiche;
}
