/**
 * Les sites web de l'écran « Statistiques », avec leur détail replié dans la
 * page (contrat, sections 29, 31 et 32) : chiffres Search Console, Bing,
 * mots-clés, pages et articles. Partagé par l'écran de l'équipe et l'onglet
 * « Statistiques » du client. Toutes les lectures passent par l'acteur.
 */
import { chargerBingSites, type BingSite } from "@planner/lib/bing/lecture";
import { prisma } from "@planner/lib/db";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import type { TotauxRecherche } from "@planner/lib/recherche/calcul";
import { etatRecherche, type EtatRecherche } from "@planner/lib/recherche/connexion";
import {
  chargerRechercheArticles,
  chargerRechercheSite,
  chiffresDeLaPage,
  type RechercheSite,
} from "@planner/lib/recherche/lecture";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { periodeChoisie, type CriteresStats } from "@planner/lib/statistiques/criteres";
import { chargerStatistiquesCompte, type StatistiquesCompte } from "@planner/lib/statistiques/lecture";

export interface ArticleSuivi {
  publicationId: string;
  apercu: string;
  publieLe: Date;
  urlPublique: string | null;
  /** Chiffres de recherche de la page sur la période ; null si Google ne l'a pas encore montrée. */
  chiffres: TotauxRecherche | null;
}

export interface DetailSite {
  compte: StatistiquesCompte["compte"];
  periode: StatistiquesCompte["periode"];
  recherche: RechercheSite;
  articles: ArticleSuivi[];
  /** Chiffres Bing du site ; null si le site n'est pas (encore) dans Bing. */
  bing: BingSite | null;
}

/** Le détail d'un site : interroge Google (3 ou 4 lectures), donc à attendre à part. */
export async function chargerDetailSite(
  acteur: Acteur,
  canalId: string,
  criteres: CriteresStats,
  maintenant: Date,
  bing: BingSite | null,
): Promise<DetailSite> {
  const criteresCompte = { ...criteres, marqueId: null, reseau: null };
  const [stats, recherche] = await Promise.all([
    chargerStatistiquesCompte(acteur, canalId, criteresCompte, maintenant),
    chargerRechercheSite(acteur, canalId, criteresCompte, maintenant),
  ]);
  const enLigne = stats.dernieresPublications.flatMap((p) => (p.urlPublique ? [p.urlPublique] : []));
  const chiffres =
    recherche.etat === "RELIE"
      ? await chargerRechercheArticles(canalId, enLigne, stats.periode)
      : new Map<string, TotauxRecherche>();
  const articles = stats.dernieresPublications.map((p) => ({
    publicationId: p.publicationId,
    apercu: p.apercu,
    publieLe: p.publieLe,
    urlPublique: p.urlPublique,
    chiffres: p.urlPublique ? chiffresDeLaPage(chiffres, p.urlPublique) : null,
  }));
  return { compte: stats.compte, periode: stats.periode, recherche, articles, bing };
}

export interface SiteListe {
  id: string;
  libelle: string;
  marque: { id: string; nom: string };
  etat: EtatRecherche;
  /** Chiffres Bing rangés par le relevé de nuit ; null si le site n'est pas dans Bing. */
  bing: BingSite | null;
  /** Vrai s'il y a un détail à montrer : relié à Google (même à refaire), ou présent sur Bing. */
  aDetailler: boolean;
}

/**
 * Les sites que l'acteur voit, sans interroger Google : la base seule, donc tout
 * de suite. Un filtre sur un autre réseau ne rend aucun site.
 */
export async function listerSites(acteur: Acteur, criteres: CriteresStats, maintenant: Date = new Date()): Promise<SiteListe[]> {
  if (criteres.reseau && criteres.reseau !== "SITE_WEB") return [];
  const canaux = await prisma.canal.findMany({
    where: {
      actif: true,
      reseau: "SITE_WEB",
      marque: { AND: [{ archive: false }, whereMarques(acteur, maintenant)] },
      ...(criteres.marqueId ? { marqueId: criteres.marqueId } : {}),
    },
    select: { id: true, libelle: true, configChiffree: true, marque: { select: { id: true, nom: true } } },
    orderBy: [{ marque: { nom: "asc" } }, { ordre: "asc" }],
  });
  const bingParSite = await chargerBingSites(
    canaux.map((c) => c.id),
    periodeChoisie(criteres, cleDuJour(maintenant)),
  );
  return canaux.map((canal) => {
    const { etat } = etatRecherche(canal.configChiffree);
    const bing = bingParSite.get(canal.id) ?? null;
    return { id: canal.id, libelle: canal.libelle, marque: canal.marque, etat, bing, aDetailler: etat !== "NON_RELIE" || bing !== null };
  });
}

/** Le détail de tous les sites à la fois (espace d'un client : un ou deux sites). */
export async function chargerSites(acteur: Acteur, criteres: CriteresStats, maintenant: Date = new Date()): Promise<DetailSite[]> {
  const sites = await listerSites(acteur, criteres, maintenant);
  return Promise.all(
    sites.filter((s) => s.aDetailler).map((s) => chargerDetailSite(acteur, s.id, criteres, maintenant, s.bing)),
  );
}
