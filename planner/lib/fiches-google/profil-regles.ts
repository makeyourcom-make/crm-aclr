/**
 * Fiche Google « parfaite et à jour » (contrat, section 67) : ce que l'extension lit
 * de la fiche, et les modifications proposées puis validées. Fichier pur.
 *
 * Trois sortes de modifications sont appliquées par l'extension, une fois validées
 * par une personne : la description, un service ajouté, un horaire exceptionnel.
 * Tout le reste (nom, adresse, téléphone, catégorie principale, horaires normaux,
 * attributs, photos…) est une demande « à faire à la main » : une erreur peut faire
 * suspendre la fiche par Google. « Supprimer » et « Marquer comme fermé » ne sont
 * jamais touchés.
 */
import { z } from "zod";

import { utcVersLocal } from "@planner/lib/dates";

export const DESCRIPTION_MAX = 750;
export const SERVICE_MAX = 120;
export const MODIFS_MAX = 120;
/** Une fiche est relue après ce nombre de jours. */
export const RELECTURE_JOURS = 25;
/** L'agent repasse sur une fiche après ce nombre de jours. */
export const REVUE_JOURS = 30;

// ───────────────────────── Ce que l'extension lit ─────────────────────────

export const SchemaSection = z.object({ titre: z.string().trim().min(1).max(80), texte: z.string().max(3_000) });

export const SchemaProfilLu = z.object({
  /** Une rubrique par bouton « Modifier … » de la page « Informations sur l'établissement ». */
  sections: z.array(SchemaSection).max(60),
  /** Services cochés ou ajoutés ; null : la page des services n'a pas pu être lue. */
  services: z.array(z.string().trim().min(1).max(SERVICE_MAX)).max(300).nullable(),
  /** Services que Google propose pour la catégorie principale et qui ne sont pas encore sur la fiche. */
  suggestions: z.array(z.string().trim().min(1).max(SERVICE_MAX)).max(100).nullish(),
});
export type ProfilLu = z.infer<typeof SchemaProfilLu>;

const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** « 2026-12-25 » → « 25 déc. 2026 », comme Google l'écrit. */
export function dateGoogle(jour: string): string {
  const [a, m, j] = jour.split("-").map(Number);
  return `${j} ${MOIS_COURTS[m - 1]} ${a}`;
}

/** « 2026-12-25 » → « 25/12/2026 », comme le champ de Google l'attend. */
export const dateChamp = (jour: string) => jour.split("-").reverse().join("/");

const section = (p: ProfilLu | null, titre: string) => p?.sections.find((s) => s.titre === titre)?.texte ?? null;

/** Les jours (AAAA-MM-JJ) qui ont déjà un horaire exceptionnel sur la fiche. */
export function joursExceptionnels(p: ProfilLu | null): string[] {
  const texte = section(p, "Horaires d'ouverture exceptionnels") ?? "";
  const jours: string[] = [];
  for (const m of texte.matchAll(/(\d{1,2}) (janv\.|févr\.|mars|avr\.|mai|juin|juil\.|août|sept\.|oct\.|nov\.|déc\.) (\d{4})/g)) {
    const mois = MOIS_COURTS.indexOf(m[2]) + 1;
    jours.push(`${m[3]}-${String(mois).padStart(2, "0")}-${m[1].padStart(2, "0")}`);
  }
  return jours;
}

/** L'essentiel de la fiche lue, pour l'écran et l'agent. */
export function resumeProfil(p: ProfilLu | null) {
  return {
    description: section(p, "Description"),
    categories: section(p, "Catégorie d'activité"),
    horaires: section(p, "Horaires d'ouverture"),
    horairesExceptionnels: section(p, "Horaires d'ouverture exceptionnels"),
    services: p?.services ?? null,
  };
}

// ───────────────────────── Modifications ─────────────────────────

/** Ce qui se change à la main : une erreur peut faire suspendre la fiche. */
export const CHAMPS_A_LA_MAIN = ["nom", "categorie", "telephone", "adresse", "horaires", "site", "attributs", "photos", "produits", "autre"] as const;
export const LIBELLE_CHAMP: Record<(typeof CHAMPS_A_LA_MAIN)[number], string> = {
  nom: "Nom",
  categorie: "Catégories",
  telephone: "Téléphone",
  adresse: "Adresse et zones desservies",
  horaires: "Horaires normaux",
  site: "Site et liens",
  attributs: "Attributs",
  photos: "Photos",
  produits: "Produits",
  autre: "Autre",
};

const Heure = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Une heure s'écrit HH:MM.");
const Jour = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Une date s'écrit AAAA-MM-JJ.");

export const SchemaChangement = z.discriminatedUnion("type", [
  z.object({ type: z.literal("description"), texte: z.string().trim().min(80, "Une description fait au moins 80 caractères.").max(DESCRIPTION_MAX, `Google limite la description à ${DESCRIPTION_MAX} caractères.`) }),
  z.object({ type: z.literal("service"), nom: z.string().trim().min(3).max(SERVICE_MAX, `Google limite un service à ${SERVICE_MAX} caractères.`) }),
  z
    .object({ type: z.literal("horaire_exceptionnel"), jour: Jour, ferme: z.boolean(), ouvre: Heure.nullish(), fermeA: Heure.nullish(), occasion: z.string().trim().max(80).nullish() })
    .refine((h) => h.ferme || (h.ouvre && h.fermeA && h.ouvre < h.fermeA), "Un jour ouvert a une heure d'ouverture et une heure de fermeture, dans l'ordre."),
  z.object({ type: z.literal("a_la_main"), champ: z.enum(CHAMPS_A_LA_MAIN), texte: z.string().trim().min(5).max(600) }),
]);
export type Changement = z.infer<typeof SchemaChangement>;

export const STATUTS_MODIF = ["a_valider", "validee", "a_blanc", "appliquee", "faite_main", "refusee", "echec", "a_verifier"] as const;
export type StatutModif = (typeof STATUTS_MODIF)[number];

export const SchemaModif = z.object({
  id: z.string(),
  changement: SchemaChangement,
  pourquoi: z.string().max(400).nullable(),
  auteur: z.string(),
  parAgent: z.boolean(),
  statut: z.enum(STATUTS_MODIF),
  creeLe: z.string(),
  decideLe: z.string().nullable(),
  decidePar: z.string().nullable(),
  appliqueLe: z.string().nullable(),
  message: z.string().nullable(),
  /** Prise par l'extension. */
  prisLe: z.string().nullable(),
  accordLe: z.string().nullable(),
  prises: z.number().int(),
});
export type Modif = z.infer<typeof SchemaModif>;

export const SchemaEtatFiche = z.object({
  luLe: z.string().nullable(),
  essaiLe: z.string().nullable(),
  demandeLe: z.string().nullable(),
  revueLe: z.string().nullable(),
  erreur: z.string().nullable(),
  profil: SchemaProfilLu.nullable(),
  modifs: z.array(SchemaModif),
});
export type EtatFiche = z.infer<typeof SchemaEtatFiche>;
export const ETAT_VIDE: EtatFiche = { luLe: null, essaiLe: null, demandeLe: null, revueLe: null, erreur: null, profil: null, modifs: [] };

/** L'extension sait appliquer ce changement. */
export const parExtension = (c: Changement) => c.type !== "a_la_main";

/** Encore ouverte : ni faite, ni refusée. */
export const enCours = (m: Modif) => ["a_valider", "validee", "a_verifier"].includes(m.statut);

/**
 * Une modification datée dont le jour est passé ne sert plus à rien : elle disparaît
 * d'elle-même, validée ou non (demande d'Arthur, 30.12.2026). Le jour même, elle compte
 * encore. Ce qui a été fait ou refusé reste dans l'historique.
 */
export function sansPerimees(modifs: readonly Modif[], maintenant: Date): Modif[] {
  const aujourdhui = utcVersLocal(maintenant, "Europe/Zurich").slice(0, 10);
  return modifs.filter((m) => m.changement.type !== "horaire_exceptionnel" || m.changement.jour >= aujourdhui || ["appliquee", "faite_main", "refusee"].includes(m.statut));
}

/** Deux changements qui disent la même chose. */
export function memeChangement(a: Changement, b: Changement): boolean {
  if (a.type !== b.type) return false;
  const n = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  switch (a.type) {
    case "description":
      return b.type === "description";
    case "service":
      return b.type === "service" && n(a.nom) === n(b.nom);
    case "horaire_exceptionnel":
      return b.type === "horaire_exceptionnel" && a.jour === b.jour;
    case "a_la_main":
      return b.type === "a_la_main" && a.champ === b.champ && n(a.texte) === n(b.texte);
  }
}

const heures = (h: Extract<Changement, { type: "horaire_exceptionnel" }>) => (h.ferme ? "fermé" : `ouvert de ${h.ouvre} à ${h.fermeA}`);

/** En une ligne, pour l'équipe. */
export function libelleChangement(c: Changement): string {
  switch (c.type) {
    case "description":
      return "Nouvelle description";
    case "service":
      return `Ajouter le service « ${c.nom} »`;
    case "horaire_exceptionnel":
      return `${dateGoogle(c.jour)}${c.occasion ? ` (${c.occasion})` : ""} : ${heures(c)}`;
    case "a_la_main":
      return `${LIBELLE_CHAMP[c.champ]} : à changer à la main`;
  }
}

/** La phrase de « Ce qui a été fait », pour le client (jamais le nom de l'agent). */
export function phraseFait(c: Changement): string {
  switch (c.type) {
    case "description":
      return "Description de la fiche Google réécrite pour mieux répondre aux recherches.";
    case "service":
      return `Service « ${c.nom} » ajouté sur la fiche Google.`;
    case "horaire_exceptionnel":
      return `Horaires du ${dateGoogle(c.jour)}${c.occasion ? ` (${c.occasion})` : ""} indiqués sur la fiche Google : ${heures(c)}.`;
    case "a_la_main":
      if (c.champ === "autre") return "Fiche Google mise à jour.";
      if (c.champ === "attributs") return "Fiche Google mise à jour : informations pratiques.";
      return `Fiche Google mise à jour : ${LIBELLE_CHAMP[c.champ].toLowerCase()}.`;
  }
}

export const LIBELLE_STATUT_MODIF: Record<StatutModif, string> = {
  a_valider: "À valider",
  validee: "Validée, en attente de Chrome",
  a_blanc: "Essai à blanc réussi",
  appliquee: "Faite sur la fiche",
  faite_main: "Faite à la main",
  refusee: "Refusée",
  echec: "Pas faite",
  a_verifier: "À vérifier sur la fiche",
};
