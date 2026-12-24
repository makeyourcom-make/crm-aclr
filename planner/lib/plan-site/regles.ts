/**
 * Référencement et plan du blog d'un client (contrat, section 64). Fichier pur :
 * rubriques, fréquences, calendrier des articles sur douze mois.
 */
import { z } from "zod";

export const CHAMP_MAX = 1500;
export const SUJET_MAX = 200;

/** Ce que l'agence attend du référencement de ce client. Lu par l'agent avant de toucher au site. */
export const RUBRIQUES_REFERENCEMENT = [
  { cle: "attentes", titre: "Attentes", aide: "Ce que le référencement doit apporter : être trouvé sur quoi, par qui, pour quelles demandes." },
  { cle: "motsCles", titre: "Mots-clés visés", aide: "Les recherches sur lesquelles le site doit sortir, de la plus importante à la moins importante. Une recherche par ligne." },
  { cle: "zones", titre: "Zone géographique", aide: "Villes, régions ou pays où le client veut être trouvé." },
  { cle: "pages", titre: "Pages importantes", aide: "Les pages à pousser en priorité (services, réservation, contact…)." },
  { cle: "aNePasToucher", titre: "À ne pas toucher", aide: "Pages, textes ou réglages que l'agent ne modifie jamais sans demander." },
] as const;

export type CleReferencement = (typeof RUBRIQUES_REFERENCEMENT)[number]["cle"];
export type Referencement = Record<CleReferencement, string>;
export const REFERENCEMENT_VIDE: Referencement = { attentes: "", motsCles: "", zones: "", pages: "", aNePasToucher: "" };

export const FREQUENCES = [
  { cle: "semaine", libelle: "Un article par semaine", nombre: 52 },
  { cle: "deux_par_mois", libelle: "Deux articles par mois", nombre: 24 },
  { cle: "mois", libelle: "Un article par mois", nombre: 12 },
] as const;
export type Frequence = (typeof FREQUENCES)[number]["cle"];

const champ = z.string().trim().max(CHAMP_MAX, `${CHAMP_MAX} caractères au plus par rubrique.`);
export const SchemaReferencement = z.object({
  attentes: champ,
  motsCles: champ,
  zones: champ,
  pages: champ,
  aNePasToucher: champ,
});

const JOUR = /^\d{4}-\d{2}-\d{2}$/;

export const SchemaLigne = z.object({
  /** Stable : la ligne garde son identifiant quand la fréquence change. */
  id: z.string().min(1).max(40),
  /** Jour prévu de mise en ligne, AAAA-MM-JJ. */
  date: z.string().regex(JOUR),
  sujet: z.string().trim().max(SUJET_MAX),
  motCle: z.string().trim().max(SUJET_MAX),
  /** Sujet choisi par l'agent dans une ligne vide (l'équipe peut le changer). */
  parAgent: z.boolean().optional(),
  /** Article écrit pour cette ligne. */
  publicationId: z.string().max(40).optional(),
});
export type LignePlan = z.infer<typeof SchemaLigne>;

export const SchemaBlogPlan = z.object({
  frequence: z.enum(["semaine", "deux_par_mois", "mois"]),
  /** Premier article, AAAA-MM-JJ. */
  debut: z.string().regex(JOUR),
  /** Site où les articles paraissent ; null : le seul site du client. */
  canalId: z.string().max(40).nullable(),
  lignes: z.array(SchemaLigne).max(52),
});
export type BlogPlan = z.infer<typeof SchemaBlogPlan>;

export const SchemaPlanSite = z.object({
  referencement: SchemaReferencement,
  blog: SchemaBlogPlan.nullable(),
  modifieLe: z.string(),
  modifiePar: z.string(),
});
export type PlanSite = z.infer<typeof SchemaPlanSite>;

const nombreDe = (frequence: Frequence) => FREQUENCES.find((f) => f.cle === frequence)?.nombre ?? 12;

function versJour(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Le jour de `debut` décalé de `mois` mois, jour du mois ramené au 28 au plus (pas de 31 février). */
function plusMois(debut: string, mois: number, jour: number): string {
  const [a, m] = debut.split("-").map(Number);
  return versJour(new Date(Date.UTC(a, m - 1 + mois, Math.min(jour, 28))));
}

/**
 * Les jours de mise en ligne sur douze mois. Semaine : tous les 7 jours.
 * Mois : le même jour chaque mois. Deux par mois : le jour J et J + 14 (J au plus le 14).
 */
export function joursDuPlan(frequence: Frequence, debut: string): string[] {
  const jour = Number(debut.slice(8, 10));
  const n = nombreDe(frequence);
  if (frequence === "semaine") {
    const base = Date.parse(`${debut}T00:00:00Z`);
    return Array.from({ length: n }, (_, k) => versJour(new Date(base + k * 7 * 86_400_000)));
  }
  if (frequence === "mois") return Array.from({ length: n }, (_, k) => plusMois(debut, k, jour));
  const j = Math.min(jour, 14);
  return Array.from({ length: n }, (_, k) => plusMois(debut, Math.floor(k / 2), j + (k % 2) * 14));
}

/**
 * Le plan recalé sur une fréquence ou un premier jour : les sujets gardent leur
 * ordre, les jours sont recalculés. Les lignes en trop sont retirées (l'écran
 * prévient avant), les manquantes arrivent vides.
 */
export function recalerPlan(lignes: LignePlan[], frequence: Frequence, debut: string, nouvelId: () => string): LignePlan[] {
  return joursDuPlan(frequence, debut).map((date, k) => {
    const avant = lignes[k];
    return avant ? { ...avant, date } : { id: nouvelId(), date, sujet: "", motCle: "" };
  });
}

/** Lignes qui seraient retirées avec un sujet ou un article : à annoncer avant de changer. */
export function lignesPerdues(lignes: LignePlan[], frequence: Frequence): LignePlan[] {
  return lignes.slice(nombreDe(frequence)).filter((l) => l.sujet || l.publicationId);
}

/** Premier jour proposé : le 1er du mois prochain. */
export function debutParDefaut(aujourdhui: string): string {
  return plusMois(aujourdhui, 1, 1);
}

export type EtatLigne = "sans_sujet" | "a_ecrire" | "en_preparation" | "programme" | "en_ligne";
export const LIBELLE_ETAT: Record<EtatLigne, string> = {
  sans_sujet: "Sans sujet",
  a_ecrire: "À écrire",
  en_preparation: "En préparation",
  programme: "Programmé",
  en_ligne: "En ligne",
};

/** État d'une ligne d'après sa publication (statut de la publication, ou absente). */
export function etatLigne(ligne: LignePlan, statutPublication: string | null): EtatLigne {
  if (ligne.publicationId && statutPublication && statutPublication !== "ANNULE") {
    if (statutPublication === "PUBLIE") return "en_ligne";
    if (statutPublication === "PROGRAMME") return "programme";
    return "en_preparation";
  }
  return ligne.sujet ? "a_ecrire" : "sans_sujet";
}
