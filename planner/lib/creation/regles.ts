/**
 * « Créer avec Claude » (contrat, section 94) : formes et limites. Sans base :
 * utilisable dans le navigateur comme sur le serveur.
 */
import type { FormatCible, Reseau } from "@myc/planner-prisma";
import { z } from "zod";

import { postDeDepart, SchemaPropositionAgent, titreYoutube, type FormatMontage, type PropositionAgent } from "@planner/lib/agent/regles";
import { optionsParDefaut, RESEAUX, type OptionsCible } from "@planner/lib/reseaux";

export const DEMANDE_MAX = 1500;
export const MESSAGE_MAX = 1200;
export const TEXTE_MAX = 2200;
export const PHOTOS_MAX = 10;
export const VERSIONS_MAX = 20;
/** Une création prise par l'agent et jamais rendue est reprise après ce délai. */
export const PRISE_MINUTES = 15;

export const SOUHAITS = {
  carrousel: { libelle: "Carrousel", aide: "3 à 8 images à faire défiler", formats: ["carrousel"] },
  reel: { libelle: "Reel", aide: "Une vidéo courte faite avec tes photos, des phrases et une musique", formats: ["livre", "lecture"] },
  visuel: { libelle: "Image", aide: "Une seule image", formats: ["visuel"] },
  story: { libelle: "Story", aide: "Une image verticale", formats: ["story"] },
} as const satisfies Record<string, { libelle: string; aide: string; formats: readonly FormatMontage[] }>;
export type Souhait = keyof typeof SOUHAITS;
export const LISTE_SOUHAITS = Object.keys(SOUHAITS) as [Souhait, ...Souhait[]];

const SchemaEchange = z.object({
  de: z.enum(["personne", "agent"]),
  texte: z.string(),
  le: z.string(),
  /** La version que ce message accompagne (agent) ou vise (personne) ; null : une question, ou la première demande. */
  version: z.number().int().nullable().default(null),
});
const SchemaVersion = z.object({
  numero: z.number().int().positive(),
  le: z.string(),
  texte: z.string(),
  textes: z.record(z.string(), z.string()).default({}),
  /** Les visuels finis ; vides tant que l'ordinateur les fabrique. */
  mediaIds: z.array(z.string()),
  /** null : les fichiers de la médiathèque sont publiés tels quels. */
  montage: SchemaPropositionAgent.shape.montage,
});
export const SchemaCreation = z.object({
  id: z.string(),
  marqueId: z.string(),
  parId: z.string(),
  parNom: z.string(),
  creeLe: z.string(),
  majLe: z.string(),
  souhait: z.enum(LISTE_SOUHAITS),
  /** L'heure choisie dans le calendrier avant d'ouvrir l'écran ; null : à choisir à la fin. */
  heureLocale: z.string().nullable(),
  /** Les photos et vidéos données par la personne. */
  mediaIds: z.array(z.string()),
  /** demande : à l'agent de jouer ; en_cours : il y travaille ; a_relire : à la personne de jouer. */
  etat: z.enum(["demande", "en_cours", "a_relire", "terminee", "abandonnee"]),
  priseLe: z.string().nullable(),
  /** L'agent a été appelé tout de suite ; faux : il passera à l'heure suivante. */
  appele: z.boolean(),
  echanges: z.array(SchemaEchange),
  versions: z.array(SchemaVersion),
  publicationId: z.string().nullable(),
});
export type Creation = z.infer<typeof SchemaCreation>;
export type VersionCreation = Creation["versions"][number];

/** Le travail de l'ordinateur porte ce nom : une version précise d'une création. */
export const cleVersion = (creationId: string, numero: number) => `${creationId}#${numero}`;

/** À l'agent de jouer : demandée, ou prise il y a trop longtemps sans réponse. */
export const attendLAgent = (c: Pick<Creation, "etat" | "priseLe">, maintenant: Date) =>
  c.etat === "demande" || (c.etat === "en_cours" && (!c.priseLe || Date.parse(c.priseLe) < maintenant.getTime() - PRISE_MINUTES * 60_000));

/** Ce réseau prend-il cette publication ? Format et réglages de départ, sinon null. */
export function postDuCompte(
  souhait: Souhait,
  v: Pick<VersionCreation, "montage" | "texte" | "textes">,
  types: readonly string[],
  compte: { id: string; reseau: Reseau },
): { format: FormatCible; titre: string; options: OptionsCible } | null {
  const formats: readonly FormatCible[] = RESEAUX[compte.reseau].formats;
  if (v.montage) {
    const depart = postDeDepart({ montage: v.montage as PropositionAgent["montage"], youtube: null, texte: v.texte, textes: v.textes }, compte);
    return formats.includes(depart.format) ? depart : null;
  }
  const texte = v.textes[compte.id] ?? v.texte;
  const video = types.includes("VIDEO");
  const voulus: readonly FormatCible[] =
    souhait === "story" ? ["STORY"] : video ? ["REEL", "SHORT", "VIDEO"] : types.length > 1 ? ["CARROUSEL", "PUBLICATION"] : ["PUBLICATION", "GBP_ACTUALITE"];
  const format = voulus.find((f) => formats.includes(f));
  return format ? { format, titre: compte.reseau === "YOUTUBE" ? titreYoutube(texte) : "", options: optionsParDefaut(compte.reseau, format) } : null;
}
