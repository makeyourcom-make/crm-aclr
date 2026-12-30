/**
 * Chargement des données de l'espace d'une marque, pour /espace/[marqueId]
 * comme pour /p/[jeton]. Côté serveur uniquement.
 *
 * Toutes les lectures passent par lib/publications/requetes.ts avec l'acteur :
 * ce sont elles qui garantissent qu'un client ne reçoit ni brouillon, ni note
 * interne, ni détail d'erreur. Quand c'est un membre de l'équipe qui regarde
 * l'espace d'un client, on retire ici ce que le client ne verrait pas.
 */
import { chargerFait } from "@planner/lib/fait";
import { localVersUtc } from "@planner/lib/dates";
import type { EtatValidation, StatutPublication } from "@myc/planner-prisma";

import { bornesDuMois, dateEnClair, jourDansFuseau, lireMois } from "@planner/components/validation/calendrier";
import { visiblePourClient } from "@planner/components/validation/etat-client";
import {
  ONGLETS,
  type DonneesCalendrier,
  type DonneesEspace,
  type DonneesPubliees,
  type DonneesStatistiques,
  type ModeValidation,
  type OngletEspace,
  type PublicationAValider,
  type PublicationLue,
} from "@planner/components/validation/types";
import { ErreurAcces } from "@planner/lib/erreurs";
import { chargerFichesGoogle } from "@planner/lib/fiches-google/lecture";
import { formatJourRelatif } from "@planner/lib/format";
import { chargerAds } from "@planner/lib/google-ads/lecture";
import { estEquipe, exigerAccesMarque, type Acteur } from "@planner/lib/permissions";
import {
  listerMarques,
  listerPublications,
  marqueParId,
  publicationParId,
  publicationsAValider,
} from "@planner/lib/publications/requetes";
import type { CommentaireVue, MarqueVue, PublicationVue } from "@planner/lib/publications/vues";
import { lireRetours } from "@planner/lib/retours-client/etat";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { lireCriteresStats } from "@planner/lib/statistiques/criteres";
import { chargerStatistiques } from "@planner/lib/statistiques/lecture";
import { chargerSites } from "@planner/lib/statistiques/sites";

/** Statuts et validations qu'un client peut voir (règle de visibilité du contrat). */
const STATUTS_VISIBLES: StatutPublication[] = ["PROGRAMME", "EN_COURS", "PUBLIE", "PARTIEL", "ERREUR"];
const VALIDATIONS_VISIBLES: EtatValidation[] = [
  "NON_REQUISE",
  "EN_ATTENTE",
  "APPROUVEE",
  "MODIFS_DEMANDEES",
];

export const PUBLIEES_PAR_PAGE = 20;
const CALENDRIER_MAX = 300;

type Parametre = string | string[] | undefined;

function premier(valeur: Parametre): string | undefined {
  return Array.isArray(valeur) ? valeur[0] : valeur;
}

/** Onglet demandé dans l'adresse ; « À valider » par défaut. */
export function lireOnglet(valeur: Parametre): OngletEspace {
  const v = premier(valeur);
  return (ONGLETS as readonly string[]).includes(v ?? "") ? (v as OngletEspace) : "a-valider";
}

/** Numéro de page demandé (1 à 500). */
export function lirePage(valeur: Parametre): number {
  const n = Number.parseInt(premier(valeur) ?? "", 10);
  return Number.isFinite(n) && n >= 1 && n <= 500 ? n : 1;
}

/**
 * Ce que la personne peut faire sur cette marque. Le droit est relu en base
 * par `exigerAccesMarque` : ni l'adresse ni un champ du navigateur n'y changent rien.
 */
export async function modePour(acteur: Acteur, marqueId: string): Promise<ModeValidation> {
  if (estEquipe(acteur)) return "apercu";
  try {
    await exigerAccesMarque(acteur, marqueId, "validation");
    return "validation";
  } catch (erreur) {
    if (erreur instanceof ErreurAcces) return "lecture";
    throw erreur;
  }
}

/**
 * Retire d'une vue lue par l'équipe ce qu'un client ne recevrait pas : détail
 * des erreurs, moteur de publication, auteur.
 */
function commeLeClient<T extends PublicationVue>(publication: T): T {
  return {
    ...publication,
    creePar: null,
    cibles: publication.cibles.map((cible) => ({
      ...cible,
      erreur: null,
      erreurCode: null,
      tentatives: null,
      fournisseur: null,
      prochaineTentativeLe: null,
    })),
  };
}

/**
 * Commentaires visibles du client, par publication. Ils viennent de
 * publicationParId, qui ne donne à un client que ceux qui lui sont destinés ;
 * l'équipe reçoit aussi ses notes internes : on les retire ici.
 */
async function chargerCommentaires(
  acteur: Acteur,
  publications: readonly PublicationVue[],
  maintenant: Date,
): Promise<Map<string, CommentaireVue[]>> {
  const commentaires = new Map<string, CommentaireVue[]>();
  const avec = publications.filter((p) => p.nbCommentaires > 0);
  for (let i = 0; i < avec.length; i += 10) {
    const details = await Promise.all(
      avec.slice(i, i + 10).map((p) => publicationParId(acteur, p.id, maintenant)),
    );
    for (const detail of details) {
      if (detail) commentaires.set(detail.id, detail.commentaires.filter((c) => !c.interne));
    }
  }
  return commentaires;
}

/** Ajoute les échanges et l'état du retour. Rien d'autre du traitement interne n'arrive au client. */
export async function avecRetours(
  acteur: Acteur,
  publications: readonly PublicationVue[],
  maintenant: Date,
): Promise<PublicationLue[]> {
  const [commentaires, retours] = await Promise.all([
    chargerCommentaires(acteur, publications, maintenant),
    lireRetours(publications.map((p) => p.id)),
  ]);
  return publications.map((p) => {
    const fil = commentaires.get(p.id) ?? [];
    const retour = retours.get(p.id);
    return {
      ...commeLeClient(p),
      nbCommentaires: fil.length,
      commentaires: fil,
      retour: retour ? (retour.ouvert ? "en_cours" : "traite") : null,
      attendReponse: retour?.ouvert === true && retour.proposition?.statut === "posee",
    };
  });
}

async function chargerAValider(
  acteur: Acteur,
  marqueId: string,
  avecCommentaires: boolean,
  maintenant: Date,
): Promise<PublicationAValider[]> {
  const equipe = estEquipe(acteur);
  const publications = await publicationsAValider(acteur, marqueId, maintenant);

  const commentaires = avecCommentaires
    ? await chargerCommentaires(acteur, publications, maintenant)
    : new Map<string, CommentaireVue[]>();

  return publications.map((publication) => {
    const vue = equipe ? commeLeClient(publication) : publication;
    const fil = commentaires.get(publication.id) ?? [];
    const relatif = publication.dateProgrammee
      ? formatJourRelatif(publication.dateProgrammee, maintenant, publication.fuseau)
      : null;
    return {
      ...vue,
      nbCommentaires: equipe ? fil.length : vue.nbCommentaires,
      commentaires: fil,
      quand: dateEnClair(publication.dateProgrammee, publication.fuseau),
      // Au-delà d'une semaine, formatJourRelatif redonne la date : inutile ici.
      quandRelatif: relatif && !/^[\d-]/.test(relatif) ? relatif : null,
    };
  });
}

async function chargerCalendrier(
  acteur: Acteur,
  marque: MarqueVue,
  moisDemande: string | undefined,
  maintenant: Date,
): Promise<DonneesCalendrier> {
  const mois = lireMois(moisDemande, maintenant, marque.fuseau);
  const { du, au } = bornesDuMois(mois, marque.fuseau);
  const { publications } = await listerPublications(
    acteur,
    {
      marqueIds: [marque.id],
      du,
      au,
      statuts: STATUTS_VISIBLES,
      validations: VALIDATIONS_VISIBLES,
      avecArchives: true,
      ordre: "chronologique",
      parPage: CALENDRIER_MAX,
    },
    maintenant,
  );
  return {
    mois,
    aujourdhui: jourDansFuseau(maintenant, marque.fuseau),
    publications: await avecRetours(acteur, publications.filter(visiblePourClient), maintenant),
  };
}

async function chargerPubliees(
  acteur: Acteur,
  marque: MarqueVue,
  page: number,
  maintenant: Date,
): Promise<DonneesPubliees> {
  const resultat = await listerPublications(
    acteur,
    {
      marqueIds: [marque.id],
      statuts: ["PUBLIE", "PARTIEL"],
      avecArchives: true,
      ordre: "recent",
      page,
      parPage: PUBLIEES_PAR_PAGE,
    },
    maintenant,
  );
  return {
    publications: await avecRetours(acteur, resultat.publications, maintenant),
    total: resultat.total,
    page: resultat.page,
    nbPages: resultat.nbPages,
  };
}

/** Prochaine publication prévue, pour dire quelque chose d'utile quand il n'y a rien à valider. */
async function chargerProchaine(
  acteur: Acteur,
  marque: MarqueVue,
  maintenant: Date,
): Promise<{ quand: string } | null> {
  const { publications } = await listerPublications(
    acteur,
    {
      marqueIds: [marque.id],
      du: maintenant,
      statuts: ["PROGRAMME"],
      validations: ["NON_REQUISE", "APPROUVEE"],
      avecArchives: true,
      ordre: "chronologique",
      parPage: 1,
    },
    maintenant,
  );
  const quand = publications[0]
    ? dateEnClair(publications[0].dateProgrammee, publications[0].fuseau)
    : null;
  return quand ? { quand } : null;
}

export interface ParametresEspace {
  onglet?: Parametre;
  mois?: Parametre;
  page?: Parametre;
  /** Période et comparaison de l'onglet « Statistiques » (lues par `lireCriteresStats`). */
  [autre: string]: Parametre;
}

/** Les chiffres de cette marque seule : le client et le réseau de l'adresse sont ignorés. */
const FUSEAU_FAIT = "Europe/Zurich";

async function chargerStats(
  acteur: Acteur,
  marqueId: string,
  parametres: ParametresEspace,
  maintenant: Date,
): Promise<DonneesStatistiques> {
  const criteres = { ...lireCriteresStats(parametres), marqueId, reseau: null };
  const [stats, sites, ads, fiches] = await Promise.all([
    chargerStatistiques(acteur, criteres, maintenant),
    chargerSites(acteur, criteres, maintenant),
    chargerAds(acteur, criteres, maintenant),
    chargerFichesGoogle(acteur, criteres, maintenant),
  ]);
  const fin = new Date(localVersUtc(`${stats.periode.fin}T00:00`, FUSEAU_FAIT).getTime() + 86_400_000 - 1);
  const fait = await chargerFait(acteur, marqueId, localVersUtc(`${stats.periode.debut}T00:00`, FUSEAU_FAIT), fin).catch((erreur: unknown) => {
    console.error("[espace : ce qui a été fait]", erreur);
    return [];
  });
  return { criteres, aujourdhui: cleDuJour(maintenant), stats, sites, ads, fiches, fait };
}

/**
 * Données de l'espace d'une marque pour cet acteur, ou null si la marque
 * n'existe pas ou ne lui est pas accessible (la page répond alors « introuvable »,
 * sans révéler que la marque existe).
 */
export async function chargerEspace(
  acteur: Acteur,
  marqueId: string,
  parametres: ParametresEspace = {},
  maintenant: Date = new Date(),
  /** Proposer l'onglet « Statistiques » (espace client connecté, pas le lien sans compte). */
  avecStats = false,
): Promise<DonneesEspace | null> {
  const marque = await marqueParId(acteur, marqueId);
  if (!marque) return null;

  // Un lien sans compte ne propose pas les statistiques : on retombe sur « À valider »
  // plutôt que de montrer un onglet vide si l'adresse contient « ?onglet=statistiques ».
  let onglet = lireOnglet(parametres.onglet);
  if (onglet === "statistiques" && !avecStats) onglet = "a-valider";
  // Sans onglet demandé et sans rien à valider, l'espace s'ouvre sur le calendrier.
  if (premier(parametres.onglet) === undefined && (await publicationsAValider(acteur, marque.id, maintenant)).length === 0) {
    onglet = "calendrier";
  }

  const [mode, aValider, calendrier, publiees, statistiques] = await Promise.all([
    modePour(acteur, marque.id),
    chargerAValider(acteur, marque.id, onglet === "a-valider", maintenant),
    onglet === "calendrier"
      ? chargerCalendrier(acteur, marque, premier(parametres.mois), maintenant)
      : Promise.resolve(null),
    onglet === "publiees"
      ? chargerPubliees(acteur, marque, lirePage(parametres.page), maintenant)
      : Promise.resolve(null),
    avecStats && onglet === "statistiques" && !marque.archive
      ? chargerStats(acteur, marque.id, parametres, maintenant)
      : Promise.resolve(null),
  ]);

  const prochaine =
    onglet === "a-valider" && aValider.length === 0
      ? await chargerProchaine(acteur, marque, maintenant)
      : null;

  return {
    marque,
    mode,
    onglet,
    nbAValider: aValider.length,
    aValider,
    prochaine,
    calendrier,
    publiees,
    avecStats,
    statistiques,
  };
}

export interface MarqueAChoisir {
  marque: MarqueVue;
  nbAValider: number;
}

/**
 * Marques que la personne peut ouvrir, avec le nombre de publications qui
 * attendent une validation ; celles qui attendent passent en premier.
 */
export async function chargerMarques(
  acteur: Acteur,
  maintenant: Date = new Date(),
): Promise<MarqueAChoisir[]> {
  const [marques, enAttente] = await Promise.all([
    listerMarques(acteur),
    publicationsAValider(acteur, undefined, maintenant),
  ]);
  const compte = new Map<string, number>();
  for (const publication of enAttente) {
    compte.set(publication.marque.id, (compte.get(publication.marque.id) ?? 0) + 1);
  }
  return marques
    .map((marque) => ({ marque, nbAValider: compte.get(marque.id) ?? 0 }))
    .sort(
      (a, b) =>
        Number(b.nbAValider > 0) - Number(a.nbAValider > 0) ||
        a.marque.nom.localeCompare(b.marque.nom, "fr"),
    );
}
