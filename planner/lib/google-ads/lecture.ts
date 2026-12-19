/**
 * Chiffres Google Ads des clients pour « Statistiques » (contrat, section 32).
 *
 * Lus chez Google à l'ouverture de l'écran, puis gardés un quart d'heure en
 * mémoire. Ces clics sont payants : ils se montrent à côté des clics du site
 * (Search Console et Bing, qui ne comptent que les résultats gratuits) et ne
 * s'y ajoutent jamais, ni aux Vues, ni à la Portée.
 *
 * Toutes les lectures passent par l'acteur : un client ne voit que ses marques.
 */
import { prisma } from "@planner/lib/db";
import {
  joursAds,
  meilleureAnnonce,
  recherchesAds,
  type AnnonceAds,
  type ChiffresAds,
  type JourAds,
  type RechercheAds,
} from "@planner/lib/google-ads/api";
import { avecJetonAds, comptesRelies, messageAds, type CompteRelie } from "@planner/lib/google-ads/connexion";
import type { Requeteur } from "@planner/lib/google/oauth";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import { tauxDeClic } from "@planner/lib/recherche/calcul";
import { cleDuJour, enPoints, joursDeLaPeriode, type Point } from "@planner/lib/statistiques/calcul";
import { periodeChoisie, periodeComparee, type CriteresStats, type Periode } from "@planner/lib/statistiques/criteres";

/** Les recherches montrées : le « top 5 » demandé. */
export const RECHERCHES_MONTREES = 5;

const DUREE_MEMOIRE_MS = 15 * 60_000;
const MEMOIRE_MAX = 300;
const memoire = new Map<string, { expire: number; valeur: Promise<unknown> }>();

/** Oublie les lectures gardées en mémoire (tests, ou après une nouvelle liaison). */
export function oublierLecturesAds(): void {
  memoire.clear();
}

function enMemoire<T>(cle: string, lire: () => Promise<T>): Promise<T> {
  const garde = memoire.get(cle);
  if (garde && garde.expire > Date.now()) return garde.valeur as Promise<T>;
  if (memoire.size >= MEMOIRE_MAX) memoire.clear();
  const valeur = lire();
  memoire.set(cle, { expire: Date.now() + DUREE_MEMOIRE_MS, valeur });
  // Un échec n'est jamais gardé : le prochain affichage réessaie.
  valeur.catch(() => {
    if (memoire.get(cle)?.valeur === valeur) memoire.delete(cle);
  });
  return valeur;
}

export interface TotauxAds extends ChiffresAds {
  /** Clics pour 100 impressions (CTR), à une décimale ; null sans impression. */
  tauxDeClic: number | null;
}

export function totauxAds(lignes: readonly ChiffresAds[]): TotauxAds {
  const clics = lignes.reduce((s, l) => s + l.clics, 0);
  const impressions = lignes.reduce((s, l) => s + l.impressions, 0);
  const conversions = Math.round(lignes.reduce((s, l) => s + l.conversions, 0) * 10) / 10;
  return { clics, impressions, conversions, tauxDeClic: tauxDeClic(clics, impressions) };
}

export interface DetailAds {
  /** Clics de chaque jour de la période. */
  clics: Point[];
  clicsAvant: Point[] | null;
  /** Null : aucune annonce cliquée. */
  annonce: AnnonceAds | null;
  recherches: RechercheAds[];
  /** Ce que Google n'a pas rendu (les totaux, eux, sont là). */
  annonceIllisible: boolean;
  recherchesIllisibles: boolean;
}

export interface ClientAds {
  marque: { id: string; nom: string };
  compte: CompteRelie;
  totaux: TotauxAds | null;
  avant: TotauxAds | null;
  /** Pourquoi les chiffres manquent, pour l'équipe. Un client ne voit jamais ce texte. */
  erreur: string | null;
  /** Courbe, annonce et recherches : seulement quand un seul client est regardé. */
  detail: DetailAds | null;
}

export interface StatistiquesAds {
  periode: Periode;
  clients: ClientAds[];
  /** Clics de tous les clients reliés ; null si aucun chiffre n'a pu être lu. */
  clics: number | null;
  clicsAvant: number | null;
}

function lireJours(compte: CompteRelie, periode: Periode, requeteur: Requeteur): Promise<JourAds[]> {
  return enMemoire(`jours|${compte.compteId}|${periode.debut}|${periode.fin}`, () =>
    avecJetonAds((jeton) => joursAds(jeton, compte, periode, requeteur), requeteur),
  );
}

function pointsDesClics(periode: Periode, lus: readonly JourAds[]): Point[] {
  const parJour = new Map(lus.map((j) => [j.jour, j.clics]));
  const jours = joursDeLaPeriode(periode.fin, periode.nombre);
  return enPoints(
    jours,
    jours.map((jour) => parJour.get(jour) ?? 0),
  );
}

/** L'annonce et les recherches : leur échec n'enlève pas les totaux. */
async function lireAnnexes(compte: CompteRelie, periode: Periode, requeteur: Requeteur) {
  const cle = `${compte.compteId}|${periode.debut}|${periode.fin}`;
  const [annonce, recherches] = await Promise.allSettled([
    enMemoire(`annonce|${cle}`, () => avecJetonAds((jeton) => meilleureAnnonce(jeton, compte, periode, requeteur), requeteur)),
    enMemoire(`recherches|${cle}`, () =>
      avecJetonAds((jeton) => recherchesAds(jeton, compte, periode, RECHERCHES_MONTREES, requeteur), requeteur),
    ),
  ]);
  for (const a of [annonce, recherches]) if (a.status === "rejected") console.error("[google-ads] détail non lu :", messageAds(a.reason));
  return {
    annonce: annonce.status === "fulfilled" ? annonce.value : null,
    recherches: recherches.status === "fulfilled" ? recherches.value : [],
    annonceIllisible: annonce.status === "rejected",
    recherchesIllisibles: recherches.status === "rejected",
  };
}

async function lireClient(
  marque: { id: string; nom: string },
  compte: CompteRelie,
  periode: Periode,
  comparee: Periode | null,
  avecDetail: boolean,
  requeteur: Requeteur,
): Promise<ClientAds> {
  try {
    const [jours, joursAvant, annexes] = await Promise.all([
      lireJours(compte, periode, requeteur),
      comparee ? lireJours(compte, comparee, requeteur) : null,
      avecDetail ? lireAnnexes(compte, periode, requeteur) : null,
    ]);
    return {
      marque,
      compte,
      totaux: totauxAds(jours),
      avant: joursAvant ? totauxAds(joursAvant) : null,
      erreur: null,
      detail: annexes && {
        ...annexes,
        clics: pointsDesClics(periode, jours),
        clicsAvant: comparee && joursAvant ? pointsDesClics(comparee, joursAvant) : null,
      },
    };
  } catch (erreur) {
    return { marque, compte, totaux: null, avant: null, erreur: messageAds(erreur), detail: null };
  }
}

function somme(valeurs: (number | undefined)[]): number | null {
  const lues = valeurs.filter((v): v is number => v !== undefined);
  return lues.length > 0 ? lues.reduce((a, b) => a + b, 0) : null;
}

/**
 * Les clients reliés à Google Ads que l'acteur voit, avec leurs chiffres. Ne lève
 * pas si Google échoue : la ligne du client le dit. Null : aucun client relié ici,
 * ou un filtre sur un réseau (Google Ads n'est pas un réseau). `detail: false`
 * épargne les lectures de l'annonce et des recherches.
 */
export async function chargerAds(
  acteur: Acteur,
  criteres: CriteresStats,
  maintenant: Date = new Date(),
  options: { detail?: boolean } = {},
  requeteur: Requeteur = fetch,
): Promise<StatistiquesAds | null> {
  if (criteres.reseau) return null;
  const marques = await prisma.marque.findMany({
    where: { AND: [{ archive: false }, whereMarques(acteur, maintenant), criteres.marqueId ? { id: criteres.marqueId } : {}] },
    select: { id: true, nom: true },
    orderBy: { nom: "asc" },
  });
  const relies = await comptesRelies(marques.map((m) => m.id));
  if (relies.size === 0) return null;

  const periode = periodeChoisie(criteres, cleDuJour(maintenant));
  const comparee = periodeComparee(criteres, periode);
  const avecDetail = criteres.marqueId !== null && options.detail !== false;
  const clients = await Promise.all(
    marques.flatMap((marque) => {
      const compte = relies.get(marque.id);
      return compte ? [lireClient(marque, compte, periode, comparee, avecDetail, requeteur)] : [];
    }),
  );
  return {
    periode,
    clients,
    clics: somme(clients.map((c) => c.totaux?.clics)),
    clicsAvant: somme(clients.map((c) => c.avant?.clics)),
  };
}
