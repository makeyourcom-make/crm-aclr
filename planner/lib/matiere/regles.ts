/**
 * « Matière du jour » (contrat, section 65) : des faits réels racontés par
 * l'équipe (anecdote, chiffre, moment, réussite, coulisses), une ligne chacun,
 * validés un par un. L'agent ne construit ses posts que sur des lignes
 * validées. Fichier pur.
 */
import { z } from "zod";

export const TEXTE_MATIERE_MAX = 600;
export const LIGNES_MATIERE_MAX = 400;
/** Une proposition s'appuie sur trois lignes au plus. */
export const MATIERE_PAR_PROPOSITION = 3;

export const TYPES_MATIERE = [
  { cle: "anecdote", libelle: "Anecdote" },
  { cle: "chiffre", libelle: "Chiffre" },
  { cle: "moment", libelle: "Moment de la journée" },
  { cle: "reussite", libelle: "Réussite" },
  { cle: "coulisses", libelle: "Coulisses" },
  { cle: "autre", libelle: "Autre" },
] as const;
export type TypeMatiere = (typeof TYPES_MATIERE)[number]["cle"];
const CLES_TYPES = TYPES_MATIERE.map((t) => t.cle) as [TypeMatiere, ...TypeMatiere[]];
export const libelleType = (t: TypeMatiere) => TYPES_MATIERE.find((x) => x.cle === t)?.libelle ?? t;

export const SchemaLigneMatiere = z.object({
  id: z.string(),
  type: z.enum(CLES_TYPES),
  texte: z.string().min(1).max(TEXTE_MATIERE_MAX),
  /** Jour du fait (AAAA-MM-JJ). */
  jour: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Le client concerné, s'il y en a un. */
  clientId: z.string().nullable(),
  /** Le client a dit oui pour être nommé ; non : l'agent n'en parle que sans le nommer. */
  clientDAccord: z.boolean(),
  /** a_valider : proposée par l'agent ; validee : utilisable ; ecartee : jamais utilisée. */
  statut: z.enum(["a_valider", "validee", "ecartee"]),
  auteur: z.string(),
  creeLe: z.string(),
  valideLe: z.string().nullable(),
  validePar: z.string().nullable(),
});
export type LigneMatiere = z.infer<typeof SchemaLigneMatiere>;

export const SchemaMatiere = z.object({ lignes: z.array(SchemaLigneMatiere).max(LIGNES_MATIERE_MAX) });
export type Matiere = z.infer<typeof SchemaMatiere>;

/** Ce qu'en a fait l'agent, lu sur ses propositions. */
export type UsageMatiere = "libre" | "proposee" | "utilisee";
export const LIBELLE_USAGE: Record<UsageMatiere, string> = { libre: "Pas encore utilisée", proposee: "Dans une proposition", utilisee: "Utilisée" } // « Utilisée » ne s'affiche plus : la ligne est retirée à l'acceptation.;

/** Saisie d'une ligne par l'équipe ou par l'agent. */
export const SchemaSaisieMatiere = z.object({
  type: z.enum(CLES_TYPES),
  texte: z.string().trim().min(1, "Écris le fait en une ou deux phrases.").max(TEXTE_MATIERE_MAX, `${TEXTE_MATIERE_MAX} caractères au plus.`),
  jour: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Le jour s'écrit ainsi : 2026-12-18."),
  clientId: z.string().trim().max(80).nullable().default(null),
  clientDAccord: z.boolean().default(false),
});

/**
 * L'usage d'une ligne d'après les propositions de l'agent : une proposition
 * refusée la rend libre ; une proposition refaite passe le relais à sa
 * nouvelle version.
 */
export function usageDe(
  ligneId: string,
  propositions: readonly { statut: string; matiereIds: readonly string[] }[],
): UsageMatiere {
  let usage: UsageMatiere = "libre";
  for (const p of propositions) {
    if (!p.matiereIds.includes(ligneId)) continue;
    if (p.statut === "acceptee") return "utilisee";
    // Une version refaite (« retouchee ») ne compte plus : sa nouvelle version reprend les mêmes lignes.
    if (p.statut === "a_decider" || p.statut === "a_retoucher") usage = "proposee";
  }
  return usage;
}

/** Le compte de l'agence : seul à avoir cet espace (demande d'Arthur, 18.12). */
export const estMarqueAgence = (nom: string) => nom.trim().toLowerCase().replace(/\s+/g, " ") === "make your com";
