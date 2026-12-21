/**
 * Calculs du calendrier. Fichier pur : aucune lecture en base, aucun accès au
 * fuseau de la machine. Utilisable côté serveur et dans le navigateur.
 *
 * Un « jour » est une date civile au format « 2026-12-07 ». Une publication
 * se range dans le jour LOCAL de son propre fuseau (celui de sa marque) :
 * 23:30 à Zurich et 23:30 à New York tombent le même jour du calendrier, même
 * si six heures les séparent.
 *
 *   joursVisibles(vue, jour)            grille de jours, lundi en tête
 *   bornesRequete(jours)                instants à passer à listerPublications
 *   repartirParJour(publications, jours)
 *   heureApresDepot(publication, jour)  nouvelle heure murale après un dépôt
 *   heureApresGlisser(publication, jour, minutes)  nouveau jour et nouvelle heure
 *   lireParametres / hrefCalendrier     état de l'écran dans l'adresse
 */
import type { EtatValidation, Reseau, StatutPublication } from "@myc/planner-prisma";

import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import {
  ajouterJoursLocal,
  debutDeMois,
  debutDeSemaine,
  estFuseauValide,
  estHeureLocaleValide,
  finDeMois,
  finDeSemaine,
  formatDansFuseau,
  localVersUtc,
  utcVersLocal,
  villeDuFuseau,
} from "@planner/lib/dates";
import { ETATS_COMBINES, type EtatCombine } from "@planner/lib/publications/etat";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";

export type VueCalendrier = "mois" | "semaine";

/** Heure donnée à un brouillon sans date qu'on dépose sur un jour. */
export const HEURE_PAR_DEFAUT = "09:00";

/** Nombre de cartes montrées dans une case du mois avant « +N autres ». */
export const CARTES_PAR_CASE = 3;

/** Nombre de publications chargées au plus pour une période (limite de la fondation). */
export const LIMITE_PERIODE = 500;

/** Pas du glisser-déposer dans la semaine heure par heure, en minutes. */
export const PAS_MINUTES = 15;

const MOTIF_JOUR = /^\d{4}-\d{2}-\d{2}$/;
const HEURE = 60 * 60 * 1000;
/**
 * Marge autour de la période demandée : un fuseau peut avoir jusqu'à 14 heures
 * d'écart avec celui de l'agence. Les publications prises en trop sont
 * écartées ensuite par `repartirParJour`.
 */
const MARGE_FUSEAUX = 15 * HEURE;

// ───────────────────────── Jours ─────────────────────────

/** Vrai pour une date civile qui existe (« 2026-02-30 » est refusé). */
export function estJourValide(jour: string): boolean {
  return MOTIF_JOUR.test(jour) && estHeureLocaleValide(`${jour}T00:00`);
}

/** Jour civil d'un instant, vu dans un fuseau. */
export function jourDe(date: Date, fuseau: string = FUSEAU_PAR_DEFAUT): string {
  return utcVersLocal(date, fuseau).slice(0, 10);
}

/** Ajoute (ou retire) des jours à une date civile. */
export function ajouterJours(jour: string, nombre: number): string {
  return ajouterJoursLocal(`${jour}T00:00`, nombre).slice(0, 10);
}

/** Un instant au milieu du jour, pour interroger les aides de lib/dates.ts. */
function midi(jour: string, fuseau: string): Date {
  return localVersUtc(`${jour}T12:00`, fuseau);
}

/**
 * Met en forme une date civile avec un motif date-fns, en français.
 * @example formaterJour("2026-12-07", "EEEE d MMMM") → "lundi 7 décembre"
 */
export function formaterJour(jour: string, motif: string): string {
  if (!estJourValide(jour)) return "-";
  return formatDansFuseau(new Date(`${jour}T12:00:00.000Z`), "UTC", motif);
}

/**
 * Jours affichés : la semaine (lundi à dimanche) qui contient `jour`, ou
 * toutes les semaines entières qui couvrent son mois (28, 35 ou 42 jours).
 */
export function joursVisibles(
  vue: VueCalendrier,
  jour: string,
  fuseau: string = FUSEAU_PAR_DEFAUT,
): string[] {
  const reference = midi(jour, fuseau);
  const debut =
    vue === "mois"
      ? debutDeSemaine(debutDeMois(reference, fuseau), fuseau)
      : debutDeSemaine(reference, fuseau);
  const fin =
    vue === "mois"
      ? finDeSemaine(finDeMois(reference, fuseau), fuseau)
      : finDeSemaine(reference, fuseau);

  const dernier = jourDe(fin, fuseau);
  const jours: string[] = [];
  for (let j = jourDe(debut, fuseau); j <= dernier; j = ajouterJours(j, 1)) jours.push(j);
  return jours;
}

/**
 * Instants à passer à `listerPublications` pour couvrir une grille de jours,
 * quel que soit le fuseau des marques.
 */
export function bornesRequete(
  jours: readonly string[],
  fuseau: string = FUSEAU_PAR_DEFAUT,
): { du: Date; au: Date } {
  const premier = jours[0];
  const dernier = jours[jours.length - 1];
  const debut = localVersUtc(`${premier}T00:00`, fuseau).getTime();
  const fin = localVersUtc(`${ajouterJours(dernier, 1)}T00:00`, fuseau).getTime();
  return { du: new Date(debut - MARGE_FUSEAUX), au: new Date(fin + MARGE_FUSEAUX) };
}

/** Vrai si le jour est avant aujourd'hui. */
export function estJourPasse(jour: string, aujourdhui: string): boolean {
  return jour < aujourdhui;
}

/** Vrai si les deux jours sont dans le même mois. */
export function memeMois(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

// ───────────────────────── Publications ─────────────────────────

/** Ce qu'il faut d'une publication pour la placer dans le calendrier. */
export interface PublicationPlacee {
  id: string;
  dateProgrammee: string | null;
  heureLocale: string | null;
  fuseau: string;
}

/** Heure murale de la publication dans son fuseau (« 2026-12-07T09:00 »), ou null sans date. */
export function heureLocaleDe(publication: PublicationPlacee): string | null {
  if (publication.dateProgrammee && estFuseauValide(publication.fuseau)) {
    const instant = new Date(publication.dateProgrammee);
    if (Number.isFinite(instant.getTime())) return utcVersLocal(instant, publication.fuseau);
  }
  if (publication.heureLocale && estHeureLocaleValide(publication.heureLocale)) {
    return publication.heureLocale;
  }
  return null;
}

/** Jour local de la publication, dans le fuseau de sa marque ; null sans date. */
export function jourLocalDe(publication: PublicationPlacee): string | null {
  return heureLocaleDe(publication)?.slice(0, 10) ?? null;
}

/**
 * Range les publications par jour local. Chaque jour de la grille a son
 * entrée, même vide ; une publication hors de la grille est écartée. Dans un
 * jour : de la plus matinale à la plus tardive (heure affichée), puis par
 * instant réel.
 */
export function repartirParJour<T extends PublicationPlacee>(
  publications: readonly T[],
  jours: readonly string[],
): Map<string, T[]> {
  const parJour = new Map<string, T[]>(jours.map((jour) => [jour, []]));
  const heures = new Map<string, string>();
  for (const publication of publications) {
    const heure = heureLocaleDe(publication);
    if (!heure) continue;
    const liste = parJour.get(heure.slice(0, 10));
    if (!liste) continue;
    heures.set(publication.id, heure);
    liste.push(publication);
  }
  for (const liste of parJour.values()) {
    liste.sort((a, b) => {
      const parHeure = (heures.get(a.id) ?? "").localeCompare(heures.get(b.id) ?? "");
      if (parHeure !== 0) return parHeure;
      const parInstant = (a.dateProgrammee ?? "").localeCompare(b.dateProgrammee ?? "");
      return parInstant !== 0 ? parInstant : a.id.localeCompare(b.id);
    });
  }
  return parJour;
}

/**
 * Nouvelle heure murale d'une publication déposée sur un jour : l'heure est
 * gardée, seul le jour change. Un brouillon sans date reçoit 09:00.
 *
 * Changement d'heure : une heure qui n'existe pas ce jour-là (02:30 le dernier
 * dimanche de mars à Zurich) est décalée vers l'avant, comme le fera le
 * serveur. Renvoie null si la publication est déjà à cette date : rien à faire.
 */
export function heureApresDepot(
  publication: Pick<PublicationPlacee, "heureLocale" | "fuseau">,
  jour: string,
): string | null {
  if (!estJourValide(jour) || !estFuseauValide(publication.fuseau)) return null;
  const actuelle =
    publication.heureLocale && estHeureLocaleValide(publication.heureLocale)
      ? publication.heureLocale
      : null;
  const voulue = `${jour}T${actuelle ? actuelle.slice(11, 16) : HEURE_PAR_DEFAUT}`;
  const retenue = utcVersLocal(localVersUtc(voulue, publication.fuseau), publication.fuseau);
  return retenue === actuelle ? null : retenue;
}

/**
 * Heure murale d'une carte tirée dans la semaine heure par heure : le jour
 * survolé, et l'heure décalée de `minutes`, calée au quart d'heure (de 00:00 à
 * 23:45). Un décalage de moins d'un demi-pas garde l'heure exacte : changer
 * seulement de jour ne touche pas à 10:07. Heure inexistante (passage à l'heure
 * d'été) : même règle que `heureApresDepot`. Null si rien n'est calculable.
 */
export function heureApresGlisser(publication: PublicationPlacee, jour: string, minutes: number): string | null {
  const actuelle = heureLocaleDe(publication);
  if (!actuelle || !estJourValide(jour) || !estFuseauValide(publication.fuseau)) return null;
  const depart = Number(actuelle.slice(11, 13)) * 60 + Number(actuelle.slice(14, 16));
  const pas = Math.round(minutes / PAS_MINUTES);
  const visee =
    pas === 0
      ? depart
      : Math.min(24 * 60 - PAS_MINUTES, Math.max(0, Math.round((depart + pas * PAS_MINUTES) / PAS_MINUTES) * PAS_MINUTES));
  const deux = (n: number) => String(n).padStart(2, "0");
  const voulue = `${jour}T${deux(Math.floor(visee / 60))}:${deux(visee % 60)}`;
  return utcVersLocal(localVersUtc(voulue, publication.fuseau), publication.fuseau);
}

/** La publication avec sa nouvelle date (affichage immédiat, avant la réponse du serveur). */
export function avecNouvelleHeure<T extends PublicationPlacee>(publication: T, heureLocale: string): T {
  return {
    ...publication,
    heureLocale,
    dateProgrammee: localVersUtc(heureLocale, publication.fuseau).toISOString(),
  };
}

/**
 * Une publication peut changer de date tant qu'elle est en préparation ou
 * programmée et qu'aucun envoi n'a commencé. Le serveur revérifie.
 */
export function estDeplacable(publication: {
  statut: StatutPublication;
  verrouillee: boolean;
}): boolean {
  return (
    !publication.verrouillee &&
    (publication.statut === "BROUILLON" || publication.statut === "PROGRAMME")
  );
}

/**
 * Heure affichée sur une carte : « 09:00 », avec la ville quand on la demande
 * et que le fuseau n'est pas celui de l'agence (« 09:00 · Paris »).
 */
export function libelleHeure(publication: PublicationPlacee, avecVille: boolean): string | null {
  const heure = heureLocaleDe(publication);
  if (!heure) return null;
  const horaire = heure.slice(11, 16);
  return avecVille && publication.fuseau !== FUSEAU_PAR_DEFAUT
    ? `${horaire} · ${villeDuFuseau(publication.fuseau)}`
    : horaire;
}

// ───────────────────────── Navigation ─────────────────────────

/** Jour de référence de la période précédente (-1) ou suivante (+1). */
export function jourDecale(vue: VueCalendrier, jour: string, sens: -1 | 1): string {
  if (vue === "semaine") return ajouterJours(jour, 7 * sens);
  const annee = Number(jour.slice(0, 4));
  const mois = Number(jour.slice(5, 7));
  const premier = new Date(Date.UTC(annee, mois - 1 + sens, 1));
  return `${String(premier.getUTCFullYear()).padStart(4, "0")}-${String(premier.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

/** Titre de la période : « Décembre 2026 », « Du 30 novembre au 6 décembre 2026 ». */
export function titrePeriode(vue: VueCalendrier, jour: string, fuseau: string = FUSEAU_PAR_DEFAUT): string {
  if (vue === "mois") return majuscule(formaterJour(jour, "MMMM yyyy"));
  const jours = joursVisibles("semaine", jour, fuseau);
  const debut = jours[0];
  const fin = jours[jours.length - 1];
  const motifDebut =
    debut.slice(0, 4) !== fin.slice(0, 4) ? "d MMMM yyyy" : memeMois(debut, fin) ? "d" : "d MMMM";
  return `Du ${formaterJour(debut, motifDebut)} au ${formaterJour(fin, "d MMMM yyyy")}`;
}

// ───────────────────────── Filtres et adresse ─────────────────────────

export interface ParametresCalendrier {
  vue: VueCalendrier;
  /** Jour de référence de la période affichée. */
  date: string;
  marque: string | null;
  reseau: Reseau | null;
  etat: EtatCombine | null;
}

type ParametresBruts = Record<string, string | string[] | undefined>;

function premier(valeur: string | string[] | undefined): string {
  return (Array.isArray(valeur) ? valeur[0] : valeur) ?? "";
}

/**
 * Lit l'état de l'écran dans l'adresse. Toute valeur inconnue est ignorée :
 * une adresse abîmée affiche le calendrier par défaut, jamais une erreur.
 */
export function lireParametres(
  bruts: ParametresBruts,
  aujourdhui: string,
  marquesAccessibles: readonly string[],
): ParametresCalendrier {
  const date = premier(bruts.date);
  const marque = premier(bruts.marque);
  const reseau = premier(bruts.reseau);
  const etat = premier(bruts.etat);
  return {
    vue: premier(bruts.vue) === "semaine" ? "semaine" : "mois",
    date: estJourValide(date) ? date : aujourdhui,
    marque: marquesAccessibles.includes(marque) ? marque : null,
    reseau: (LISTE_RESEAUX as readonly string[]).includes(reseau) ? (reseau as Reseau) : null,
    etat: (ETATS_COMBINES as readonly string[]).includes(etat) ? (etat as EtatCombine) : null,
  };
}

/** Adresse du calendrier pour ces paramètres (les valeurs par défaut sont omises). */
export function hrefCalendrier(parametres: ParametresCalendrier, aujourdhui: string): string {
  const requete = new URLSearchParams();
  if (parametres.vue !== "mois") requete.set("vue", parametres.vue);
  if (parametres.date !== aujourdhui) requete.set("date", parametres.date);
  if (parametres.marque) requete.set("marque", parametres.marque);
  if (parametres.reseau) requete.set("reseau", parametres.reseau);
  if (parametres.etat) requete.set("etat", parametres.etat);
  const suite = requete.toString();
  return suite ? `/planner/calendrier?${suite}` : "/planner/calendrier";
}

/** Nombre de filtres actifs (client, réseau, état). */
export function nombreDeFiltres(parametres: ParametresCalendrier): number {
  return [parametres.marque, parametres.reseau, parametres.etat].filter(Boolean).length;
}

/** Adresse de l'éditeur pour une nouvelle publication, préremplie. */
export function hrefNouvellePublication(options: { date?: string | null; marque?: string | null }): string {
  const requete = new URLSearchParams();
  if (options.marque) requete.set("marque", options.marque);
  if (options.date && estJourValide(options.date)) requete.set("date", options.date);
  const suite = requete.toString();
  return suite ? `/planner/publications/nouvelle?${suite}` : "/planner/publications/nouvelle";
}

/**
 * Jour proposé à « Nouvelle publication » : aujourd'hui s'il est affiché,
 * sinon le premier jour à venir de la période ; rien pour une période passée.
 */
export function jourPourNouvelle(jours: readonly string[], aujourdhui: string): string | null {
  if (jours.includes(aujourdhui)) return aujourdhui;
  return jours.find((jour) => jour > aujourdhui) ?? null;
}

const VALIDATIONS_A_OBTENIR: EtatValidation[] = ["A_ENVOYER", "EN_ATTENTE", "MODIFS_DEMANDEES"];

/**
 * Filtres de base correspondant à un état du badge. L'état dépend aussi de
 * l'heure (« validation en retard ») : le résultat se resserre ensuite avec
 * `publication.etat === etat`.
 */
export function filtresPourEtat(etat: EtatCombine): {
  statuts: StatutPublication[];
  validations?: EtatValidation[];
} {
  switch (etat) {
    case "brouillon":
      return { statuts: ["BROUILLON"] };
    case "annulee":
      return { statuts: ["ANNULE"] };
    case "deposee":
    case "en_cours":
      return { statuts: ["EN_COURS"] };
    case "publiee":
      return { statuts: ["PUBLIE"] };
    case "partielle":
      return { statuts: ["PARTIEL"] };
    case "echec":
      return { statuts: ["ERREUR"] };
    case "a_envoyer":
      return { statuts: ["PROGRAMME"], validations: ["A_ENVOYER"] };
    case "en_attente":
      return { statuts: ["PROGRAMME"], validations: ["EN_ATTENTE"] };
    case "modifs_demandees":
      return { statuts: ["PROGRAMME"], validations: ["MODIFS_DEMANDEES"] };
    case "approuvee":
      return { statuts: ["PROGRAMME"], validations: ["APPROUVEE"] };
    case "programmee":
      return { statuts: ["PROGRAMME"], validations: ["NON_REQUISE"] };
    case "validation_en_retard":
      return { statuts: ["PROGRAMME"], validations: VALIDATIONS_A_OBTENIR };
  }
}

// ───────────────────────── Déplacement au clavier ─────────────────────────

const PAS_CLAVIER: Record<string, number> = {
  ArrowRight: 1,
  ArrowLeft: -1,
  ArrowDown: 7,
  ArrowUp: -7,
};

/**
 * Jour visé par une touche fléchée pendant un déplacement au clavier : droite
 * et gauche changent de jour, bas et haut changent de semaine. `jours` est la
 * liste des jours qui acceptent un dépôt, dans l'ordre. Sans jour survolé, la
 * première flèche mène au premier jour possible. Renvoie null si la touche
 * n'est pas une flèche ou s'il n'y a nulle part où aller.
 */
export function jourCibleClavier(
  jours: readonly string[],
  survole: string | null,
  touche: string,
): string | null {
  const pas = PAS_CLAVIER[touche];
  if (pas === undefined || jours.length === 0) return null;
  const index = survole ? jours.indexOf(survole) : -1;
  if (index === -1) return jours[0];
  // Haut et bas sautent d'une semaine de calendrier, pas de sept cases de la liste.
  const vise = Math.abs(pas) === 7 ? ajouterJours(jours[index], pas) : jours[index + pas];
  return vise && jours.includes(vise) ? vise : null;
}
