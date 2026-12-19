/**
 * Liste des publications : onglets d'état, critères lus dans l'adresse et
 * conversion vers les filtres de `listerPublications`.
 *
 * Tout est dans l'adresse (`/planner/publications?onglet=echecs&client=…&q=…`) pour
 * qu'une vue se garde en favori. Fichier pur, testé dans
 * __tests__/onglets.test.ts.
 */
import type { EtatValidation, Reseau, StatutPublication } from "@myc/planner-prisma";

import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import {
  ajouterJoursLocal,
  debutDeMois,
  debutDeSemaine,
  estHeureLocaleValide,
  finDeMois,
  finDeSemaine,
  localVersUtc,
  utcVersLocal,
} from "@planner/lib/dates";
import { ETATS_COMBINES, type EtatCombine } from "@planner/lib/publications/etat";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";

// ───────────────────────── Onglets ─────────────────────────

export const ONGLETS = [
  "toutes",
  "brouillons",
  "a-valider",
  "programmees",
  "publiees",
  "echecs",
] as const;
export type Onglet = (typeof ONGLETS)[number];

export const LIBELLES_ONGLET: Record<Onglet, string> = {
  toutes: "Toutes",
  brouillons: "Brouillons",
  "a-valider": "À valider",
  programmees: "Programmées",
  publiees: "Publiées",
  echecs: "Échecs",
};

/** Phrase d'état vide de chaque onglet. */
export const VIDES_ONGLET: Record<Onglet, string> = {
  toutes: "Aucune publication pour le moment.",
  brouillons: "Aucun brouillon en préparation.",
  "a-valider": "Rien n'attend la validation d'un client.",
  programmees: "Aucune publication prête à partir.",
  publiees: "Aucune publication n'est encore partie.",
  echecs: "Aucun échec : tout est parti comme prévu.",
};

export interface FiltreEtat {
  statuts?: StatutPublication[];
  validations?: EtatValidation[];
}

/**
 * Filtre de chaque onglet, sur les deux axes de la publication.
 *
 *   À valider    programmée, mais sans l'accord du client (à envoyer, en
 *                attente, modification demandée, validation en retard) ;
 *   Programmées  prête à partir ou en train de partir ;
 *   Échecs       échec complet ou publication partie en partie.
 *
 * Les publications annulées ne sont que dans « Toutes ».
 */
export function filtreDeLOnglet(onglet: Onglet): FiltreEtat {
  switch (onglet) {
    case "toutes":
      return {};
    case "brouillons":
      return { statuts: ["BROUILLON"] };
    case "a-valider":
      return {
        statuts: ["PROGRAMME"],
        validations: ["A_ENVOYER", "EN_ATTENTE", "MODIFS_DEMANDEES"],
      };
    case "programmees":
      return { statuts: ["PROGRAMME", "EN_COURS"], validations: ["NON_REQUISE", "APPROUVEE"] };
    case "publiees":
      return { statuts: ["PUBLIE"] };
    case "echecs":
      return { statuts: ["ERREUR", "PARTIEL"] };
  }
}

/** Onglet (hors « Toutes ») dans lequel se range un état combiné ; null pour une annulée. */
export function ongletDeLEtat(etat: EtatCombine): Exclude<Onglet, "toutes"> | null {
  switch (etat) {
    case "brouillon":
      return "brouillons";
    case "a_envoyer":
    case "en_attente":
    case "modifs_demandees":
    case "validation_en_retard":
      return "a-valider";
    case "approuvee":
    case "programmee":
    case "deposee":
    case "en_cours":
      return "programmees";
    case "publiee":
      return "publiees";
    case "partielle":
    case "echec":
      return "echecs";
    case "annulee":
      return null;
  }
}

// ───────────────────────── Période ─────────────────────────

export const PERIODES = [
  "toutes",
  "aujourdhui",
  "semaine",
  "mois",
  "prochains-30",
  "passes-30",
  "sans-date",
  "dates",
] as const;
export type Periode = (typeof PERIODES)[number];

export const LIBELLES_PERIODE: Record<Periode, string> = {
  toutes: "Toutes les dates",
  aujourdhui: "Aujourd'hui",
  semaine: "Cette semaine",
  mois: "Ce mois-ci",
  "prochains-30": "Les 30 prochains jours",
  "passes-30": "Les 30 derniers jours",
  "sans-date": "Sans date",
  dates: "Dates précises…",
};

const MOTIF_DATE = /^\d{4}-\d{2}-\d{2}$/;

function estDate(valeur: string | null): valeur is string {
  return valeur !== null && MOTIF_DATE.test(valeur) && estHeureLocaleValide(`${valeur}T00:00`);
}

/** Dernier instant d'un jour « 2026-12-07 », dans le fuseau. */
function finDuJour(jour: string, fuseau: string): Date {
  return new Date(localVersUtc(`${jour}T23:59`, fuseau).getTime() + 59_999);
}

export interface Bornes {
  du?: Date;
  au?: Date;
  sansDate?: boolean;
}

/** Bornes de date d'une période, calculées dans le fuseau donné. */
export function bornesDeLaPeriode(
  periode: Periode,
  dates: { du: string | null; au: string | null },
  maintenant: Date,
  fuseau: string = FUSEAU_PAR_DEFAUT,
): Bornes {
  const aujourdhui = utcVersLocal(maintenant, fuseau).slice(0, 10);
  const debutDuJour = (jour: string) => localVersUtc(`${jour}T00:00`, fuseau);
  const decale = (jours: number) => ajouterJoursLocal(`${aujourdhui}T00:00`, jours).slice(0, 10);

  switch (periode) {
    case "toutes":
      return {};
    case "aujourdhui":
      return { du: debutDuJour(aujourdhui), au: finDuJour(aujourdhui, fuseau) };
    case "semaine":
      return { du: debutDeSemaine(maintenant, fuseau), au: finDeSemaine(maintenant, fuseau) };
    case "mois":
      return { du: debutDeMois(maintenant, fuseau), au: finDeMois(maintenant, fuseau) };
    case "prochains-30":
      return { du: debutDuJour(aujourdhui), au: finDuJour(decale(30), fuseau) };
    case "passes-30":
      return { du: debutDuJour(decale(-30)), au: finDuJour(aujourdhui, fuseau) };
    case "sans-date":
      return { sansDate: true };
    case "dates": {
      const bornes: Bornes = {};
      if (estDate(dates.du)) bornes.du = debutDuJour(dates.du);
      if (estDate(dates.au)) bornes.au = finDuJour(dates.au, fuseau);
      return bornes;
    }
  }
}

// ───────────────────────── Critères de l'adresse ─────────────────────────

export const PAR_PAGE_LISTE = 25;

export interface CriteresListe {
  onglet: Onglet;
  /** Identifiant du client, ou null pour tous. */
  client: string | null;
  reseau: Reseau | null;
  periode: Periode;
  /** Dates précises (« 2026-12-07 »), lues seulement quand `periode` vaut « dates ». */
  du: string | null;
  au: string | null;
  /** Recherche de texte. */
  q: string;
  /**
   * États précis (ceux du badge), posés par un lien du tableau de bord :
   * `?etat=en_attente&etat=validation_en_retard`. Vide = tout l'onglet.
   */
  etats: EtatCombine[];
  page: number;
}

export const CRITERES_PAR_DEFAUT: CriteresListe = {
  onglet: "toutes",
  client: null,
  reseau: null,
  periode: "toutes",
  du: null,
  au: null,
  q: "",
  etats: [],
  page: 1,
};

type Parametres = Record<string, string | string[] | undefined>;

function premier(valeur: string | string[] | undefined): string | null {
  const v = Array.isArray(valeur) ? valeur[0] : valeur;
  return v === undefined ? null : v;
}

/** États combinés lus dans `etat` (répété), sans doublon ni valeur inconnue, dans l'ordre du badge. */
function lireEtats(valeur: string | string[] | undefined): EtatCombine[] {
  const lus = new Set(Array.isArray(valeur) ? valeur : valeur === undefined ? [] : [valeur]);
  return ETATS_COMBINES.filter((etat) => lus.has(etat));
}

/** Lit les critères dans les paramètres de l'adresse ; toute valeur inconnue retombe sur le défaut. */
export function lireCriteres(parametres: Parametres): CriteresListe {
  const onglet = premier(parametres.onglet);
  const reseau = premier(parametres.reseau);
  const periode = premier(parametres.periode);
  // `marque` est l'autre nom du même filtre (liens venus des autres écrans).
  const client = (premier(parametres.client) ?? premier(parametres.marque) ?? "").trim();
  const du = premier(parametres.du);
  const au = premier(parametres.au);
  const page = Number.parseInt(premier(parametres.page) ?? "1", 10);
  // Deux dates sans période choisie : ce sont des dates précises.
  const periodeLue = (PERIODES as readonly string[]).includes(periode ?? "")
    ? (periode as Periode)
    : estDate(du) || estDate(au)
      ? "dates"
      : "toutes";

  return {
    onglet: (ONGLETS as readonly string[]).includes(onglet ?? "") ? (onglet as Onglet) : "toutes",
    client: client !== "" && client.length <= 80 ? client : null,
    reseau: (LISTE_RESEAUX as readonly string[]).includes(reseau ?? "") ? (reseau as Reseau) : null,
    periode: periodeLue,
    du: periodeLue === "dates" && estDate(du) ? du : null,
    au: periodeLue === "dates" && estDate(au) ? au : null,
    q: (premier(parametres.q) ?? "").trim().slice(0, 100),
    etats: lireEtats(parametres.etat),
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, 10_000) : 1,
  };
}

/** Des filtres sont-ils posés (hors onglet et page) ? */
export function aDesFiltres(criteres: CriteresListe): boolean {
  return (
    criteres.client !== null ||
    criteres.reseau !== null ||
    criteres.periode !== "toutes" ||
    criteres.q !== "" ||
    criteres.etats.length > 0
  );
}

/** Adresse de la liste pour ces critères ; les valeurs par défaut sont omises. */
export function adresseListe(criteres: Partial<CriteresListe> = {}): string {
  const c = { ...CRITERES_PAR_DEFAUT, ...criteres };
  const parametres = new URLSearchParams();
  if (c.onglet !== "toutes") parametres.set("onglet", c.onglet);
  if (c.client) parametres.set("client", c.client);
  if (c.reseau) parametres.set("reseau", c.reseau);
  if (c.periode !== "toutes") parametres.set("periode", c.periode);
  if (c.periode === "dates") {
    if (c.du) parametres.set("du", c.du);
    if (c.au) parametres.set("au", c.au);
  }
  if (c.q) parametres.set("q", c.q);
  for (const etat of c.etats) parametres.append("etat", etat);
  if (c.page > 1) parametres.set("page", String(c.page));
  const requete = parametres.toString();
  return requete ? `/planner/publications?${requete}` : "/planner/publications";
}

/** Filtres de `listerPublications` (lib/publications/requetes.ts) pour ces critères. */
export interface FiltresListe extends FiltreEtat, Bornes {
  marqueIds?: string[];
  reseaux?: Reseau[];
  recherche?: string;
  etats?: EtatCombine[];
  page: number;
  parPage: number;
}

export function versFiltres(
  criteres: CriteresListe,
  maintenant: Date,
  fuseau: string = FUSEAU_PAR_DEFAUT,
): FiltresListe {
  return {
    ...filtreDeLOnglet(criteres.onglet),
    ...bornesDeLaPeriode(criteres.periode, { du: criteres.du, au: criteres.au }, maintenant, fuseau),
    ...(criteres.client ? { marqueIds: [criteres.client] } : {}),
    ...(criteres.reseau ? { reseaux: [criteres.reseau] } : {}),
    ...(criteres.q ? { recherche: criteres.q } : {}),
    ...(criteres.etats.length > 0 ? { etats: criteres.etats } : {}),
    page: criteres.page,
    parPage: PAR_PAGE_LISTE,
  };
}
