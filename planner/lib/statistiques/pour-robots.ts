/**
 * Les statistiques telles que les lit Claude par le connecteur (contrat,
 * sections 20 et 39) : les mêmes lectures que l'écran, avec les mêmes droits,
 * sans les courbes. Chaque famille de chiffres reste à part (réseaux, site,
 * fiche Google, Google Ads) et dit ce qu'elle compte : un chiffre absent vaut
 * `null`, jamais zéro.
 */
import { ErreurAcces } from "@planner/lib/erreurs";
import { chargerFichesGoogle } from "@planner/lib/fiches-google/lecture";
import { chargerAds } from "@planner/lib/google-ads/lecture";
import { estEquipe, type Acteur } from "@planner/lib/permissions";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import type { CriteresStats } from "@planner/lib/statistiques/criteres";
import { chargerStatistiques, type LigneCompte, type ModeCompte, type Statistiques } from "@planner/lib/statistiques/lecture";
import { chargerSites } from "@planner/lib/statistiques/sites";

const ORIGINE: Record<ModeCompte, string> = {
  AUTOMATIQUE: "relevé chaque nuit chez la plateforme",
  FENETRE: "abonnés lus une fois par jour dans la fenêtre connectée ; ni vues, ni portée, ni interactions",
  RAPPORT: "voir fichesGoogle",
  A_RELIER: "compte pas encore relié : chiffres absents ou saisis à la main",
  MANUEL: "pas de source automatique : chiffres absents ou saisis à la main",
};

export const LECTURE_DES_CHIFFRES = [
  "null veut dire « on ne sait pas », jamais zéro.",
  "vues : vues des réseaux sur la période ; les clics du site n'y sont pas.",
  "porteeParJour : comptes touchés par jour en moyenne ; ne s'additionne pas d'un jour à l'autre. Pour un site, c'est le nombre d'apparitions dans la recherche, compris dans la portée totale.",
  "interactions : sur les contenus parus dans les 28 jours avant la fin de la période, pas sur toute la période.",
  "publications : toutes celles parues sur le compte à partir de toutesLesPublicationsDepuis ; si ce champ est null, seulement celles passées par le Planner.",
  "fichesGoogle : seulement les jours couverts par les rapports importés, souvent moins que la période demandée.",
  "Les clics Google Ads, ceux du site et ceux de la fiche Google ne s'additionnent pas.",
  "Le résultat de chaque publication, une par une : lire_resultats, pour les clients suivis ainsi.",
];

function vueDuCompte(c: LigneCompte) {
  const site = c.reseau === "SITE_WEB";
  return {
    canalId: c.id,
    reseau: c.reseau,
    compte: c.libelle,
    abonnes: c.abonnes,
    evolutionAbonnes: c.evolutionAbonnes,
    ...(site ? { clicsDepuisLaRecherche: c.vues, apparitionsParJour: c.portee } : { vues: c.vues, porteeParJour: c.portee }),
    interactions: c.interactions,
    publications: c.publications,
    toutesLesPublicationsDepuis: c.publicationsDepuis,
    dernierReleve: c.dernierReleve,
    origine: ORIGINE[c.mode],
  };
}

function vueDesTotaux(t: Statistiques["totaux"]) {
  return {
    abonnes: t.abonnes,
    evolutionAbonnes: t.evolutionAbonnes,
    vues: t.vues,
    porteeParJour: t.portee,
    interactions: t.interactions,
    clicsDuSite: t.clics,
    publications: t.publications,
  };
}

function vueDeLaComparaison({ comparaison }: Statistiques) {
  if (!comparaison) return null;
  return {
    periode: comparaison.periode,
    // Seulement sur les comptes chiffrés aux deux périodes : un compte relié entre-temps n'est pas une hausse.
    chiffres: comparaison.communs,
    publicationsAvant: comparaison.publicationsComparables ? comparaison.totaux.publications : null,
  };
}

/** Un client en détail. */
async function unClient(acteur: Acteur, criteres: CriteresStats, parJour: boolean, maintenant: Date) {
  const [stats, sites, fiches, ads] = await Promise.all([
    chargerStatistiques(acteur, criteres, maintenant),
    chargerSites(acteur, criteres, maintenant),
    chargerFichesGoogle(acteur, criteres, maintenant),
    chargerAds(acteur, criteres, maintenant),
  ]);
  const client = stats.marques.find((m) => m.id === criteres.marqueId);
  if (!client) throw new ErreurAcces("introuvable", "Ce client est introuvable.");
  const clientAds = ads?.clients[0];
  return {
    client: { marqueId: client.id, nom: client.nom },
    periode: stats.periode,
    totaux: vueDesTotaux(stats.totaux),
    comparaison: vueDeLaComparaison(stats),
    comptes: stats.comptes.map(vueDuCompte),
    sites: sites.map((s) => ({
      canalId: s.compte.id,
      site: s.compte.libelle,
      google: s.recherche.totaux,
      googleAvant: s.recherche.comparaison?.totaux ?? null,
      googleIllisible: s.recherche.erreur,
      motsCles: s.recherche.requetes.slice(0, 10),
      pages: s.recherche.pages.slice(0, 10),
      bing: s.bing && { clics: s.bing.clics, impressions: s.bing.impressions, joursComptes: s.bing.joursComptes },
    })),
    fichesGoogle: fiches && {
      joursCouverts: fiches.joursCouverts,
      rapports: fiches.rapports,
      dernierRapport: fiches.dernier,
      totaux: fiches.totaux,
      avant: fiches.avant,
      fiches: fiches.fiches.map((f) => ({ nom: f.nom, adresse: f.adresse, totaux: f.totaux })),
    },
    googleAds: clientAds && {
      totaux: clientAds.totaux,
      avant: clientAds.avant,
      illisible: clientAds.erreur,
      meilleureAnnonce: clientAds.detail?.annonce ?? null,
      recherches: clientAds.detail?.recherches ?? [],
    },
    ...(parJour ? { parJour: stats.series } : {}),
    commentLire: LECTURE_DES_CHIFFRES,
  };
}

/** Tous les clients, une ligne chacun ; ceux sans aucun chiffre sont seulement nommés. */
async function tousLesClients(acteur: Acteur, criteres: CriteresStats, maintenant: Date) {
  const stats = await chargerStatistiques(acteur, criteres, maintenant);
  const clients = stats.marques.map((m) => {
    const comptes = stats.comptes.filter((c) => c.marque.id === m.id);
    const reseaux = comptes.filter((c) => c.reseau !== "SITE_WEB");
    const ajouter = (liste: LigneCompte[], cle: "abonnes" | "evolutionAbonnes" | "vues" | "interactions") => {
      const lues = liste.map((c) => c[cle]).filter((v): v is number => v !== null);
      return lues.length > 0 ? lues.reduce((a, b) => a + b, 0) : null;
    };
    return {
      marqueId: m.id,
      nom: m.nom,
      comptesChiffres: comptes.filter((c) => c.dernierReleve !== null).length,
      comptes: comptes.length,
      abonnes: ajouter(comptes, "abonnes"),
      evolutionAbonnes: ajouter(comptes, "evolutionAbonnes"),
      vues: ajouter(reseaux, "vues"),
      interactions: ajouter(comptes, "interactions"),
      clicsDuSite: ajouter(comptes.filter((c) => c.reseau === "SITE_WEB"), "vues"),
      publications: comptes.reduce((a, c) => a + c.publications, 0),
    };
  });
  const chiffre = (c: (typeof clients)[number]) => c.comptesChiffres > 0 || c.publications > 0;
  return {
    periode: stats.periode,
    totaux: vueDesTotaux(stats.totaux),
    comparaison: vueDeLaComparaison(stats),
    clients: clients.filter(chiffre),
    sansAucunChiffre: clients.filter((c) => !chiffre(c)).map((c) => c.nom),
    commentLire: LECTURE_DES_CHIFFRES,
  };
}

export async function statistiquesPourRobots(
  acteur: Acteur,
  criteres: CriteresStats,
  options: { parJour?: boolean; maintenant?: Date } = {},
) {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Les statistiques sont réservées à l'équipe.");
  const maintenant = options.maintenant ?? new Date();
  const lues = criteres.marqueId
    ? await unClient(acteur, criteres, options.parJour ?? false, maintenant)
    : await tousLesClients(acteur, criteres, maintenant);
  return { aujourdhui: cleDuJour(maintenant), ...lues };
}
