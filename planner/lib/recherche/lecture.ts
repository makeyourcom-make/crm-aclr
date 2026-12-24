/**
 * Lecture des chiffres de recherche Google des sites, pour l'écran
 * « Statistiques » et pour le suivi des articles (contrat, section 23).
 *
 * Les chiffres sont lus chez Google au moment où l'écran s'ouvre, puis gardés
 * un quart d'heure en mémoire : Google ne les met à jour qu'une fois par jour,
 * avec deux à trois jours de retard. Rien n'est rangé dans la base du Planner ;
 * Google garde lui-même l'historique.
 *
 *   chargerRechercheSites     une ligne par site que l'acteur voit (résumé)
 *   chargerRechercheSite      le détail d'un site : totaux, courbes, requêtes, pages
 *   chargerRecherchePages     les chiffres de quelques pages précises (articles)
 *
 * Toutes les lectures passent par l'acteur : un collaborateur limité à certains
 * clients ne voit que ceux-là.
 */
import { prisma } from "@planner/lib/db";
import { ErreurAcces } from "@planner/lib/erreurs";
import type { Requeteur } from "@planner/lib/google/oauth";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import {
  chiffresParJour,
  classement,
  ErreurRecherche,
  type FiltrePage,
  inspecterPage,
  type InspectionPage,
  requetesParPage,
  type JourRecherche,
  type LigneClassement,
  type LigneRequetePage,
} from "@planner/lib/recherche/api";
import { seriesRecherche, totauxRecherche, type SeriesRecherche, type TotauxRecherche } from "@planner/lib/recherche/calcul";
import {
  ErreurAccesRecherche,
  etatRecherche,
  jetonAccesRecherche,
  marquerAccordPerdu,
  oublierJetonsRecherche,
  type EtatRecherche,
} from "@planner/lib/recherche/connexion";
import { cleDuJour, joursDeLaPeriode } from "@planner/lib/statistiques/calcul";
import {
  periodeChoisie,
  periodeComparee,
  type ChoixPeriodeStats,
  type CriteresStats,
  type Periode,
} from "@planner/lib/statistiques/criteres";

/** Les requêtes et les pages montrées dans le détail d'un site. */
export const LIGNES_CLASSEMENT = 25;

// ───────────────────────── Mémoire courte ─────────────────────────

const DUREE_MEMOIRE_MS = 15 * 60_000;
const MEMOIRE_MAX = 300;
const memoire = new Map<string, { expire: number; valeur: Promise<unknown> }>();

/** Oublie les lectures gardées en mémoire (tests, ou après une nouvelle liaison). */
export function oublierLecturesRecherche(): void {
  memoire.clear();
}

function enMemoire<T>(cle: string, lire: () => Promise<T>, maintenant: number = Date.now()): Promise<T> {
  const garde = memoire.get(cle);
  if (garde && garde.expire > maintenant) return garde.valeur as Promise<T>;
  if (memoire.size >= MEMOIRE_MAX) {
    for (const [autre, entree] of memoire) if (entree.expire <= maintenant) memoire.delete(autre);
    if (memoire.size >= MEMOIRE_MAX) memoire.clear();
  }
  const valeur = lire();
  memoire.set(cle, { expire: maintenant + DUREE_MEMOIRE_MS, valeur });
  // Un échec n'est jamais gardé : le prochain affichage réessaie.
  valeur.catch(() => {
    if (memoire.get(cle)?.valeur === valeur) memoire.delete(cle);
  });
  return valeur;
}

// ───────────────────────── Appels à Google ─────────────────────────

/**
 * Lit quelque chose chez Google pour un site relié. Un jeton d'accès refusé est
 * redemandé une fois. Lève `ErreurAccesRecherche` ou `ErreurRecherche`.
 */
async function lireChezGoogle<T>(
  canalId: string,
  cle: string,
  lire: (jeton: string, propriete: string) => Promise<T>,
  requeteur: Requeteur,
): Promise<T> {
  const { jeton, accord } = await jetonAccesRecherche(canalId, requeteur);
  return enMemoire(`${canalId}|${accord.connecteLe}|${cle}`, async () => {
    try {
      return await lire(jeton, accord.propriete);
    } catch (erreur) {
      if (!(erreur instanceof ErreurRecherche) || erreur.code !== "ACCES_REFUSE") throw erreur;
      oublierJetonsRecherche(canalId);
      const neuf = await jetonAccesRecherche(canalId, requeteur);
      try {
        return await lire(neuf.jeton, neuf.accord.propriete);
      } catch (seconde) {
        // Deux refus de suite avec un jeton neuf : l'accord ne vaut plus pour ce service.
        if (seconde instanceof ErreurRecherche && seconde.code === "ACCES_REFUSE") await marquerAccordPerdu(canalId);
        throw seconde;
      }
    }
  });
}

/** Ce qu'il faut dire quand la lecture chez Google a échoué, en clair. */
export function messageLectureRecherche(erreur: unknown): string {
  if (erreur instanceof ErreurAccesRecherche) return erreur.message;
  if (erreur instanceof ErreurRecherche) {
    if (erreur.code === "SANS_DROIT") {
      return "Le compte Google relié n'a plus le droit de lire ce site dans Search Console. Redonne-lui l'accès dans Search Console, ou relie le site avec un autre compte Google depuis la fiche du client.";
    }
    if (erreur.code === "QUOTA") return "Google a reçu trop de demandes d'un coup. Réessaie dans un quart d'heure.";
    if (erreur.code === "ACCES_REFUSE") {
      return "Google n'accepte plus l'accord de ce site. Ouvre la fiche du client et clique sur « Relier de nouveau ».";
    }
    if (erreur.code === "REFUS") {
      return erreur.motif === "accessNotConfigured" || erreur.motif === "SERVICE_DISABLED"
        ? "« Google Search Console API » n'est pas activée dans le projet Google du Planner (docs/CONNEXION-SEARCH-CONSOLE.md, étape 1)."
        : "Google a refusé la demande. Réessaie plus tard ; si cela dure, relie de nouveau le site depuis la fiche du client.";
    }
    return "Google ne répond pas pour l'instant. Réessaie dans quelques minutes.";
  }
  console.error("[recherche.lecture]", erreur);
  return "Les chiffres n'ont pas pu être lus chez Google. Réessaie dans quelques minutes.";
}

function lireJours(canalId: string, periode: Periode, requeteur: Requeteur, filtre?: FiltrePage): Promise<JourRecherche[]> {
  const cle = `jours|${periode.debut}|${periode.fin}|${filtre ? `${filtre.mode}:${filtre.page}` : ""}`;
  return lireChezGoogle(canalId, cle, (jeton, propriete) => chiffresParJour(jeton, propriete, periode.debut, periode.fin, requeteur, filtre), requeteur);
}

function lireClassement(
  canalId: string,
  dimension: "query" | "page",
  periode: Periode,
  limite: number,
  requeteur: Requeteur,
  filtre?: FiltrePage,
): Promise<LigneClassement[]> {
  const cle = `${dimension}|${periode.debut}|${periode.fin}|${limite}|${filtre ? `${filtre.mode}:${filtre.page}` : ""}`;
  return lireChezGoogle(
    canalId,
    cle,
    (jeton, propriete) => classement(jeton, propriete, dimension, periode.debut, periode.fin, limite, requeteur, filtre),
    requeteur,
  );
}

// ───────────────────────── Résumé : un site par ligne ─────────────────────────

export interface SiteRecherche {
  id: string;
  libelle: string;
  marque: { id: string; nom: string };
  etat: EtatRecherche;
  /** Propriété Search Console, en clair. */
  propriete: string | null;
  /** Pourquoi les chiffres manquent, en clair ; null s'ils sont là (ou si le site n'est pas relié). */
  erreur: string | null;
  totaux: TotauxRecherche | null;
  /** Les mêmes chiffres sur la période comparée. */
  avant: TotauxRecherche | null;
}

export interface RechercheSites {
  periode: Periode;
  comparee: Periode | null;
  sites: SiteRecherche[];
}

/**
 * Les sites que l'acteur voit, avec leurs chiffres de recherche sur la période.
 * Un site non relié est rendu sans chiffre ; un filtre sur un autre réseau que
 * le site web ne rend aucun site.
 */
export async function chargerRechercheSites(
  acteur: Acteur,
  criteres: CriteresStats,
  maintenant: Date = new Date(),
  requeteur: Requeteur = fetch,
): Promise<RechercheSites> {
  const periode = periodeChoisie(criteres, cleDuJour(maintenant));
  const comparee = periodeComparee(criteres, periode);
  if (criteres.reseau && criteres.reseau !== "SITE_WEB") return { periode, comparee, sites: [] };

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

  const sites = await Promise.all(
    canaux.map(async (canal): Promise<SiteRecherche> => {
      const { etat, propriete } = etatRecherche(canal.configChiffree);
      const base = { id: canal.id, libelle: canal.libelle, marque: canal.marque, etat, propriete };
      if (etat !== "RELIE") return { ...base, erreur: null, totaux: null, avant: null };
      try {
        const [jours, avant] = await Promise.all([
          lireJours(canal.id, periode, requeteur),
          comparee ? lireJours(canal.id, comparee, requeteur) : null,
        ]);
        return { ...base, erreur: null, totaux: totauxRecherche(jours), avant: avant ? totauxRecherche(avant) : null };
      } catch (erreur) {
        const perdu = erreur instanceof ErreurAccesRecherche && erreur.code === "ACCORD_PERDU";
        return { ...base, etat: perdu ? "A_REFAIRE" : etat, erreur: messageLectureRecherche(erreur), totaux: null, avant: null };
      }
    }),
  );
  return { periode, comparee, sites };
}

// ───────────────────────── Détail d'un site ─────────────────────────

export interface RechercheSite {
  etat: EtatRecherche;
  propriete: string | null;
  erreur: string | null;
  periode: Periode;
  jours: string[];
  totaux: TotauxRecherche | null;
  series: SeriesRecherche | null;
  comparaison: { periode: Periode; totaux: TotauxRecherche; series: SeriesRecherche } | null;
  /** Les requêtes (mots-clés) qui amènent le plus de clics sur la période. */
  requetes: LigneClassement[];
  /** Les pages du site qui reçoivent le plus de clics sur la période. */
  pages: LigneClassement[];
  /** Dernier jour pour lequel Google a rendu des chiffres, dans la période. */
  dernierJour: string | null;
}

/** Le détail d'un site. Un canal hors de portée de l'acteur, ou qui n'est pas un site, est « introuvable ». */
export async function chargerRechercheSite(
  acteur: Acteur,
  canalId: string,
  choix: ChoixPeriodeStats,
  maintenant: Date = new Date(),
  requeteur: Requeteur = fetch,
): Promise<RechercheSite> {
  const canal = await prisma.canal.findFirst({
    where: { id: canalId, reseau: "SITE_WEB", marque: { AND: [{ archive: false }, whereMarques(acteur, maintenant)] } },
    select: { id: true, configChiffree: true },
  });
  if (!canal) throw new ErreurAcces("introuvable", "Ce site est introuvable.");

  const periode = periodeChoisie(choix, cleDuJour(maintenant));
  const comparee = periodeComparee(choix, periode);
  const jours = joursDeLaPeriode(periode.fin, periode.nombre);
  const { etat, propriete } = etatRecherche(canal.configChiffree);
  const vide: RechercheSite = {
    etat,
    propriete,
    erreur: null,
    periode,
    jours,
    totaux: null,
    series: null,
    comparaison: null,
    requetes: [],
    pages: [],
    dernierJour: null,
  };
  if (etat !== "RELIE") return vide;

  try {
    const [lus, avant, requetes, pages] = await Promise.all([
      lireJours(canal.id, periode, requeteur),
      comparee ? lireJours(canal.id, comparee, requeteur) : null,
      lireClassement(canal.id, "query", periode, LIGNES_CLASSEMENT, requeteur),
      lireClassement(canal.id, "page", periode, LIGNES_CLASSEMENT, requeteur),
    ]);
    return {
      ...vide,
      totaux: totauxRecherche(lus),
      series: seriesRecherche(jours, lus),
      comparaison:
        comparee && avant
          ? {
              periode: comparee,
              totaux: totauxRecherche(avant),
              series: seriesRecherche(joursDeLaPeriode(comparee.fin, comparee.nombre), avant),
            }
          : null,
      requetes,
      pages,
      dernierJour: lus.length > 0 ? lus[lus.length - 1].jour : null,
    };
  } catch (erreur) {
    const perdu = erreur instanceof ErreurAccesRecherche && erreur.code === "ACCORD_PERDU";
    return { ...vide, etat: perdu ? "A_REFAIRE" : etat, erreur: messageLectureRecherche(erreur) };
  }
}

// ───────────────────────── Quelques pages précises (articles) ─────────────────────────

/** Une adresse sans sa barre finale ni son ancre : deux écritures de la même page se retrouvent. */
function sansBarre(adresse: string): string {
  return adresse.split("#")[0].replace(/\/+$/, "").toLowerCase();
}

/**
 * Les chiffres de recherche de pages précises d'un site (les articles d'un
 * blog), sur une période. `sous` est le début d'adresse commun à ces pages
 * (l'adresse de la rubrique) : une seule demande à Google suffit. Rend une
 * table « adresse de la page → chiffres » ; une page absente n'est pas encore
 * apparue dans Google. Lève les mêmes erreurs que les autres lectures.
 */
export async function chargerRecherchePages(
  canalId: string,
  sous: string,
  periode: Periode,
  requeteur: Requeteur = fetch,
): Promise<Map<string, TotauxRecherche>> {
  const lignes = await lireClassement(canalId, "page", periode, 1000, requeteur, { page: sous, mode: "contient" });
  const parPage = new Map<string, LigneClassement[]>();
  for (const ligne of lignes) {
    const cle = sansBarre(ligne.cle);
    parPage.set(cle, [...(parPage.get(cle) ?? []), ligne]);
  }
  return new Map([...parPage].map(([cle, liste]) => [cle, totauxRecherche(liste)]));
}

/** Le début d'adresse commun à plusieurs pages, coupé à la dernière barre : la rubrique qui les contient. */
export function debutCommun(adresses: readonly string[]): string {
  if (adresses.length === 0) return "";
  let commun = adresses[0];
  for (const adresse of adresses.slice(1)) {
    let i = 0;
    while (i < commun.length && i < adresse.length && commun[i] === adresse[i]) i++;
    commun = commun.slice(0, i);
  }
  if (adresses.length === 1) commun = commun.replace(/\/+$/, "");
  const coupe = commun.lastIndexOf("/");
  // Jamais plus court que « https://domaine » : on ne demande pas tout le web à Google.
  return coupe > "https://".length ? commun.slice(0, coupe + 1) : adresses[0];
}

/**
 * Les chiffres de recherche de quelques articles, par leur adresse en ligne. Un
 * échec de Google ne casse pas l'écran : la table est rendue vide.
 */
export async function chargerRechercheArticles(
  canalId: string,
  adresses: readonly string[],
  periode: Periode,
  requeteur: Requeteur = fetch,
): Promise<Map<string, TotauxRecherche>> {
  if (adresses.length === 0) return new Map();
  try {
    return await chargerRecherchePages(canalId, debutCommun(adresses), periode, requeteur);
  } catch {
    return new Map();
  }
}

/** Les chiffres d'une page dans la table rendue par `chargerRecherchePages`. */
export function chiffresDeLaPage(table: ReadonlyMap<string, TotauxRecherche>, adresse: string): TotauxRecherche | null {
  return table.get(sansBarre(adresse)) ?? null;
}

// ───────────────────────── Tout un site, pour le référencement ─────────────────────────

export interface RechercheDuSite {
  totaux: TotauxRecherche;
  pages: LigneClassement[];
  requetes: LigneRequetePage[];
}

/** L'état d'une page chez Google, pour un site relié (contrat, section 88). L'appelant a vérifié l'accès. */
export async function inspecterPageDuSite(canalId: string, adresse: string, requeteur: Requeteur = fetch): Promise<InspectionPage> {
  return lireChezGoogle(canalId, `inspection|${adresse}`, (jeton, propriete) => inspecterPage(jeton, propriete, adresse, requeteur), requeteur);
}

/**
 * Totaux, pages et recherches d'un site sur une période (contrat, section 82).
 * L'appelant a vérifié l'accès. Lève les mêmes erreurs que les autres lectures.
 */
export async function chargerRechercheDuSite(canalId: string, periode: Periode, requeteur: Requeteur = fetch): Promise<RechercheDuSite> {
  const [jours, pages, requetes] = await Promise.all([
    lireJours(canalId, periode, requeteur),
    lireClassement(canalId, "page", periode, 1000, requeteur),
    lireChezGoogle(canalId, `requetes-pages|${periode.debut}|${periode.fin}`, (jeton, propriete) => requetesParPage(jeton, propriete, periode.debut, periode.fin, requeteur), requeteur),
  ]);
  return { totaux: totauxRecherche(jours), pages, requetes };
}
