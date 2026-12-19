/**
 * Calendrier marketing (contrat, section 66) : les dates des 365 prochains
 * jours, intégrées et ajoutées par l'équipe. Fichier pur.
 */
import { z } from "zod";

import { DATES, dateDe, type Pays, type TypeDate } from "@planner/lib/calendrier-marketing/dates";

export const JOURS_MAX = 366;
export const NOM_MAX = 140;
export const NOTE_MAX = 300;
export const AJOUTS_MAX = 500;

const PAYS = ["INT", "CH", "FR"] as const;
const TYPES = ["ferie", "fete", "journee", "commerce"] as const;

/** Une date ajoutée par l'équipe : chaque année (« MM-JJ ») ou une seule fois (« AAAA-MM-JJ »). */
export const SchemaAjout = z.object({
  id: z.string(),
  quand: z.string().regex(/^(\d{4}-)?\d{2}-\d{2}$/),
  nom: z.string().min(1).max(NOM_MAX),
  pays: z.enum(PAYS),
  type: z.enum(TYPES),
  lieu: z.string().max(80).nullable(),
  note: z.string().max(NOTE_MAX).nullable(),
  ajoutePar: z.string(),
  ajouteLe: z.string(),
});
export type Ajout = z.infer<typeof SchemaAjout>;
export const SchemaAjouts = z.object({ dates: z.array(SchemaAjout).max(AJOUTS_MAX) });

export const SchemaSaisieAjout = z
  .object({
    nom: z.string().trim().min(1, "Donne un nom à la date.").max(NOM_MAX, `${NOM_MAX} caractères au plus.`),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choisis une date."),
    chaqueAnnee: z.boolean().default(true),
    pays: z.enum(PAYS).default("INT"),
    type: z.enum(TYPES).default("journee"),
    lieu: z.string().trim().max(80).nullable().default(null),
    note: z.string().trim().max(NOTE_MAX, `La note : ${NOTE_MAX} caractères au plus.`).nullable().default(null),
  })
  .refine((s) => !Number.isNaN(Date.parse(`${s.date}T12:00:00Z`)) && new Date(`${s.date}T12:00:00Z`).toISOString().startsWith(s.date), {
    message: "Cette date n'existe pas.",
  });

export interface DateMarketing {
  /** AAAA-MM-JJ */
  date: string;
  nom: string;
  pays: Pays;
  type: TypeDate;
  lieu: string | null;
  note: string | null;
  /** Ajoutée par l'équipe (id) ; null : date intégrée. */
  ajoutId: string | null;
}

const ajouterJours = (jour: string, n: number) => new Date(Date.parse(`${jour}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Le pays d'un client, d'après son fuseau : la France pour Europe/Paris, la Suisse sinon. */
export const paysDuFuseau = (fuseau: string): Exclude<Pays, "INT"> => (fuseau === "Europe/Paris" ? "FR" : "CH");

/**
 * Les dates de `debut` (inclus) à `debut + jours` (exclu), triées. `pays` vide :
 * toutes ; sinon les dates internationales plus celles de ces pays.
 */
export function datesEntre(debut: string, jours: number, pays: readonly Pays[] = [], ajouts: readonly Ajout[] = []): DateMarketing[] {
  const fin = ajouterJours(debut, Math.min(Math.max(jours, 1), JOURS_MAX));
  const annees = [Number(debut.slice(0, 4)), Number(fin.slice(0, 4))].filter((a, i, l) => l.indexOf(a) === i);
  const garder = (p: Pays) => pays.length === 0 || p === "INT" || pays.includes(p);
  const resultat: DateMarketing[] = [];
  for (const annee of annees) {
    for (const d of DATES) {
      const date = dateDe(d, annee);
      if (date >= debut && date < fin && garder(d.pays)) resultat.push({ date, nom: d.nom, pays: d.pays, type: d.type, lieu: d.lieu ?? null, note: null, ajoutId: null });
    }
    for (const a of ajouts) {
      const date = a.quand.length === 5 ? `${annee}-${a.quand}` : a.quand;
      if (a.quand.length > 5 && Number(a.quand.slice(0, 4)) !== annee) continue;
      // Un 29 février « chaque année » ne revient que les années bissextiles.
      if (a.quand === "02-29" && new Date(Date.UTC(annee, 1, 29)).getUTCMonth() !== 1) continue;
      if (date >= debut && date < fin && garder(a.pays)) resultat.push({ date, nom: a.nom, pays: a.pays, type: a.type, lieu: a.lieu, note: a.note, ajoutId: a.id });
    }
  }
  const ordre: Record<TypeDate, number> = { ferie: 0, commerce: 1, fete: 2, journee: 3 };
  return resultat.sort((a, b) => a.date.localeCompare(b.date) || ordre[a.type] - ordre[b.type] || a.nom.localeCompare(b.nom, "fr"));
}
