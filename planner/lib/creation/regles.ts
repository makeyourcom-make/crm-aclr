/**
 * « Créer avec Claude » (contrat, section 94) : formes et limites. Sans base :
 * utilisable dans le navigateur comme sur le serveur.
 */
import type { FormatCible, Reseau } from "@myc/planner-prisma";
import { z } from "zod";

import { postDeDepart, SchemaPropositionAgent, titreYoutube, type FormatMontage, type PropositionAgent } from "@planner/lib/agent/regles";
import { utcVersLocal } from "@planner/lib/dates";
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
  reel: { libelle: "Reel", aide: "Une vidéo courte ; avec un Reel en exemple, il est refait plan par plan pour ton client", formats: ["bande_annonce", "livre", "lecture"] },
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
  /** Ce que l'agent a vu dans l'exemple donné : sa construction, plan par plan (section 99). Sert aux corrections. */
  exemple: z.string().default(""),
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

// ───────────────────────── Où en est une création ─────────────────────────

/** Les passages de l'agent : à la demie, de 8h30 à 21h30, heure de Zurich (la même règle que sa tâche Claude). */
export const PASSAGES = { premiere: 8, derniere: 21, minute: 30 } as const;
/** Il part une à deux minutes après la demie et répond en quelques minutes. */
const PASSAGE_MINUTES = 10;
const FUSEAU_AGENT = "Europe/Zurich";

/** Le passage qui prendra une demande écrite à `depuis` : « 14h30 », « demain à 8h30 », ou « enCours » pendant qu'il a lieu. */
export function prochainPassage(depuis: Date, maintenant: Date): { quand: string; enCours: boolean } {
  const [jour, heure] = utcVersLocal(maintenant, FUSEAU_AGENT).split("T");
  const [h, m] = heure.split(":").map(Number);
  const { premiere, derniere, minute } = PASSAGES;
  const ici = h * 60 + m - minute;
  const debutPassage = h * 60 + minute;
  const [jourDemande, heureDemande] = utcVersLocal(depuis, FUSEAU_AGENT).split("T");
  const [hd, md] = heureDemande.split(":").map(Number);
  const avantLui = jourDemande < jour || hd * 60 + md <= debutPassage;
  if (h >= premiere && h <= derniere && m >= minute && m < minute + PASSAGE_MINUTES && avantLui) return { quand: `${h}h${minute}`, enCours: true };
  const suivante = Math.max(premiere, Math.floor(ici / 60) + 1);
  return { quand: suivante > derniere ? `demain à ${premiere}h${minute}` : `${suivante}h${minute}`, enCours: false };
}

export interface SuiviCreation {
  /** « attente » : à Claude de jouer ; « fabrication » : à l'ordinateur ; « reponse » : à la personne. */
  etape: "attente" | "fabrication" | "reponse";
  titre: string;
  detail: string;
}

/** Une phrase claire pour la personne qui attend. `visuels` : l'état de la dernière version. */
export function suiviCreation(c: Pick<Creation, "etat" | "majLe" | "echanges" | "versions" | "appele">, visuels: "pret" | "en_cours" | "rate" | null, maintenant: Date): SuiviCreation {
  if (c.etat === "en_cours") return { etape: "attente", titre: "Claude y travaille en ce moment", detail: "Compte quelques minutes." };
  if (c.etat === "demande") {
    if (c.appele) return { etape: "attente", titre: "Claude a été appelé", detail: "Compte quelques minutes." };
    const demandeLe = new Date(c.echanges.findLast((e) => e.de === "personne")?.le ?? c.majLe);
    const p = prochainPassage(demandeLe, maintenant);
    return p.enCours
      ? { etape: "attente", titre: "En traitement : Claude passe en ce moment", detail: "Compte quelques minutes." }
      : { etape: "attente", titre: `En traitement : réponse vers ${p.quand}`, detail: "Claude passe une fois par heure. Reviens quelques minutes après : tout est gardé." };
  }
  const derniere = c.versions.at(-1);
  if (derniere && c.echanges.at(-1)?.version !== null) {
    if (visuels === "en_cours") return { etape: "fabrication", titre: "Les visuels se fabriquent", detail: "Une à trois minutes si l'ordinateur de l'agence est allumé, sinon à son retour." };
    if (visuels === "rate") return { etape: "reponse", titre: "Les visuels n'ont pas pu être fabriqués", detail: "Ouvre la création et relance la fabrication." };
    return { etape: "reponse", titre: `La version ${derniere.numero} est prête`, detail: "Regarde-la, corrige-la ou garde-la." };
  }
  return { etape: "reponse", titre: "Claude t'a répondu", detail: "Il attend ta réponse pour continuer." };
}
