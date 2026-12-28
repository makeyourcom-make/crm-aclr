/**
 * Lectures partagées par tous les écrans.
 *
 * Chaque requête passe TOUJOURS par `wherePublications` / `whereMarques`
 * (lib/permissions.ts) : un contact client ou un lien de partage ne reçoit
 * jamais une autre marque, un brouillon, une note interne, le détail technique
 * d'une erreur ni l'identité de l'auteur d'une publication.
 *
 * Les résultats sont des vues sérialisables (lib/publications/vues.ts) : dates
 * en chaînes ISO, tailles en nombres.
 *
 *   listerPublications(acteur, filtres)        page de publications
 *   publicationParId(acteur, id)               détail, commentaires et historique
 *   publicationsAValider(acteur, marqueId?)    file « à valider »
 *   compteursTableauDeBord(acteur)             chiffres du tableau de bord
 *   listerMarques(acteur, { avecArchives })    marques accessibles
 *   marqueParId(acteur, id)
 *   etatCombine(publication, maintenant)       clé du badge (voir etat.ts)
 */
import type {
  EtatValidation,
  Media,
  Prisma,
  Reseau,
  StatutPublication,
} from "@myc/planner-prisma";

import { CODE_ARTICLE_RETIRE } from "@planner/lib/blog/codes";
import { NOM_AGENCE } from "@planner/lib/constants";
import { prisma } from "@planner/lib/db";
import { libelleEvenement } from "@planner/lib/labels";
import {
  estEquipe,
  whereCommentaires,
  whereMarques,
  wherePublications,
  type Acteur,
} from "@planner/lib/permissions";
import { contenuVerrouille, etatCombine, type EtatCombine } from "@planner/lib/publications/etat";
import type {
  CanalVue,
  CibleVue,
  CommentaireVue,
  CompteursTableauDeBord,
  EvenementVue,
  MarqueVue,
  MediaVue,
  PagePublications,
  PublicationDetail,
  PublicationVue,
} from "@planner/lib/publications/vues";
import { choisirFenetreDeRelais } from "@planner/lib/poste/relais";
import { lireOptions } from "@planner/lib/reseaux";

export {
  contenuVerrouille,
  DESCRIPTIONS_ETAT,
  ETATS_COMBINES,
  etatCombine,
  LIBELLES_ETAT,
  peutPartir,
  validationEnRetard,
  type EtatCombine,
} from "@planner/lib/publications/etat";
export { nomPublication } from "@planner/lib/publications/nom";
export type * from "@planner/lib/publications/vues";

const JOUR = 24 * 60 * 60 * 1000;
export const PAR_PAGE_DEFAUT = 50;
export const PAR_PAGE_MAX = 500;

function iso(date: Date): string;
function iso(date: Date | null): string | null;
function iso(date: Date | null): string | null {
  return date ? date.toISOString() : null;
}

// ───────────────────────── Sélections ─────────────────────────

const SELECTION_CANAL = {
  id: true,
  marqueId: true,
  reseau: true,
  sousType: true,
  libelle: true,
  urlPublique: true,
  actif: true,
  ordre: true,
  fournisseur: true,
  statutConnexion: true,
  erreurConnexion: true,
} satisfies Prisma.CanalSelect;

type CanalLu = Prisma.CanalGetPayload<{ select: typeof SELECTION_CANAL }>;

function selectionPublication(acteur: Acteur) {
  return {
    id: true,
    titre: true,
    texte: true,
    dateProgrammee: true,
    heureLocale: true,
    fuseau: true,
    statut: true,
    validation: true,
    validationEnvoyeeLe: true,
    valideeLe: true,
    valideeParNom: true,
    premierCommentaire: true,
    publieLe: true,
    createdAt: true,
    updatedAt: true,
    marque: {
      select: { id: true, nom: true, slug: true, couleur: true, logoUrl: true, fuseau: true },
    },
    creePar: { select: { id: true, nom: true } },
    cibles: {
      orderBy: [{ canal: { ordre: "asc" } }, { createdAt: "asc" }],
      select: {
        id: true,
        canalId: true,
        format: true,
        texte: true,
        titre: true,
        options: true,
        statut: true,
        urlPublique: true,
        publieLe: true,
        erreur: true,
        erreurCode: true,
        tentatives: true,
        fournisseur: true,
        prochaineTentativeLe: true,
        canal: { select: { reseau: true, libelle: true } },
      },
    },
    medias: { orderBy: { position: "asc" }, select: { media: true } },
    _count: { select: { commentaires: { where: whereCommentaires(acteur) } } },
  } satisfies Prisma.PublicationSelect;
}

type PublicationLue = Prisma.PublicationGetPayload<{
  select: ReturnType<typeof selectionPublication>;
}>;

// ───────────────────────── Conversions ─────────────────────────

/** Média → vue sérialisable (la taille devient un nombre). */
export function mediaVersVue(media: Media): MediaVue {
  return {
    id: media.id,
    marqueId: media.marqueId,
    url: media.url,
    nom: media.nom,
    type: media.type,
    mime: media.mime,
    tailleOctets: Number(media.tailleOctets),
    largeur: media.largeur,
    hauteur: media.hauteur,
    dureeSecondes: media.dureeSecondes,
    vignetteUrl: media.vignetteUrl,
    creeLe: iso(media.createdAt),
  };
}

/** Ces médias d'un client, dans l'ordre demandé. L'accès au client est vérifié par l'appelant. */
export async function mediasDeLaMarque(marqueId: string, ids: readonly string[]): Promise<MediaVue[]> {
  const medias = await prisma.media.findMany({ where: { marqueId, id: { in: [...ids] } } });
  return ids.flatMap((id) => medias.filter((m) => m.id === id).map(mediaVersVue));
}

/** Canal → vue ; l'état de connexion et le moteur ne sont donnés qu'à l'équipe. */
export function canalVersVue(canal: CanalLu, acteur: Acteur): CanalVue {
  const equipe = estEquipe(acteur);
  return {
    id: canal.id,
    marqueId: canal.marqueId,
    reseau: canal.reseau,
    sousType: canal.sousType,
    libelle: canal.libelle,
    urlPublique: canal.urlPublique,
    actif: canal.actif,
    ordre: canal.ordre,
    fournisseur: equipe ? canal.fournisseur : null,
    statutConnexion: equipe ? canal.statutConnexion : null,
    erreurConnexion: equipe ? canal.erreurConnexion : null,
  };
}

function publicationVersVue(
  ligne: PublicationLue,
  acteur: Acteur,
  maintenant: Date,
): PublicationVue {
  const equipe = estEquipe(acteur);
  const cibles: CibleVue[] = ligne.cibles.map((c) => ({
    id: c.id,
    canalId: c.canalId,
    reseau: c.canal.reseau,
    canalLibelle: c.canal.libelle,
    format: c.format,
    texte: c.texte,
    titre: c.titre,
    options: lireOptions(c.options),
    statut: c.statut,
    urlPublique: c.urlPublique,
    publieLe: iso(c.publieLe),
    // Détails techniques : équipe seulement. Un article retiré du site n'en est pas un : le client le voit aussi.
    erreur: equipe || c.erreurCode === CODE_ARTICLE_RETIRE ? c.erreur : null,
    erreurCode: equipe || c.erreurCode === CODE_ARTICLE_RETIRE ? c.erreurCode : null,
    tentatives: equipe ? c.tentatives : null,
    fournisseur: equipe ? c.fournisseur : null,
    prochaineTentativeLe: equipe ? iso(c.prochaineTentativeLe) : null,
  }));

  return {
    id: ligne.id,
    marque: ligne.marque,
    titre: ligne.titre,
    texte: ligne.texte,
    dateProgrammee: iso(ligne.dateProgrammee),
    heureLocale: ligne.heureLocale,
    fuseau: ligne.fuseau,
    statut: ligne.statut,
    validation: ligne.validation,
    etat: etatCombine(ligne, maintenant),
    verrouillee: contenuVerrouille(ligne.cibles),
    validationEnvoyeeLe: iso(ligne.validationEnvoyeeLe),
    valideeLe: iso(ligne.valideeLe),
    valideeParNom: ligne.valideeParNom,
    premierCommentaire: ligne.premierCommentaire,
    publieLe: iso(ligne.publieLe),
    creeLe: iso(ligne.createdAt),
    modifieLe: iso(ligne.updatedAt),
    creePar: equipe && ligne.creePar ? { id: ligne.creePar.id, nom: ligne.creePar.nom } : null,
    cibles,
    medias: ligne.medias.map((m) => mediaVersVue(m.media)),
    nbCommentaires: ligne._count.commentaires,
  };
}

// ───────────────────────── Publications ─────────────────────────

export interface FiltresPublications {
  /** Bornes sur la date de publication (incluses). Les publications sans date sont alors écartées. */
  du?: Date;
  au?: Date;
  marqueIds?: string[];
  reseaux?: Reseau[];
  statuts?: StatutPublication[];
  validations?: EtatValidation[];
  /**
   * États combinés (ceux du badge) : la publication doit être dans l'un d'eux.
   * Plus fin que `statuts` et `validations` : une validation dont l'heure est
   * passée est « en retard », plus « en attente ».
   */
  etats?: EtatCombine[];
  /** Recherche dans le libellé, le texte et les textes propres aux canaux. */
  recherche?: string;
  /** Seulement les publications sans date (idées, brouillons à dater). */
  sansDate?: boolean;
  /** Inclure les clients archivés (non par défaut). */
  avecArchives?: boolean;
  /**
   * `chronologique` : de la plus ancienne à la plus lointaine (calendrier) ;
   * `recent` : les plus lointaines d'abord, brouillons sans date en tête (liste).
   * Par défaut : chronologique si une borne de date est donnée, sinon récent.
   */
  ordre?: "chronologique" | "recent";
  /** Page, à partir de 1. */
  page?: number;
  parPage?: number;
}

/**
 * Condition Prisma d'un état combiné : la même règle que `etatCombine`
 * (lib/publications/etat.ts), écrite pour la base.
 */
export function whereEtat(etat: EtatCombine, maintenant: Date): Prisma.PublicationWhereInput {
  // Pas encore l'heure (ou pas de date) : la validation n'est pas en retard.
  const aTemps: Prisma.PublicationWhereInput = {
    OR: [{ dateProgrammee: null }, { dateProgrammee: { gt: maintenant } }],
  };
  switch (etat) {
    case "brouillon":
      return { statut: "BROUILLON" };
    case "annulee":
      return { statut: "ANNULE" };
    case "en_cours":
      return { statut: "EN_COURS", OR: [{ dateProgrammee: null }, { dateProgrammee: { lte: maintenant } }] };
    case "deposee":
      return { statut: "EN_COURS", dateProgrammee: { gt: maintenant } };
    case "publiee":
      return { statut: "PUBLIE" };
    case "partielle":
      return { statut: "PARTIEL" };
    case "echec":
      return { statut: "ERREUR" };
    case "approuvee":
      return { statut: "PROGRAMME", validation: "APPROUVEE" };
    case "programmee":
      return { statut: "PROGRAMME", validation: "NON_REQUISE" };
    case "a_envoyer":
      return { statut: "PROGRAMME", validation: "A_ENVOYER", ...aTemps };
    case "en_attente":
      return { statut: "PROGRAMME", validation: "EN_ATTENTE", ...aTemps };
    case "modifs_demandees":
      return { statut: "PROGRAMME", validation: "MODIFS_DEMANDEES", ...aTemps };
    case "validation_en_retard":
      return {
        statut: "PROGRAMME",
        validation: { in: ["A_ENVOYER", "EN_ATTENTE", "MODIFS_DEMANDEES"] },
        dateProgrammee: { lte: maintenant },
      };
  }
}

function whereFiltres(
  filtres: FiltresPublications,
  maintenant: Date = new Date(),
): Prisma.PublicationWhereInput[] {
  const conditions: Prisma.PublicationWhereInput[] = [];
  if (filtres.etats && filtres.etats.length > 0) {
    conditions.push({ OR: [...new Set(filtres.etats)].map((etat) => whereEtat(etat, maintenant)) });
  }
  if (!filtres.avecArchives) conditions.push({ marque: { archive: false } });
  if (filtres.sansDate) {
    conditions.push({ dateProgrammee: null });
  } else if (filtres.du || filtres.au) {
    conditions.push({
      dateProgrammee: {
        ...(filtres.du ? { gte: filtres.du } : {}),
        ...(filtres.au ? { lte: filtres.au } : {}),
      },
    });
  }
  if (filtres.marqueIds && filtres.marqueIds.length > 0) {
    conditions.push({ marqueId: { in: filtres.marqueIds } });
  }
  if (filtres.reseaux && filtres.reseaux.length > 0) {
    conditions.push({ cibles: { some: { canal: { reseau: { in: filtres.reseaux } } } } });
  }
  if (filtres.statuts && filtres.statuts.length > 0) {
    conditions.push({ statut: { in: filtres.statuts } });
  }
  if (filtres.validations && filtres.validations.length > 0) {
    conditions.push({ validation: { in: filtres.validations } });
  }
  const recherche = (filtres.recherche ?? "").trim().slice(0, 100);
  if (recherche) {
    const contient = { contains: recherche, mode: "insensitive" as const };
    conditions.push({
      OR: [
        { titre: contient },
        { texte: contient },
        { marque: { nom: contient } },
        { cibles: { some: { OR: [{ texte: contient }, { titre: contient }] } } },
      ],
    });
  }
  return conditions;
}

/** Publications visibles de l'acteur, filtrées et paginées. */
export async function listerPublications(
  acteur: Acteur,
  filtres: FiltresPublications = {},
  maintenant: Date = new Date(),
): Promise<PagePublications> {
  const parPage = Math.min(
    PAR_PAGE_MAX,
    Math.max(1, Math.floor(filtres.parPage ?? PAR_PAGE_DEFAUT)),
  );
  const page = Math.max(1, Math.floor(filtres.page ?? 1));
  const where: Prisma.PublicationWhereInput = {
    AND: [wherePublications(acteur), ...whereFiltres(filtres, maintenant)],
  };
  const chronologique =
    (filtres.ordre ?? (filtres.du || filtres.au ? "chronologique" : "recent")) === "chronologique";

  const [total, lignes] = await Promise.all([
    prisma.publication.count({ where }),
    prisma.publication.findMany({
      where,
      select: selectionPublication(acteur),
      orderBy: chronologique
        ? [{ dateProgrammee: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }]
        : [{ dateProgrammee: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
      skip: (page - 1) * parPage,
      take: parPage,
    }),
  ]);

  return {
    publications: lignes.map((l) => publicationVersVue(l, acteur, maintenant)),
    total,
    page,
    parPage,
    nbPages: Math.max(1, Math.ceil(total / parPage)),
  };
}

/** Actions d'historique qu'un client peut lire (rien de technique, rien d'interne). */
const EVENEMENTS_VISIBLES_AU_CLIENT = new Set([
  "publication.programmee",
  "publication.replanifiee",
  "validation.envoyee",
  "validation.approuvee",
  "validation.approuvee_interne",
  "validation.approuvee_tacite",
  "validation.modifs_demandees",
  "commentaire.ajoute",
  "cible.publiee",
  "cible.publiee_manuellement",
  "publication.publiee",
  "publication.partielle",
]);

/**
 * Une publication avec ses commentaires et son historique, ou null si elle
 * n'existe pas ou n'est pas visible de l'acteur.
 *
 * Pour un client ou un lien de partage : pas de note interne, pas de détail
 * technique d'erreur, pas d'auteur de la publication ; l'historique est réduit
 * aux étapes qui le concernent et les gestes de l'équipe y sont signés du nom
 * de l'agence.
 */
export async function publicationParId(
  acteur: Acteur,
  id: string,
  maintenant: Date = new Date(),
): Promise<PublicationDetail | null> {
  if (!id) return null;
  const equipe = estEquipe(acteur);
  const ligne = await prisma.publication.findFirst({
    where: { AND: [{ id }, wherePublications(acteur)] },
    select: {
      ...selectionPublication(acteur),
      commentaires: {
        where: whereCommentaires(acteur),
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          auteurId: true,
          auteurNom: true,
          texte: true,
          interne: true,
          createdAt: true,
        },
      },
      evenements: {
        where: equipe ? {} : { action: { in: [...EVENEMENTS_VISIBLES_AU_CLIENT] } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          action: true,
          auteurId: true,
          auteurNom: true,
          detail: true,
          createdAt: true,
          auteur: { select: { role: true } },
        },
      },
    },
  });
  if (!ligne) return null;

  const commentaires: CommentaireVue[] = ligne.commentaires.map((c) => ({
    id: c.id,
    auteurNom: c.auteurNom,
    deMoi:
      acteur.type === "utilisateur"
        ? c.auteurId === acteur.id
        : c.auteurId === null && c.auteurNom === acteur.nom,
    texte: c.texte,
    interne: c.interne,
    creeLe: iso(c.createdAt),
  }));

  const evenements: EvenementVue[] = ligne.evenements.map((e) => {
    const parLEquipe = e.auteur !== null && e.auteur.role !== "CLIENT";
    const detail =
      equipe && e.detail !== null && typeof e.detail === "object" && !Array.isArray(e.detail)
        ? (e.detail as Record<string, unknown>)
        : null;
    return {
      id: e.id,
      action: e.action,
      libelle: libelleEvenement(e.action),
      auteurNom: equipe ? e.auteurNom : parLEquipe ? NOM_AGENCE : e.auteurNom,
      detail,
      creeLe: iso(e.createdAt),
    };
  });

  return { ...publicationVersVue(ligne, acteur, maintenant), commentaires, evenements };
}

/**
 * File « à valider » : publications programmées qui attendent l'accord du
 * client, de la plus proche à la plus lointaine. Pour l'équipe : ce que les
 * clients ont encore à valider.
 */
export async function publicationsAValider(
  acteur: Acteur,
  marqueId?: string,
  maintenant: Date = new Date(),
): Promise<PublicationVue[]> {
  const lignes = await prisma.publication.findMany({
    where: {
      AND: [
        wherePublications(acteur),
        { statut: "PROGRAMME", validation: "EN_ATTENTE", marque: { archive: false } },
        marqueId ? { marqueId } : {},
      ],
    },
    select: selectionPublication(acteur),
    orderBy: [{ dateProgrammee: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 200,
  });
  return lignes.map((l) => publicationVersVue(l, acteur, maintenant));
}

/**
 * Chiffres du tableau de bord. Chaque publication programmée est comptée dans
 * UNE seule case, la même que son badge : une validation dont l'heure est
 * passée compte dans « en retard », plus dans « en attente ».
 */
export async function compteursTableauDeBord(
  acteur: Acteur,
  maintenant: Date = new Date(),
): Promise<CompteursTableauDeBord> {
  const equipe = estEquipe(acteur);
  const base: Prisma.PublicationWhereInput = {
    AND: [wherePublications(acteur), { marque: { archive: false } }],
  };
  const compter = (where: Prisma.PublicationWhereInput) =>
    prisma.publication.count({ where: { AND: [base, where] } });
  // Pas encore l'heure (ou pas de date) : la validation n'est pas en retard.
  const aTemps: Prisma.PublicationWhereInput = {
    OR: [{ dateProgrammee: null }, { dateProgrammee: { gt: maintenant } }],
  };

  const [
    brouillons,
    aEnvoyer,
    enAttente,
    modifsDemandees,
    validationsEnRetard,
    echecs,
    semaineAVenir,
    aPublierManuellement,
    canauxAReconnecter,
  ] = await Promise.all([
    compter({ statut: "BROUILLON" }),
    compter({ statut: "PROGRAMME", validation: "A_ENVOYER", ...aTemps }),
    compter({ statut: "PROGRAMME", validation: "EN_ATTENTE", ...aTemps }),
    compter({ statut: "PROGRAMME", validation: "MODIFS_DEMANDEES", ...aTemps }),
    compter({
      statut: "PROGRAMME",
      validation: { in: ["A_ENVOYER", "EN_ATTENTE", "MODIFS_DEMANDEES"] },
      dateProgrammee: { lte: maintenant },
    }),
    compter({ statut: { in: ["ERREUR", "PARTIEL"] } }),
    compter({
      statut: "PROGRAMME",
      validation: { in: ["NON_REQUISE", "APPROUVEE"] },
      dateProgrammee: { gt: maintenant, lte: new Date(maintenant.getTime() + 7 * JOUR) },
    }),
    equipe
      ? prisma.cible.count({ where: { statut: "A_PUBLIER_MANUELLEMENT", publication: base } })
      : Promise.resolve(0),
    equipe
      ? prisma.canal.count({
          where: {
            actif: true,
            statutConnexion: "A_RECONNECTER",
            marque: { AND: [whereMarques(acteur), { archive: false }] },
          },
        })
      : Promise.resolve(0),
  ]);

  return {
    brouillons,
    aEnvoyer,
    enAttente,
    modifsDemandees,
    validationsEnRetard,
    echecs,
    semaineAVenir,
    aPublierManuellement,
    canauxAReconnecter,
  };
}

// ───────────────────────── Marques ─────────────────────────

function selectionMarque(acteur: Acteur) {
  const equipe = estEquipe(acteur);
  return {
    id: true,
    nom: true,
    slug: true,
    groupe: true,
    description: true,
    fuseau: true,
    couleur: true,
    logoUrl: true,
    siteWeb: true,
    validationRequise: true,
    validationTaciteHeures: true,
    archive: true,
    notes: true,
    canaux: {
      // Un client ne voit pas un canal désactivé.
      where: equipe ? {} : { actif: true },
      orderBy: [{ ordre: "asc" }, { createdAt: "asc" }],
      // La fenêtre de chaque canal sert à dire si le client a une fenêtre de relais (lib/poste/relais.ts).
      select: { ...SELECTION_CANAL, session: { select: { id: true, statut: true } } },
    },
    _count: { select: { publications: { where: wherePublications(acteur) } } },
  } satisfies Prisma.MarqueSelect;
}

type MarqueLue = Prisma.MarqueGetPayload<{ select: ReturnType<typeof selectionMarque> }>;

function marqueVersVue(marque: MarqueLue, acteur: Acteur): MarqueVue {
  return {
    id: marque.id,
    nom: marque.nom,
    slug: marque.slug,
    groupe: marque.groupe,
    description: marque.description,
    fuseau: marque.fuseau,
    couleur: marque.couleur,
    logoUrl: marque.logoUrl,
    siteWeb: marque.siteWeb,
    validationRequise: marque.validationRequise,
    validationTaciteHeures: marque.validationTaciteHeures,
    archive: marque.archive,
    notes: estEquipe(acteur) ? marque.notes : null,
    canaux: marque.canaux.map((c) => ({
      ...canalVersVue(c, acteur),
      ...(estEquipe(acteur)
        ? { fenetreDeRelais: choisirFenetreDeRelais(marque.canaux, c.reseau, c.session) !== null }
        : {}),
    })),
    nbPublications: marque._count.publications,
  };
}

/** Marques accessibles à l'acteur, par ordre alphabétique. Sans les archives par défaut. */
export async function listerMarques(
  acteur: Acteur,
  options: { avecArchives?: boolean } = {},
): Promise<MarqueVue[]> {
  const marques = await prisma.marque.findMany({
    where: {
      AND: [whereMarques(acteur), options.avecArchives ? {} : { archive: false }],
    },
    select: selectionMarque(acteur),
    orderBy: [{ nom: "asc" }],
  });
  return marques.map((m) => marqueVersVue(m, acteur));
}

/** Une marque, ou null si elle n'existe pas ou n'est pas accessible à l'acteur. */
export async function marqueParId(acteur: Acteur, id: string): Promise<MarqueVue | null> {
  if (!id) return null;
  const marque = await prisma.marque.findFirst({
    where: { AND: [{ id }, whereMarques(acteur)] },
    select: selectionMarque(acteur),
  });
  return marque ? marqueVersVue(marque, acteur) : null;
}
