/**
 * Chiffres de « Mes statistiques » (espace client), lus directement dans la base
 * du Planner avec les mêmes fonctions que l'écran « Statistiques » de l'équipe.
 *
 * Cloisonnement : les marques viennent TOUJOURS de `marquesDuClient(entreprises)`,
 * où les entreprises sont celles de la session du client. Toutes les lectures sont
 * ensuite filtrées sur une seule de ces marques.
 */
import "server-only";

import { chargerChatgpt, type ChatgptClient } from "@planner/lib/chatgpt";
import { localVersUtc } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { chargerFait, type LigneFait } from "@planner/lib/fait";
import { chargerFichesGoogle, type StatistiquesFiches } from "@planner/lib/fiches-google/lecture";
import { chargerAds, type StatistiquesAds } from "@planner/lib/google-ads/lecture";
import type { ActeurUtilisateur } from "@planner/lib/permissions";
import { additionner, couverturePartielle, enPoints, type Point } from "@planner/lib/statistiques/calcul";
import type { CriteresStats } from "@planner/lib/statistiques/criteres";
import {
  chargerStatistiques,
  chargerStatistiquesCompte,
  type SeriesCompte,
  type StatistiquesCompte,
} from "@planner/lib/statistiques/lecture";
import { chargerDetailSite, listerSites, type DetailSite, type SiteListe } from "@planner/lib/statistiques/sites";

import { filtreMarques, type PerimetreClient } from "@/lib/portal-groupe-regles";
import { periodeDuMois, sommeConnue, sommeParJour, totalCompare, type PeriodeDuMois } from "@/lib/portal-stats";

const FUSEAU = "Europe/Zurich";

export interface MarqueClient {
  id: string;
  nom: string;
}

/** Les marques du Planner reliées à ces entreprises du CRM, dans la limite de ce que la personne peut voir. */
export function marquesDuClient(entreprises: PerimetreClient[]): Promise<MarqueClient[]> {
  return prisma.marque.findMany({
    where: filtreMarques(entreprises),
    select: { id: true, nom: true },
    orderBy: { nom: "asc" },
  });
}

/** Lecture au nom de l'agence, une fois la marque du client vérifiée. */
export async function acteurSysteme(): Promise<ActeurUtilisateur> {
  const admin = await prisma.user.findFirstOrThrow({
    where: { role: "ADMIN", actif: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, nom: true, role: true },
  });
  return { type: "utilisateur", id: admin.id, nom: admin.nom, role: admin.role, toutesLesMarques: true };
}

function criteres(marqueId: string, p: PeriodeDuMois): CriteresStats {
  return {
    jours: 30,
    du: p.du,
    au: p.au,
    comparer: p.avant ? "choisie" : null,
    compareDu: p.avant?.du ?? null,
    compareAu: p.avant?.au ?? null,
    marqueId,
    reseau: null,
  };
}

export interface Mesure {
  actuel: number | null;
  /** Null quand la comparaison ne voudrait rien dire. */
  avant: number | null;
}

export interface CompteClient {
  detail: StatistiquesCompte;
  /** Nom de l'entité, dans le total du groupe seulement. */
  entite?: string;
  vues: Mesure;
  portee: Mesure;
  interactions: Mesure;
  publications: Mesure;
}

/** Une entité du client dans le total du groupe : ses propres totaux. */
export interface EntiteDuGroupe {
  marque: MarqueClient;
  totaux: StatsDuMois["totaux"];
}

export interface StatsDuMois {
  periode: PeriodeDuMois;
  comptes: CompteClient[];
  totaux: {
    abonnes: number | null;
    evolutionAbonnes: number | null;
    vues: Mesure;
    portee: Mesure;
    interactions: Mesure;
    publications: Mesure;
    clics: number | null;
  };
  series: Record<"abonnes" | "vues" | "portee" | "publications", Point[]>;
  seriesAvant: Record<"vues" | "portee" | "publications", Point[] | undefined>;
  fiches: StatistiquesFiches | null;
  /** Rapports de ChatGPT du mois, une entrée par fiche. */
  chatgpt: ChatgptClient[];
  fait: LigneFait[];
  sites: SiteListe[];
}

/** Toutes les entités d'un client réunies. Les fiches Google restent séparées, une par entité. */
export interface StatsDuGroupe extends StatsDuMois {
  entites: EntiteDuGroupe[];
  fichesParEntite: { marque: MarqueClient; fiches: StatistiquesFiches }[];
}

const mesurer = (valeur: number | null, avant: number | null | undefined, serie: readonly Point[] | undefined) =>
  totalCompare([
    { actuel: valeur, avant: avant ?? null, complet: serie !== undefined && couverturePartielle(serie) === null },
  ]);

function mesurerCompte(detail: StatistiquesCompte): CompteClient {
  const { compte, comparaison } = detail;
  const avant = comparaison?.compte;
  // Toutes les publications d'un compte ne sont connues qu'à partir d'un certain jour.
  const publicationsConnues =
    comparaison !== null && (compte.publicationsDepuis === null || compte.publicationsDepuis <= comparaison.periode.debut);
  return {
    detail,
    vues: mesurer(compte.vues, avant?.vues, comparaison?.series.vues),
    portee: mesurer(compte.portee, avant?.portee, comparaison?.series.portee),
    interactions: { actuel: compte.interactions, avant: avant?.interactions ?? null },
    publications: { actuel: compte.publications, avant: publicationsConnues ? (avant?.publications ?? null) : null },
  };
}

const total = (mesures: readonly Mesure[]) => totalCompare(mesures.map((m) => ({ ...m, complet: true })));

/** Somme jour par jour des comptes, sur la période regardée ou sur la période comparée. */
function serieTotale(comptes: readonly SeriesCompte[], mesure: "vues" | "portee" | "publications"): Point[] {
  const jours = comptes[0]?.[mesure].map((p) => p.jour) ?? [];
  return enPoints(jours, additionner(comptes.map((c) => c[mesure].map((p) => p.valeur)), jours.length));
}

/** Tout ce qui se lit en base, donc vite. Google (site, annonces) est lu à part. */
export async function chargerStatsDuMois(
  marqueId: string,
  mois: string,
  aujourdhui: string,
  maintenant: Date,
): Promise<StatsDuMois> {
  const acteur = await acteurSysteme();
  const periode = periodeDuMois(mois, aujourdhui);
  const choix = criteres(marqueId, periode);
  const [stats, fiches, sites, fait, chatgpt] = await Promise.all([
    chargerStatistiques(acteur, choix, maintenant),
    chargerFichesGoogle(acteur, choix, maintenant),
    listerSites(acteur, choix, maintenant),
    chargerFait(acteur, marqueId, localVersUtc(`${periode.du}T00:00`, FUSEAU), localVersUtc(`${periode.au}T23:59`, FUSEAU)),
    chargerChatgpt([marqueId], { debut: periode.du, fin: periode.au }),
  ]);

  const details = await Promise.all(
    stats.comptes
      // Les fiches Google et le site ont leur propre bloc ; un compte sans rien n'encombre pas la page.
      .filter((c) => c.reseau !== "GBP" && c.reseau !== "SITE_WEB")
      .filter((c) => !!c.abonnes || !!c.vues || !!c.interactions || c.publications > 0)
      .map((c) => chargerStatistiquesCompte(acteur, c.id, choix, maintenant)),
  );
  const comptes = details.map(mesurerCompte);
  const series = details.map((d) => d.series);
  const seriesComparees = details.flatMap((d) => (d.comparaison ? [d.comparaison.series] : []));
  const totaux = {
    abonnes: stats.totaux.abonnes,
    evolutionAbonnes: stats.totaux.evolutionAbonnes,
    vues: total(comptes.map((c) => c.vues)),
    portee: total(comptes.map((c) => c.portee)),
    interactions: total(comptes.map((c) => c.interactions)),
    publications: total(comptes.map((c) => c.publications)),
    clics: stats.totaux.clics,
  };
  /** La courbe grise n'est montrée que si le total est comparable. */
  const compareeSi = (mesure: "vues" | "portee" | "publications") =>
    totaux[mesure].avant === null ? undefined : serieTotale(seriesComparees, mesure);

  return {
    periode,
    comptes,
    totaux,
    series: {
      abonnes: stats.series.abonnes,
      vues: serieTotale(series, "vues"),
      portee: serieTotale(series, "portee"),
      publications: serieTotale(series, "publications"),
    },
    seriesAvant: {
      vues: compareeSi("vues"),
      portee: compareeSi("portee"),
      publications: compareeSi("publications"),
    },
    // Un mois sans rapport de Google n'a rien à montrer.
    fiches: fiches && fiches.fiches.length > 0 ? fiches : null,
    chatgpt,
    fait: fait.map((l) => ({ ...l, texte: l.texte.replace(/[\u2014\u2013]/g, "-").replace(/ : autre\.$/, ".").replace(/ : attributs\.$/, " : informations pratiques.") })),
    sites: sites.filter((s) => s.aDetailler),
  };
}

/**
 * Le total du groupe : chaque entité est lue comme sur sa propre page, puis
 * additionnée. Une évolution n'est gardée que si toutes les entités l'ont.
 */
export async function chargerStatsDuGroupe(
  marques: readonly MarqueClient[],
  mois: string,
  aujourdhui: string,
  maintenant: Date,
): Promise<StatsDuGroupe> {
  const lues = await Promise.all(
    marques.map(async (marque) => ({ marque, stats: await chargerStatsDuMois(marque.id, mois, aujourdhui, maintenant) })),
  );
  const toutes = lues.map((l) => l.stats);
  const comptes = lues.flatMap(({ marque, stats }) => stats.comptes.map((c) => ({ ...c, entite: marque.nom })));
  const avecAbonnes = toutes.filter((s) => s.totaux.abonnes !== null);
  const totaux: StatsDuMois["totaux"] = {
    abonnes: sommeConnue(toutes.map((s) => s.totaux.abonnes)),
    evolutionAbonnes: avecAbonnes.some((s) => s.totaux.evolutionAbonnes === null)
      ? null
      : sommeConnue(avecAbonnes.map((s) => s.totaux.evolutionAbonnes)),
    vues: total(comptes.map((c) => c.vues)),
    portee: total(comptes.map((c) => c.portee)),
    interactions: total(comptes.map((c) => c.interactions)),
    publications: total(comptes.map((c) => c.publications)),
    clics: sommeConnue(toutes.map((s) => s.totaux.clics)),
  };
  const compareeSi = (mesure: "vues" | "portee" | "publications") =>
    totaux[mesure].avant === null ? undefined : sommeParJour(toutes.map((s) => s.seriesAvant[mesure] ?? []));

  return {
    periode: periodeDuMois(mois, aujourdhui),
    comptes,
    totaux,
    series: {
      abonnes: sommeParJour(toutes.map((s) => s.series.abonnes), true),
      vues: sommeParJour(toutes.map((s) => s.series.vues)),
      portee: sommeParJour(toutes.map((s) => s.series.portee)),
      publications: sommeParJour(toutes.map((s) => s.series.publications)),
    },
    seriesAvant: {
      vues: compareeSi("vues"),
      portee: compareeSi("portee"),
      publications: compareeSi("publications"),
    },
    fiches: null,
    chatgpt: lues.flatMap(({ stats }) => stats.chatgpt),
    fichesParEntite: lues.flatMap(({ marque, stats }) => (stats.fiches ? [{ marque, fiches: stats.fiches }] : [])),
    fait: lues.flatMap(({ marque, stats }) => stats.fait.map((l) => ({ ...l, entite: marque.nom }))),
    sites: toutes.flatMap((s) => s.sites),
    entites: lues.map(({ marque, stats }) => ({ marque, totaux: stats.totaux })),
  };
}

/** Un site : interroge Google. `site` vient de `chargerStatsDuMois`, donc de la marque du client. */
export async function chargerSiteDuMois(
  marqueId: string,
  site: SiteListe,
  mois: string,
  aujourdhui: string,
  maintenant: Date,
): Promise<DetailSite | null> {
  if (site.marque.id !== marqueId) return null;
  const acteur = await acteurSysteme();
  const choix = criteres(marqueId, periodeDuMois(mois, aujourdhui, 2));
  // Pas de bloc Bing rempli de zéros.
  const bing = site.bing && site.bing.impressions > 0 ? site.bing : null;
  const detail = await chargerDetailSite(acteur, site.id, choix, maintenant, bing);
  const comparaison = detail.recherche.comparaison;
  // Site relié à Google en cours de route : un mois à moitié compté ferait une fausse hausse.
  if (comparaison && comparaison.totaux.jours < comparaison.periode.nombre * 0.9) {
    return { ...detail, recherche: { ...detail.recherche, comparaison: null } };
  }
  return detail;
}

export async function chargerAdsDuMois(
  marqueId: string,
  mois: string,
  aujourdhui: string,
  maintenant: Date,
): Promise<StatistiquesAds | null> {
  return chargerAds(await acteurSysteme(), criteres(marqueId, periodeDuMois(mois, aujourdhui)), maintenant);
}
