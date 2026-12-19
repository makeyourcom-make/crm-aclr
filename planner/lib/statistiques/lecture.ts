/**
 * Lecture des statistiques pour l'écran (contrat, section 19) : le résumé de
 * tous les comptes, filtré par client, réseau et période, et le détail d'un compte.
 *
 * Deux sortes de chiffres :
 *   - ceux des plateformes, rangés jour après jour par lib/statistiques/releve.ts
 *     (abonnés, interactions) : l'historique commence au premier relevé ; les vues et
 *     la portée, elles, sont données jour par jour, y compris pour les jours passés ;
 *   - les publications : toutes celles parues sur le compte quand la plateforme les
 *     donne (lib/statistiques/parutions.ts), sinon celles mises en ligne par le Planner.
 *
 * Toutes les lectures passent par l'acteur : un collaborateur limité à certains
 * clients ne voit que ceux-là.
 */
import type { FormatCible, Fournisseur, Reseau, StatutConnexion } from "@myc/planner-prisma";

import { lirePlusieursBing } from "@planner/lib/bing/stockage";
import { lirePlusieursFicheBing } from "@planner/lib/bing-places/stockage";
import { marquesAvecRapport } from "@planner/lib/fiches-google/stockage";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { localVersUtc } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { ErreurAcces } from "@planner/lib/erreurs";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";
import {
  additionner,
  cleDeDate,
  cleDuJour,
  dateDeCle,
  decalerJour,
  derniereValeur,
  enPoints,
  evolution,
  gainsParJour,
  joursDeLaPeriode,
  moyenne,
  serieDuJour,
  serieReportee,
  somme,
  type Point,
  type Releve,
} from "@planner/lib/statistiques/calcul";
import { periodeChoisie, periodeComparee, type ChoixPeriodeStats, type CriteresStats, type Periode } from "@planner/lib/statistiques/criteres";
import { derniereLecture, lectureParFenetre, type LectureFenetre } from "@planner/lib/statistiques/fenetres";
import { etatRecherche } from "@planner/lib/recherche/connexion";
import { lirePlusieursParutions, type Parutions } from "@planner/lib/statistiques/parutions";
import { RESEAUX_RELEVABLES, sourceAutomatique } from "@planner/lib/statistiques/releve";

/** D'où viennent les chiffres d'un compte. */
export type ModeCompte =
  /** Relevé tout seul, chaque jour, par la connexion officielle. */
  | "AUTOMATIQUE"
  /** Lu une fois par jour dans la fenêtre connectée du compte (LinkedIn, TikTok), quand le poste tourne. */
  | "FENETRE"
  /** Pourrait être relevé tout seul, mais le compte n'est pas relié par la connexion officielle. */
  | "A_RELIER"
  /** Fiche Google dont les chiffres viennent du rapport de Google : ils ont leur propre bloc (section 34). */
  | "RAPPORT"
  /** Pas de source officielle : chiffre saisi à la main. */
  | "MANUEL";

export interface LigneCompte {
  id: string;
  libelle: string;
  reseau: Reseau;
  marque: { id: string; nom: string };
  mode: ModeCompte;
  abonnes: number | null;
  /** Écart sur la période ; null tant qu'il n'y a pas deux jours de chiffres. */
  evolutionAbonnes: number | null;
  /** Vues sur la période (YouTube, Facebook, Instagram) ; pour un site web, les clics venus de la recherche. */
  vues: number | null;
  /** Comptes touchés par jour, en moyenne sur la période (Facebook, Instagram). */
  portee: number | null;
  interactions: number | null;
  /** Publications parues sur la période : toutes si `publicationsDepuis` est connu, sinon celles du Planner. */
  publications: number;
  /** Premier jour où toutes les publications du compte sont comptées ; null : seulement celles du Planner. */
  publicationsDepuis: string | null;
  /** Jour du dernier relevé. */
  dernierReleve: string | null;
}

export interface TotauxStats {
  abonnes: number | null;
  evolutionAbonnes: number | null;
  /** Vues des réseaux seulement : les clics du site ont leur propre total, jamais additionné ici. */
  vues: number | null;
  /** Somme des portées moyennes par jour des comptes. */
  portee: number | null;
  interactions: number | null;
  /** Clics venus de la recherche vers les sites web, sur la période (Search Console). */
  clics: number | null;
  publications: number;
  /** Comptes qui ont au moins un chiffre relevé. */
  comptesChiffres: number;
}

export interface LigneReseau {
  reseau: Reseau;
  comptes: number;
  abonnes: number | null;
  publications: number;
}

export interface SeriesResume {
  abonnes: Point[];
  vues: Point[];
  portee: Point[];
  publications: Point[];
}

export type MesureComparee = "abonnes" | "vues" | "portee" | "interactions";

/**
 * Un chiffre face au même sur la période comparée, sur les seuls comptes qui en
 * ont un aux deux périodes : un compte relié entre-temps ne fait pas une hausse.
 */
export interface ChiffreCompare {
  actuel: number;
  avant: number;
  /** Comptes qui ont le chiffre aux deux périodes. */
  comptes: number;
  /** Comptes qui l'ont sur la période regardée. */
  sur: number;
}

/** Les mêmes chiffres sur la période comparée. */
export interface ComparaisonResume {
  periode: Periode;
  totaux: TotauxStats;
  series: SeriesResume;
  /** null : aucun compte n'a ce chiffre aux deux périodes. */
  communs: Record<MesureComparee, ChiffreCompare | null>;
  /** Faux : les publications parues ne sont pas toutes connues sur la période comparée, l'écart ne voudrait rien dire. */
  publicationsComparables: boolean;
}

export interface Statistiques {
  criteres: CriteresStats;
  /** La période regardée, et celle à laquelle elle est comparée (null sans comparaison). */
  periode: Periode;
  comparaison: ComparaisonResume | null;
  jours: string[];
  /** Clients proposés dans le filtre. */
  marques: { id: string; nom: string }[];
  comptes: LigneCompte[];
  totaux: TotauxStats;
  parReseau: LigneReseau[];
  series: SeriesResume;
  /** Jours de la période pour lesquels au moins un compte a un nombre d'abonnés relevé. */
  joursReleves: number;
  /** Instant du relevé le plus récent. */
  dernierReleveLe: Date | null;
}

/** Les relevés sont lus un peu avant la période : la valeur de départ vient du dernier relevé connu. */
const AVANCE_JOURS = 45;

interface CanalLu {
  id: string;
  libelle: string;
  reseau: Reseau;
  fournisseur: Fournisseur;
  statutConnexion: StatutConnexion;
  actif: boolean;
  sessionId: string | null;
  configChiffree: string | null;
  marque: { id: string; nom: string };
}

/** Un site relié à Search Console est relevé chaque jour, comme une source officielle (section 27). */
function siteRelie(canal: CanalLu): boolean {
  return canal.reseau === "SITE_WEB" && etatRecherche(canal.configChiffree).etat === "RELIE";
}

function modeDuCompte(canal: CanalLu, donnees: Donnees): ModeCompte {
  const { sitesBing, marquesAvecRapport: rapports } = donnees;
  // Un site présent sur Bing est relevé chaque jour, comme un site relié à Search Console (section 31).
  if (sourceAutomatique(canal) || siteRelie(canal) || sitesBing.has(canal.id)) return "AUTOMATIQUE";
  if (canal.reseau === "GBP" && rapports.has(canal.marque.id)) return "RAPPORT";
  if (lectureParFenetre(canal)) return "FENETRE";
  return RESEAUX_RELEVABLES.includes(canal.reseau) ? "A_RELIER" : "MANUEL";
}

interface Donnees {
  jours: string[];
  parCanal: Map<string, Releve[]>;
  publicationsParCanal: Map<string, Map<string, number>>;
  dernierReleveLe: Date | null;
  /** Sites dont des chiffres Bing ont été additionnés sur la période (contrat section 31). */
  sitesBing: Set<string>;
  /** Clients dont une fiche Google est dans les rapports importés. */
  marquesAvecRapport: Set<string>;
  /** Publications parues, quand la plateforme les donne (contrat, section 39). */
  parutions: Map<string, Parutions>;
}

async function lireDonnees(canalIds: string[], periode: Periode): Promise<Donnees> {
  const jours = joursDeLaPeriode(periode.fin, periode.nombre);
  const debut = jours[0];
  const fin = jours[jours.length - 1];

  const [releves, cibles, parutions, avecRapport] = await Promise.all([
    prisma.releveCanal.findMany({
      where: { canalId: { in: canalIds }, jour: { gte: dateDeCle(decalerJour(debut, -AVANCE_JOURS)), lte: dateDeCle(fin) } },
      orderBy: { jour: "asc" },
    }),
    prisma.cible.findMany({
      where: {
        canalId: { in: canalIds },
        statut: "PUBLIE",
        publieLe: {
          gte: localVersUtc(`${debut}T00:00`, FUSEAU_PAR_DEFAUT),
          lt: localVersUtc(`${decalerJour(fin, 1)}T00:00`, FUSEAU_PAR_DEFAUT),
        },
      },
      select: { canalId: true, publieLe: true },
    }),
    lirePlusieursParutions(canalIds),
    // Sert seulement à l'étiquette de la fiche Google : illisible, elle ne doit pas bloquer les statistiques.
    marquesAvecRapport().catch(() => new Set<string>()),
  ]);

  const parCanal = new Map<string, Releve[]>();
  let dernierReleveLe: Date | null = null;
  for (const r of releves) {
    const liste = parCanal.get(r.canalId) ?? [];
    liste.push({
      jour: cleDeDate(r.jour),
      abonnes: r.abonnes,
      vuesTotales: r.vuesTotales === null ? null : Number(r.vuesTotales),
      interactions: r.interactions,
      contenus: r.contenus,
      vuesJour: r.vuesJour,
      portee: r.portee,
    });
    parCanal.set(r.canalId, liste);
    if (!dernierReleveLe || r.releveLe > dernierReleveLe) dernierReleveLe = r.releveLe;
  }

  const publicationsParCanal = new Map<string, Map<string, number>>();
  for (const c of cibles) {
    if (!c.publieLe) continue;
    const jour = cleDuJour(c.publieLe);
    const duCanal = publicationsParCanal.get(c.canalId) ?? new Map<string, number>();
    duCanal.set(jour, (duCanal.get(jour) ?? 0) + 1);
    publicationsParCanal.set(c.canalId, duCanal);
  }

  // Bing s'additionne à Google (contrat section 31). On ne peut pas ranger Bing dans `ReleveCanal`
  // (une seule ligne par canal et par jour, déjà prise par Search Console) : on ajoute donc ses clics
  // aux vues du jour et ses impressions à la portée du jour, au moment du calcul, pour les sites du
  // compte Bing. Aucune donnée n'est inventée : seuls les jours rendus par Bing sont ajoutés.
  const sitesBing = new Set<string>();
  const bing = await lirePlusieursBing(canalIds);
  for (const [canalId, chiffres] of bing) {
    const liste = parCanal.get(canalId) ?? [];
    const parJour = new Map(liste.map((r) => [r.jour, r] as const));
    let touche = false;
    for (const [jour, v] of Object.entries(chiffres.jours)) {
      if (jour < debut || jour > fin) continue;
      const existant = parJour.get(jour);
      if (existant) {
        existant.vuesJour = (existant.vuesJour ?? 0) + v.clics;
        existant.portee = (existant.portee ?? 0) + v.impressions;
      } else {
        const neuf: Releve = { jour, abonnes: null, vuesTotales: null, interactions: null, contenus: null, vuesJour: v.clics, portee: v.impressions };
        liste.push(neuf);
        parJour.set(jour, neuf);
      }
      touche = true;
    }
    if (touche) {
      liste.sort((a, b) => a.jour.localeCompare(b.jour));
      parCanal.set(canalId, liste);
      sitesBing.add(canalId);
    }
  }

  // Fiche Bing Places repliée sous la fiche Google (contrat section 31), de la même façon : ses vues
  // s'ajoutent aux vues du jour, et le total de ses interactions aux interactions, pour les canaux GBP
  // dont une fiche Bing a été relevée. Lue par la fenêtre connectée, jamais inventée.
  const fichesBing = await lirePlusieursFicheBing(canalIds);
  for (const [canalId, fiche] of fichesBing) {
    const liste = parCanal.get(canalId) ?? [];
    const parJour = new Map(liste.map((r) => [r.jour, r] as const));
    let touche = false;
    let dernierJour: string | null = null;
    for (const [jour, vues] of Object.entries(fiche.vuesParJour)) {
      if (jour < debut || jour > fin) continue;
      const existant = parJour.get(jour);
      if (existant) {
        existant.vuesJour = (existant.vuesJour ?? 0) + vues;
      } else {
        const neuf: Releve = { jour, abonnes: null, vuesTotales: null, interactions: null, contenus: null, vuesJour: vues, portee: null };
        liste.push(neuf);
        parJour.set(jour, neuf);
      }
      touche = true;
      if (!dernierJour || jour > dernierJour) dernierJour = jour;
    }
    // Interactions : un état du jour (pas une série). On pose le total sur le dernier jour relevé de la période.
    const totalInteractions = fiche.interactions.reduce((s, i) => s + i.nombre, 0);
    if (totalInteractions > 0) {
      const jour = dernierJour ?? fin;
      const existant = parJour.get(jour);
      if (existant) {
        existant.interactions = (existant.interactions ?? 0) + totalInteractions;
      } else {
        liste.push({ jour, abonnes: null, vuesTotales: null, interactions: totalInteractions, contenus: null, vuesJour: null, portee: null });
      }
      touche = true;
    }
    if (touche) {
      liste.sort((a, b) => a.jour.localeCompare(b.jour));
      parCanal.set(canalId, liste);
    }
  }

  return { jours, parCanal, publicationsParCanal, dernierReleveLe, sitesBing, marquesAvecRapport: avecRapport, parutions };
}

interface CalculCompte {
  ligne: LigneCompte;
  abonnesRembourres: (number | null)[];
  /** Vues de chaque jour : celles que la plateforme donne par jour, sinon l'écart des vues totales avec la veille. */
  vuesParJour: (number | null)[];
  porteeParJour: (number | null)[];
  publications: number[];
}

function calculerCompte(canal: CanalLu, donnees: Donnees): CalculCompte {
  const { jours } = donnees;
  const releves = donnees.parCanal.get(canal.id) ?? [];
  const abonnes = serieReportee(jours, releves, "abonnes");
  const vuesTotales = serieReportee(jours, releves, "vuesTotales");
  const interactions = serieReportee(jours, releves, "interactions");
  const vuesDuJour = serieDuJour(jours, releves, "vuesJour");
  const donneParJour = vuesDuJour.some((v) => v !== null);
  const porteeParJour = serieDuJour(jours, releves, "portee");
  const duCanal = donnees.publicationsParCanal.get(canal.id);
  const parues = donnees.parutions.get(canal.id);
  const publications = jours.map((jour) => {
    const duPlanner = duCanal?.get(jour) ?? 0;
    if (!parues || jour < parues.depuis || jour > parues.jusqua) return duPlanner;
    // Celles du Planner sont déjà dans les parues, sauf une story ou un post sorti depuis le relevé : le plus grand des deux.
    return Math.max(duPlanner, parues.jours[jour] ?? 0);
  });

  return {
    ligne: {
      id: canal.id,
      libelle: canal.libelle,
      reseau: canal.reseau,
      marque: canal.marque,
      mode: modeDuCompte(canal, donnees),
      abonnes: derniereValeur(abonnes),
      evolutionAbonnes: evolution(abonnes),
      vues: donneParJour ? somme(vuesDuJour) : evolution(vuesTotales),
      portee: moyenne(porteeParJour),
      interactions: derniereValeur(interactions),
      publications: publications.reduce((a, b) => a + b, 0),
      publicationsDepuis: parues?.depuis ?? null,
      dernierReleve: releves.length > 0 ? releves[releves.length - 1].jour : null,
    },
    abonnesRembourres: serieReportee(jours, releves, "abonnes", true),
    vuesParJour: donneParJour ? vuesDuJour : gainsParJour(vuesTotales),
    porteeParJour,
    publications,
  };
}

const SELECTION_CANAL = {
  id: true,
  libelle: true,
  reseau: true,
  fournisseur: true,
  statutConnexion: true,
  actif: true,
  sessionId: true,
  configChiffree: true,
  marque: { select: { id: true, nom: true } },
} as const;

/** Le résumé de tous les comptes que l'acteur peut voir, pour ces critères. */
export async function chargerStatistiques(
  acteur: Acteur,
  criteres: CriteresStats,
  maintenant: Date = new Date(),
): Promise<Statistiques> {
  const visibles = { AND: [{ archive: false }, whereMarques(acteur, maintenant)] };
  const [marques, canaux] = await Promise.all([
    prisma.marque.findMany({ where: visibles, select: { id: true, nom: true }, orderBy: { nom: "asc" } }),
    prisma.canal.findMany({
      where: {
        actif: true,
        marque: visibles,
        ...(criteres.marqueId ? { marqueId: criteres.marqueId } : {}),
        ...(criteres.reseau ? { reseau: criteres.reseau } : {}),
      },
      select: SELECTION_CANAL,
      orderBy: [{ marque: { nom: "asc" } }, { ordre: "asc" }],
    }),
  ]);

  const periode = periodeChoisie(criteres, cleDuJour(maintenant));
  const comparee = periodeComparee(criteres, periode);
  const canalIds = canaux.map((c) => c.id);
  const [donnees, donneesComparees] = await Promise.all([
    lireDonnees(canalIds, periode),
    comparee ? lireDonnees(canalIds, comparee) : null,
  ]);
  const { jours } = donnees;
  const { comptes, totaux, series } = resumer(canaux, donnees);
  let comparaison: ComparaisonResume | null = null;
  if (comparee && donneesComparees) {
    const avant = resumer(canaux, donneesComparees);
    comparaison = {
      periode: comparee,
      totaux: avant.totaux,
      series: avant.series,
      communs: chiffresCommuns(comptes, avant.comptes),
      publicationsComparables: comptes.every((c) => c.publicationsDepuis === null || c.publicationsDepuis <= comparee.debut),
    };
  }

  const parReseau: LigneReseau[] = LISTE_RESEAUX.map((reseau) => {
    const duReseau = comptes.filter((c) => c.reseau === reseau);
    return {
      reseau,
      comptes: duReseau.length,
      abonnes: somme(duReseau.map((c) => c.abonnes)),
      publications: duReseau.reduce((a, c) => a + c.publications, 0),
    };
  }).filter((l) => l.comptes > 0);

  const joursAvecReleve = new Set<string>();
  // Un jour compte s'il porte un nombre d'abonnés : les vues reprises en arrière ne font pas un « relevé ».
  for (const releves of donnees.parCanal.values()) {
    for (const r of releves) if (r.jour >= jours[0] && r.abonnes !== null) joursAvecReleve.add(r.jour);
  }

  return {
    criteres,
    periode,
    comparaison,
    jours,
    marques,
    comptes,
    totaux,
    parReseau,
    series,
    joursReleves: joursAvecReleve.size,
    dernierReleveLe: donnees.dernierReleveLe,
  };
}

function chiffresCommuns(comptes: readonly LigneCompte[], avant: readonly LigneCompte[]): ComparaisonResume["communs"] {
  const parId = new Map(avant.map((c) => [c.id, c]));
  const pour = (mesure: MesureComparee): ChiffreCompare | null => {
    const chiffre: ChiffreCompare = { actuel: 0, avant: 0, comptes: 0, sur: 0 };
    for (const compte of comptes) {
      if (mesure === "vues" && compte.reseau === "SITE_WEB") continue;
      const actuel = compte[mesure];
      if (actuel === null) continue;
      chiffre.sur++;
      const passe = parId.get(compte.id)?.[mesure] ?? null;
      if (passe === null) continue;
      chiffre.actuel += actuel;
      chiffre.avant += passe;
      chiffre.comptes++;
    }
    return chiffre.comptes === 0 ? null : chiffre;
  };
  return { abonnes: pour("abonnes"), vues: pour("vues"), portee: pour("portee"), interactions: pour("interactions") };
}

/** Les comptes, leurs totaux et les courbes du total, pour une période déjà lue. */
function resumer(canaux: CanalLu[], donnees: Donnees): { comptes: LigneCompte[]; totaux: TotauxStats; series: SeriesResume } {
  const { jours } = donnees;
  const calculs = canaux.map((canal) => calculerCompte(canal, donnees));
  const comptes = calculs.map((c) => c.ligne);

  const totalAbonnes = additionner(calculs.map((c) => c.abonnesRembourres), jours.length);
  const totalVues = additionner(calculs.filter((c) => c.ligne.reseau !== "SITE_WEB").map((c) => c.vuesParJour), jours.length);
  const totalPortee = additionner(calculs.map((c) => c.porteeParJour), jours.length);
  const totalPublications = additionner(calculs.map((c) => c.publications), jours.length).map((v) => v ?? 0);

  const sommeDe = (valeurs: (number | null)[]) => somme(valeurs);
  const totaux: TotauxStats = {
    abonnes: sommeDe(comptes.map((c) => c.abonnes)),
    evolutionAbonnes: sommeDe(comptes.map((c) => c.evolutionAbonnes)),
    vues: sommeDe(comptes.filter((c) => c.reseau !== "SITE_WEB").map((c) => c.vues)),
    portee: sommeDe(comptes.map((c) => c.portee)),
    interactions: sommeDe(comptes.map((c) => c.interactions)),
    // Un clic de recherche est rangé comme une vue du site, mais ce n'est pas une vue : il n'est compté qu'ici.
    clics: sommeDe(comptes.filter((c) => c.reseau === "SITE_WEB").map((c) => c.vues)),
    publications: comptes.reduce((a, c) => a + c.publications, 0),
    comptesChiffres: comptes.filter((c) => c.dernierReleve !== null).length,
  };

  return {
    comptes,
    totaux,
    series: {
      abonnes: enPoints(jours, totalAbonnes),
      vues: enPoints(jours, totalVues),
      portee: enPoints(jours, totalPortee),
      publications: enPoints(jours, totalPublications),
    },
  };
}

export interface PublicationDuCompte {
  publicationId: string;
  /** Titre interne, ou début du texte. */
  apercu: string;
  format: FormatCible;
  publieLe: Date;
  urlPublique: string | null;
}

export interface SeriesCompte {
  abonnes: Point[];
  vues: Point[];
  portee: Point[];
  interactions: Point[];
  publications: Point[];
}

export interface StatistiquesCompte {
  periode: Periode;
  /** Le même compte sur la période comparée (null sans comparaison). */
  comparaison: { periode: Periode; compte: LigneCompte; series: SeriesCompte } | null;
  jours: string[];
  compte: LigneCompte;
  /** Nombre de contenus en ligne sur le compte, si la plateforme le donne. */
  contenus: number | null;
  series: SeriesCompte;
  joursReleves: number;
  /** Dernier essai de lecture dans la fenêtre connectée (comptes LinkedIn et TikTok reliés par une fenêtre). */
  lecture: LectureFenetre | null;
  dernieresPublications: PublicationDuCompte[];
}

/** Le détail d'un compte. Un compte hors de portée de l'acteur est « introuvable ». */
export async function chargerStatistiquesCompte(
  acteur: Acteur,
  canalId: string,
  /** Un nombre de jours qui finit aujourd'hui, ou le choix complet de l'écran (dates, comparaison). */
  choix: number | ChoixPeriodeStats,
  maintenant: Date = new Date(),
): Promise<StatistiquesCompte> {
  const canal = await prisma.canal.findFirst({
    where: { id: canalId, marque: { AND: [{ archive: false }, whereMarques(acteur, maintenant)] } },
    select: SELECTION_CANAL,
  });
  if (!canal) throw new ErreurAcces("introuvable", "Ce compte est introuvable.");

  const aujourdhui = cleDuJour(maintenant);
  const periode: Periode =
    typeof choix === "number"
      ? { debut: decalerJour(aujourdhui, -(choix - 1)), fin: aujourdhui, nombre: choix }
      : periodeChoisie(choix, aujourdhui);
  const comparee = typeof choix === "number" ? null : periodeComparee(choix, periode);
  const [donnees, donneesComparees] = await Promise.all([
    lireDonnees([canal.id], periode),
    comparee ? lireDonnees([canal.id], comparee) : null,
  ]);
  const { jours } = donnees;
  const releves = donnees.parCanal.get(canal.id) ?? [];
  const calcul = calculerCompte(canal, donnees);
  const seriesDe = (d: Donnees, c: CalculCompte): SeriesCompte => {
    const lus = d.parCanal.get(canal.id) ?? [];
    return {
      abonnes: enPoints(d.jours, serieReportee(d.jours, lus, "abonnes")),
      vues: enPoints(d.jours, c.vuesParJour),
      portee: enPoints(d.jours, c.porteeParJour),
      interactions: enPoints(d.jours, serieReportee(d.jours, lus, "interactions")),
      publications: enPoints(d.jours, c.publications),
    };
  };
  let comparaison: StatistiquesCompte["comparaison"] = null;
  if (comparee && donneesComparees) {
    const calculCompare = calculerCompte(canal, donneesComparees);
    comparaison = { periode: comparee, compte: calculCompare.ligne, series: seriesDe(donneesComparees, calculCompare) };
  }

  const cibles = await prisma.cible.findMany({
    where: { canalId: canal.id, statut: "PUBLIE", publieLe: { not: null } },
    select: {
      format: true,
      publieLe: true,
      urlPublique: true,
      titre: true,
      texte: true,
      publication: { select: { id: true, titre: true, texte: true } },
    },
    orderBy: { publieLe: "desc" },
    take: 8,
  });

  return {
    periode,
    comparaison,
    jours,
    compte: calcul.ligne,
    contenus: derniereValeur(serieReportee(jours, releves, "contenus")),
    series: seriesDe(donnees, calcul),
    joursReleves: releves.filter((r) => r.jour >= jours[0] && r.abonnes !== null).length,
    lecture: calcul.ligne.mode === "FENETRE" ? await derniereLecture(canal.id) : null,
    dernieresPublications: cibles.map((c) => ({
      publicationId: c.publication.id,
      apercu: (c.titre ?? c.publication.titre ?? c.texte ?? c.publication.texte ?? "").trim(),
      format: c.format,
      publieLe: c.publieLe as Date,
      urlPublique: c.urlPublique,
    })),
  };
}
