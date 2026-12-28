/**
 * Médiathèque : lectures et écritures, toutes vérifiées avec l'acteur.
 *
 *   listerMedias(acteur, { marqueId, type, recherche, page })   page de la médiathèque
 *   utilisationsMedia(acteur, id)                               publications qui l'utilisent
 *   enregistrerMedia(acteur, donnees)                           après le dépôt du fichier
 *   renommerMedia(acteur, id, nom)
 *   supprimerMedia(acteur, id)                                  refusé tant qu'une publication l'utilise
 *
 * Seule l'équipe entre ici : un contact client ne parcourt jamais la
 * médiathèque (il ne voit que les médias des publications qu'on lui montre).
 * Un collaborateur limité à certains clients ne voit que les leurs.
 *
 * Ces fonctions renvoient des lignes Prisma (serveur) ou des vues
 * (`MediaBibliotheque`, `UtilisationMedia`) : seules les vues traversent vers
 * le navigateur. Fichier serveur uniquement.
 */
import type { Media, Prisma, TypeMedia } from "@myc/planner-prisma";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { pluriel } from "@planner/lib/format";
import {
  estEquipe,
  exigerAccesMarque,
  whereMarques,
  wherePublications,
  type Acteur,
  type ActeurUtilisateur,
} from "@planner/lib/permissions";
import { etatCombine } from "@planner/lib/publications/etat";
import { nomPublication } from "@planner/lib/publications/nom";
import { mediaVersVue } from "@planner/lib/publications/requetes";
import {
  creerStockageBlob,
  creerStockageLocal,
  estCleProtegee,
  estUrlBlob,
  type Stockage,
} from "@planner/lib/stockage";

import { rangementPourListe } from "./dossiers";
import { clePlace } from "./dossiers-regles";
import {
  assainirMesures,
  controlerTaille,
  nettoyerNom,
  NOM_MAX,
  TYPES_MEDIA,
  type FormatAccepte,
} from "./regles";
import type { MediaBibliotheque, PageMedias, UtilisationMedia } from "./vues";

export type { MediaBibliotheque, ModeStockage, PageMedias, UtilisationMedia } from "./vues";

export const MEDIAS_PAR_PAGE = 48;
export const MEDIAS_PAR_PAGE_MAX = 96;
const RECHERCHE_MAX = 120;

const RESERVE_EQUIPE = "La médiathèque est réservée à l'équipe.";
const MEDIA_INTROUVABLE = "Ce fichier est introuvable. Il a peut-être déjà été supprimé : recharge la page.";

/** Seule l'équipe utilise la médiathèque. */
function exigerEquipeMedias(acteur: Acteur): asserts acteur is ActeurUtilisateur {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", RESERVE_EQUIPE);
}

/** Identifiant du compte qui agit (un lien de partage n'en a pas). */
function idCompte(acteur: Acteur): string | null {
  return acteur.type === "utilisateur" ? acteur.id : null;
}

/**
 * Vérifie qu'on peut ajouter un fichier chez ce client : équipe, accès au
 * client, client non archivé. À appeler avant de recevoir le moindre octet.
 */
export async function exigerMarquePourAjout(acteur: Acteur, marqueId: string) {
  exigerEquipeMedias(acteur);
  const marque = await exigerAccesMarque(acteur, marqueId, "ecriture");
  if (marque.archive) {
    throw new ErreurMetier("Ce client est archivé : restaure-le avant de lui ajouter des fichiers.");
  }
  return marque;
}

// ───────────────────────── Lister ─────────────────────────

export interface FiltresMedias {
  /** Un client ; absent : tous les clients accessibles, hors clients archivés. */
  marqueId?: string | null;
  type?: TypeMedia | null;
  /** Limite la liste à ces types (sélecteur de l'éditeur). */
  types?: readonly TypeMedia[] | null;
  /** Recherche dans le nom du fichier. */
  recherche?: string | null;
  /** Médiathèque rangée en dossiers (contrat, section 96) : absent, la liste reste à plat (sélecteur de l'éditeur, connecteur). */
  rangement?: { dossier: string | null; restants: boolean } | null;
  /** À partir de 1. */
  page?: number;
  parPage?: number;
}

const SELECTION_MARQUE = {
  id: true,
  nom: true,
  slug: true,
  couleur: true,
  logoUrl: true,
  fuseau: true,
} satisfies Prisma.MarqueSelect;

/**
 * Page de la médiathèque, du plus récent au plus ancien.
 * Lève `ErreurAcces` pour un contact client ou un lien, et pour un client
 * hors de portée de l'acteur.
 */
export async function listerMedias(acteur: Acteur, filtres: FiltresMedias = {}): Promise<PageMedias> {
  exigerEquipeMedias(acteur);
  const marqueId = filtres.marqueId?.trim() || null;
  if (marqueId) await exigerAccesMarque(acteur, marqueId, "lecture");

  const recherche = (filtres.recherche ?? "").trim().slice(0, RECHERCHE_MAX);
  const types = (filtres.types ?? []).filter((t) => TYPES_MEDIA.includes(t));
  const parPage = Math.min(MEDIAS_PAR_PAGE_MAX, Math.max(1, Math.floor(filtres.parPage ?? MEDIAS_PAR_PAGE)));

  const range = marqueId && filtres.rangement ? await rangementPourListe(marqueId, { ...filtres.rangement, recherche }) : null;

  // Le filtre de portée est toujours présent : un filtre ne peut pas élargir ce que l'acteur voit.
  const base: Prisma.MediaWhereInput = {
    AND: [
      { marque: whereMarques(acteur) },
      marqueId ? { marqueId } : { marque: { archive: false } },
      recherche ? { nom: { contains: recherche, mode: "insensitive" } } : {},
      types.length > 0 ? { type: { in: types } } : {},
      range?.filtre ?? {},
    ],
  };
  const where: Prisma.MediaWhereInput = filtres.type ? { AND: [base, { type: filtres.type }] } : base;

  const [total, groupes] = await Promise.all([
    prisma.media.count({ where }),
    prisma.media.groupBy({ by: ["type"], where: base, _count: { _all: true } }),
  ]);
  const nbPages = Math.max(1, Math.ceil(total / parPage));
  const page = Math.min(nbPages, Math.max(1, Math.floor(filtres.page ?? 1) || 1));

  const lignes = await prisma.media.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * parPage,
    take: parPage,
    include: { marque: { select: SELECTION_MARQUE }, _count: { select: { publications: true } } },
  });

  const parType: Record<TypeMedia, number> = { IMAGE: 0, VIDEO: 0, DOCUMENT: 0 };
  for (const groupe of groupes) parType[groupe.type] = groupe._count._all;

  return {
    medias: lignes.map(
      ({ marque, _count, ...media }): MediaBibliotheque => ({
        ...mediaVersVue(media),
        marque,
        nbPublications: _count.publications,
      }),
    ),
    total,
    page,
    parPage,
    nbPages,
    parType,
    rangement: range?.vue ?? null,
  };
}

/** Un média et son client, vérifiés avec l'acteur (équipe uniquement). */
async function trouverMedia(acteur: Acteur, id: string): Promise<Media> {
  exigerEquipeMedias(acteur);
  const identifiant = (id ?? "").trim();
  if (!identifiant) throw new ErreurAcces("introuvable", MEDIA_INTROUVABLE);
  const media = await prisma.media.findFirst({
    where: { AND: [{ id: identifiant }, { marque: whereMarques(acteur) }] },
  });
  if (!media) throw new ErreurAcces("introuvable", MEDIA_INTROUVABLE);
  return media;
}

/** Vue d'un média pour la médiathèque (après un envoi ou un changement de nom). */
export async function mediaPourBibliotheque(acteur: Acteur, id: string): Promise<MediaBibliotheque> {
  const media = await trouverMedia(acteur, id);
  const [marque, nbPublications] = await Promise.all([
    prisma.marque.findUniqueOrThrow({ where: { id: media.marqueId }, select: SELECTION_MARQUE }),
    prisma.publicationMedia.count({ where: { mediaId: media.id } }),
  ]);
  return { ...mediaVersVue(media), marque, nbPublications };
}

/** Publications qui utilisent ce média, de la plus récente à la plus ancienne. */
export async function utilisationsMedia(acteur: Acteur, id: string): Promise<UtilisationMedia[]> {
  const media = await trouverMedia(acteur, id);
  const publications = await prisma.publication.findMany({
    where: { AND: [{ medias: { some: { mediaId: media.id } } }, wherePublications(acteur)] },
    select: {
      id: true,
      titre: true,
      texte: true,
      statut: true,
      validation: true,
      dateProgrammee: true,
      fuseau: true,
    },
    orderBy: [{ dateProgrammee: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
    take: 100,
  });
  return publications.map((p) => ({
    id: p.id,
    nom: nomPublication(p),
    etat: etatCombine(p),
    dateProgrammee: p.dateProgrammee ? p.dateProgrammee.toISOString() : null,
    fuseau: p.fuseau,
  }));
}

// ───────────────────────── Enregistrer ─────────────────────────

export interface DonneesNouveauMedia {
  marqueId: string;
  /** Clé et adresse rendues par le stockage (jamais par le navigateur). */
  cle: string;
  url: string;
  /** Nom d'origine du fichier : nettoyé ici, il ne sert qu'à l'affichage. */
  nom: string;
  /** Format reconnu dans les premiers octets du fichier. */
  format: FormatAccepte;
  tailleOctets: number;
  /** Mesures relevées dans le navigateur : ramenées ici à des valeurs plausibles. */
  mesures?: { largeur?: unknown; hauteur?: unknown; dureeSecondes?: unknown };
  vignetteUrl?: string | null;
}

/**
 * Crée la ligne d'un média dont le fichier est déjà dans le stockage.
 * Refuse un acteur hors équipe, un client hors de portée ou archivé, un
 * fichier vide ou trop lourd pour son type.
 */
export async function enregistrerMedia(acteur: Acteur, donnees: DonneesNouveauMedia): Promise<Media> {
  const marque = await exigerMarquePourAjout(acteur, donnees.marqueId);
  const nom = nettoyerNom(donnees.nom);
  const refus = controlerTaille(nom, donnees.tailleOctets, donnees.format.type);
  if (refus) throw new ErreurMetier(refus);
  const mesures = assainirMesures(donnees.mesures ?? {}, donnees.format.type);

  const media = await prisma.media.create({
    data: {
      marqueId: marque.id,
      url: donnees.url,
      cle: donnees.cle,
      nom,
      type: donnees.format.type,
      mime: donnees.format.mime,
      tailleOctets: BigInt(Math.round(donnees.tailleOctets)),
      largeur: mesures.largeur,
      hauteur: mesures.hauteur,
      dureeSecondes: mesures.dureeSecondes,
      vignetteUrl: donnees.format.type === "VIDEO" ? (donnees.vignetteUrl ?? null) : null,
      televerseParId: idCompte(acteur),
    },
  });
  await audit("media.ajoute", {
    userId: idCompte(acteur),
    entite: "Media",
    entiteId: media.id,
    metadata: { marqueId: marque.id, nom, type: media.type, tailleOctets: Number(media.tailleOctets) },
  });
  return media;
}

// ───────────────────────── Renommer ─────────────────────────

export async function renommerMedia(acteur: Acteur, id: string, nom: string): Promise<Media> {
  const media = await trouverMedia(acteur, id);
  await exigerAccesMarque(acteur, media.marqueId, "ecriture");
  const saisi = (nom ?? "").trim();
  if (!saisi) throw new ErreurMetier("Donne un nom à ce fichier.");
  if (saisi.length > NOM_MAX) {
    throw new ErreurMetier(`Ce nom est trop long : ${NOM_MAX} caractères au plus.`);
  }
  const propre = nettoyerNom(saisi);
  if (propre === media.nom) return media;
  const renomme = await prisma.media.update({ where: { id: media.id }, data: { nom: propre } });
  await audit("media.renomme", {
    userId: idCompte(acteur),
    entite: "Media",
    entiteId: media.id,
    metadata: { marqueId: media.marqueId, avant: media.nom, apres: propre },
  });
  return renomme;
}

// ───────────────────────── Supprimer ─────────────────────────

function messageUtilise(nb: number): string {
  return `Ce fichier est utilisé dans ${pluriel(nb, "publication")}. Retire-le de ${
    nb > 1 ? "ces publications" : "cette publication"
  }, puis supprime-le.`;
}

/** Envois pas encore finis qui ont choisi cette image comme couverture ou miniature. */
async function nbCouverturesAVenir(media: Media): Promise<number> {
  if (media.type !== "IMAGE") return 0;
  return prisma.publication.count({
    where: {
      marqueId: media.marqueId,
      statut: { not: "ANNULE" },
      cibles: {
        some: {
          // Un envoi « envoyé » compte : la couverture est posée une fois la vidéo prête.
          statut: { not: "PUBLIE" },
          OR: [
            ["instagram", "couverture", "mediaId"],
            ["facebook", "couverture", "mediaId"],
            ["youtube", "miniature", "mediaId"],
          ].map((path) => ({ options: { path, equals: media.id } })),
        },
      },
    },
  });
}

/** Stockage qui détient un fichier, d'après la forme de sa clé. */
function stockagePourCle(cle: string): Stockage {
  return estUrlBlob(cle) ? creerStockageBlob() : creerStockageLocal();
}

/**
 * Supprime un média et son fichier. Refusé tant qu'une publication l'utilise.
 * Les fichiers de démonstration (clé « demo/… ») restent sur le disque.
 */
export async function supprimerMedia(
  acteur: Acteur,
  id: string,
  options: { stockage?: Stockage } = {},
): Promise<Media> {
  const media = await trouverMedia(acteur, id);
  await exigerAccesMarque(acteur, media.marqueId, "ecriture");

  const nb =
    (await prisma.publicationMedia.count({ where: { mediaId: media.id } })) +
    (await nbCouverturesAVenir(media));
  if (nb > 0) throw new ErreurMetier(messageUtilise(nb));

  try {
    await prisma.media.delete({ where: { id: media.id } });
  } catch (erreur) {
    const code = (erreur as { code?: string }).code;
    // Une publication vient de le prendre (suppression restreinte par la base).
    if (code === "P2003" || code === "P2014") {
      const depuis = await prisma.publicationMedia.count({ where: { mediaId: media.id } });
      throw new ErreurMetier(messageUtilise(Math.max(1, depuis)));
    }
    if (code === "P2025") throw new ErreurAcces("introuvable", MEDIA_INTROUVABLE);
    throw erreur;
  }

  await prisma.reglage.deleteMany({ where: { cle: clePlace(media.marqueId, media.id) } });

  // La ligne n'existe plus : un fichier qui resterait ne doit pas faire échouer le geste.
  if (!estCleProtegee(media.cle)) {
    const depot = options.stockage ?? stockagePourCle(media.cle);
    try {
      await depot.supprimer(media.cle);
      const cleVignette = media.vignetteUrl ? depot.cleDepuisUrl(media.vignetteUrl) : null;
      if (cleVignette) await depot.supprimer(cleVignette);
    } catch (erreur) {
      console.error("[supprimerMedia] fichier resté dans le stockage", media.id, (erreur as Error).name);
    }
  }

  await audit("media.supprime", {
    userId: idCompte(acteur),
    entite: "Media",
    entiteId: media.id,
    metadata: { marqueId: media.marqueId, nom: media.nom, type: media.type },
  });
  return media;
}
