/**
 * Cycle de vie d'une publication (contrat, section 4).
 *
 * Deux axes indépendants :
 *   statut      BROUILLON → PROGRAMME → EN_COURS → PUBLIE | PARTIEL | ERREUR ; ANNULE à part
 *   validation  NON_REQUISE | A_ENVOYER → EN_ATTENTE → APPROUVEE | MODIFS_DEMANDEES
 *
 * Les huit règles :
 *  1. À la création, validation = A_ENVOYER si la marque exige une validation,
 *     sinon NON_REQUISE.
 *  2. Une publication part si et seulement si statut = PROGRAMME, validation ∈
 *     { NON_REQUISE, APPROUVEE } et l'heure est arrivée (voir `peutPartir`).
 *  3. Modifier le contenu d'une publication APPROUVEE ou EN_ATTENTE remet la
 *     validation à A_ENVOYER. Changer seulement la date ne remet rien à zéro.
 *  4. Une demande de modification impose un commentaire.
 *  5. L'équipe peut approuver « en interne » : tracé avec le nom de la personne.
 *  6. À l'heure prévue, une publication non validée n'est pas publiée : elle
 *     est signalée « validation en retard » (c'est le moteur qui alerte).
 *  7. Dès qu'une cible a quitté EN_ATTENTE, le contenu est verrouillé.
 *  8. Chaque transition écrit un `Evenement`.
 *
 * Chaque fonction prend un `Acteur`, vérifie la permission avec
 * lib/permissions.ts, s'exécute dans une transaction (la publication et ses
 * cibles sont verrouillées le temps de l'opération : le moteur ne peut pas en
 * prendre une au même moment) et renvoie la publication à jour. Une règle non
 * respectée lève `ErreurMetier`, dont le message français s'affiche tel quel.
 *
 * Les e-mails partent après la validation de la transaction ; leur échec ne
 * fait jamais échouer l'action.
 */
import {
  Prisma,
  type Canal,
  type EtatValidation,
  type FormatCible,
  type Publication,
  type Reseau,
  type StatutCible,
  type StatutPublication,
} from "@myc/planner-prisma";
import type { z } from "zod";

import { limiteSansValidation, SANS_VALIDATION } from "@planner/lib/blog/delai";
import { localVersUtc, utcVersLocal } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { FOURNISSEURS_AVEC_RETRAIT } from "@planner/lib/fournisseurs/types";
import { LIBELLES_FORMAT, type ActionEvenement } from "@planner/lib/labels";
import {
  notifierApprouvee,
  notifierAValider,
  notifierModifsDemandees,
  notifierReponseAuClient,
} from "@planner/lib/notifications";
import {
  estEquipe,
  exigerAccesMarque,
  exigerAccesPublication,
  INTROUVABLE_PUBLICATION,
  visibleParClient,
  type Acteur,
} from "@planner/lib/permissions";
import { contenuVerrouille } from "@planner/lib/publications/etat";
import { nomPublication } from "@planner/lib/publications/nom";
import { choisirFenetreDeRelais } from "@planner/lib/poste/relais";
import { effacerRetour, ouvrirRetour } from "@planner/lib/retours-client/etat";
import { prevenirRetours } from "@planner/lib/retours-client/prevenir";
import { exigerDroitDeRemettre } from "@planner/lib/retours-client/suspension";
import {
  messageDeValidation,
  SchemaCreationPublication,
  SchemaDuplication,
  SchemaHeureLocale,
  SchemaListeIdentifiants,
  SchemaModificationPublication,
  SchemaTexteCommentaire,
  SchemaUrlPublique,
  type DonneesCible,
  type SaisieCreationPublication,
  type SaisieDuplication,
  type SaisieModificationPublication,
} from "@planner/lib/publications/schemas";
import {
  controlerPublication,
  estFormatValide,
  lireOptions,
  optionsDuReseau,
  optionsPourAutreClient,
  RESEAUX,
  type OptionsCible,
  type ResultatControlePublication,
} from "@planner/lib/reseaux";

export { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";

/** Client Prisma d'une transaction en cours. */
export type Tx = Prisma.TransactionClient;

// ───────────────────────── Outils internes ─────────────────────────

function transaction<T>(travail: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(travail, { maxWait: 10_000, timeout: 20_000 });
}

/** Valide une saisie ; lève `ErreurMetier` avec un message lisible. */
function valider<S extends z.ZodType>(schema: S, saisie: unknown): z.output<S> {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(messageDeValidation(lu.error));
  return lu.data;
}

/**
 * Verrouille la publication et ses cibles jusqu'à la fin de la transaction,
 * puis relit la publication. Le moteur prend ses cibles avec `SKIP LOCKED` :
 * il ne peut donc pas en saisir une pendant qu'on la modifie.
 */
async function verrouiller(
  tx: Tx,
  publicationId: string,
): Promise<Publication> {
  await tx.$queryRaw`SELECT id FROM publications WHERE id = ${publicationId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM cibles WHERE "publicationId" = ${publicationId} FOR UPDATE`;
  const publication = await tx.publication.findUnique({
    where: { id: publicationId },
  });
  if (!publication) throw new ErreurMetier("Cette publication n'existe plus.");
  return publication;
}

/**
 * L'accès est vérifié avant la transaction ; entre-temps, l'équipe a pu
 * remettre la publication en brouillon ou l'annuler. Une fois la ligne
 * verrouillée, on revérifie donc qu'un client (ou un lien de partage) a
 * toujours le droit de la voir.
 */
function exigerToujoursVisible(acteur: Acteur, publication: Publication): void {
  if (estEquipe(acteur)) return;
  if (!visibleParClient(publication)) {
    throw new ErreurAcces("introuvable", INTROUVABLE_PUBLICATION);
  }
}

function auteurDe(acteur: Acteur | null): {
  auteurId: string | null;
  auteurNom: string | null;
} {
  if (!acteur) return { auteurId: null, auteurNom: null };
  return {
    auteurId: acteur.type === "utilisateur" ? acteur.id : null,
    auteurNom: acteur.nom,
  };
}

/** Règle 8 : chaque transition laisse une trace dans l'historique. */
async function journaliser(
  tx: Tx,
  acteur: Acteur | null,
  action: ActionEvenement,
  ou: { publicationId: string | null; marqueId: string },
  detail?: Prisma.InputJsonObject,
): Promise<void> {
  await tx.evenement.create({
    data: {
      publicationId: ou.publicationId,
      marqueId: ou.marqueId,
      ...auteurDe(acteur),
      action,
      detail,
    },
  });
}

function dateDepuisHeure(
  heureLocale: string,
  fuseau: string,
): { date: Date; heureLocale: string } {
  const date = localVersUtc(heureLocale, fuseau);
  // Heure inexistante (changement d'heure) : on garde l'heure réellement retenue.
  return { date, heureLocale: utcVersLocal(date, fuseau) };
}

function estPassee(date: Date, maintenant: Date = new Date()): boolean {
  return date.getTime() <= maintenant.getTime();
}

const HEURE_PASSEE =
  "Cette heure est déjà passée. Choisis une date et une heure à venir.";

/** Pourquoi le contenu d'une publication ne peut pas (ou plus) être modifié ; null s'il peut l'être. */
function raisonNonModifiable(
  statut: StatutPublication,
  verrouillee: boolean,
): string | null {
  switch (statut) {
    case "ANNULE":
      return "Cette publication est annulée. Remets-la en brouillon pour la modifier.";
    case "EN_COURS":
      return "Cette publication est en cours d'envoi : elle ne peut plus être modifiée.";
    case "PUBLIE":
      return "Cette publication est déjà publiée : elle ne peut plus être modifiée.";
    case "PARTIEL":
      return "Cette publication est déjà partie sur une partie des réseaux : elle ne peut plus être modifiée. Tu peux relancer les réseaux en échec, ou la dupliquer.";
    case "ERREUR":
      return "Cette publication est déjà partie vers les réseaux et a échoué : elle ne peut plus être modifiée. Relance l'envoi, ou duplique-la pour la corriger.";
    default:
      return verrouillee
        ? "L'envoi de cette publication a commencé : elle ne peut plus être modifiée."
        : null;
  }
}

async function statutsDesCibles(
  tx: Tx,
  publicationId: string,
): Promise<StatutCible[]> {
  const cibles = await tx.cible.findMany({
    where: { publicationId },
    select: { statut: true },
  });
  return cibles.map((c) => c.statut);
}

/**
 * Un envoi a-t-il déjà été tenté pour cette publication ? Vrai dès qu'une
 * cible a quitté l'attente, et aussi pour une cible annulée APRÈS une
 * tentative (échec puis annulation) : l'annulation n'efface pas la trace.
 */
async function envoiDejaTente(tx: Tx, publicationId: string): Promise<boolean> {
  const nombre = await tx.cible.count({
    where: {
      publicationId,
      OR: [
        { statut: { notIn: ["EN_ATTENTE", "ANNULE"] } },
        {
          statut: "ANNULE",
          OR: [
            { tentatives: { gt: 0 } },
            { envoyeLe: { not: null } },
            { idExterne: { not: null } },
          ],
        },
      ],
    },
  });
  return nombre > 0;
}

async function exigerModifiable(
  tx: Tx,
  publication: Publication,
): Promise<void> {
  const statuts = await statutsDesCibles(tx, publication.id);
  const raison = raisonNonModifiable(
    publication.statut,
    contenuVerrouille(statuts.map((statut) => ({ statut }))),
  );
  if (raison) throw new ErreurMetier(raison);
}

/** Contrôles des réseaux (lib/reseaux.ts) sur la publication telle qu'elle est en base. */
async function controlesEnBase(
  tx: Tx,
  publicationId: string,
): Promise<ResultatControlePublication> {
  const p = await tx.publication.findUniqueOrThrow({
    where: { id: publicationId },
    select: {
      texte: true,
      premierCommentaire: true,
      cibles: {
        where: { statut: { not: "ANNULE" } },
        select: {
          canalId: true,
          format: true,
          texte: true,
          titre: true,
          options: true,
          canal: {
            select: {
              reseau: true,
              libelle: true,
              actif: true,
              statutConnexion: true,
              fournisseur: true,
              sousType: true,
              session: { select: { id: true, statut: true } },
            },
          },
        },
      },
      marque: {
        select: {
          canaux: {
            select: {
              reseau: true,
              fournisseur: true,
              actif: true,
              session: { select: { id: true, statut: true } },
            },
          },
        },
      },
      medias: {
        orderBy: { position: "asc" },
        select: {
          media: {
            select: {
              type: true,
              mime: true,
              nom: true,
              largeur: true,
              hauteur: true,
              dureeSecondes: true,
            },
          },
        },
      },
    },
  });
  return controlerPublication({
    texte: p.texte,
    premierCommentaire: p.premierCommentaire,
    medias: p.medias.map((m) => m.media),
    cibles: p.cibles.map((c) => ({
      canalId: c.canalId,
      reseau: c.canal.reseau,
      format: c.format,
      texte: c.texte,
      titre: c.titre,
      options: lireOptions(c.options),
      canal: {
        libelle: c.canal.libelle,
        actif: c.canal.actif,
        statutConnexion: c.canal.statutConnexion,
        fournisseur: c.canal.fournisseur,
        sousType: c.canal.sousType,
        fenetreDeRelais:
          choisirFenetreDeRelais(p.marque.canaux, c.canal.reseau, c.canal.session) !== null,
      },
    })),
  });
}

/**
 * Refuse la suite si la publication a des contrôles bloquants. `nommer` ajoute
 * le nom de la publication au message (actions sur plusieurs publications).
 */
async function exigerControles(
  tx: Tx,
  publication: Publication,
  nommer = false,
): Promise<void> {
  const { bloquants } = await controlesEnBase(tx, publication.id);
  if (bloquants.length === 0) return;
  const reste = bloquants.length - 1;
  const suite =
    reste > 0
      ? ` (et ${reste} autre${reste > 1 ? "s" : ""} point${reste > 1 ? "s" : ""} à corriger)`
      : "";
  const prefixe = nommer ? `« ${nomPublication(publication)} » : ` : "";
  throw new ErreurMetier(`${prefixe}${bloquants[0]}${suite}`);
}

/**
 * Contrôles d'une publication telle qu'elle est enregistrée : ce qui empêche
 * de la programmer (`bloquants`) et ce qui mérite un regard
 * (`avertissements`), au total et par canal. Lecture seule.
 */
export async function controlesPublication(
  acteur: Acteur,
  id: string,
): Promise<ResultatControlePublication> {
  await exigerAccesPublication(acteur, id, "lecture");
  return transaction((tx) => controlesEnBase(tx, id));
}

interface CiblePreparee {
  canalId: string;
  reseau: Reseau;
  format: FormatCible;
  texte: string | null;
  titre: string | null;
  options: OptionsCible | null;
}

/** Vérifie que les canaux appartiennent à la marque et que chaque format existe sur son réseau. */
async function preparerCibles(
  tx: Tx,
  marqueId: string,
  cibles: readonly DonneesCible[],
): Promise<CiblePreparee[]> {
  if (cibles.length === 0) return [];
  const canaux = await tx.canal.findMany({
    where: { id: { in: cibles.map((c) => c.canalId) }, marqueId },
    select: { id: true, reseau: true },
  });
  const parId = new Map(canaux.map((c) => [c.id, c]));

  // Couverture d'un Reel : une image de la médiathèque du même client, dont on garde le nom pour l'affichage.
  const couvertures = [
    ...new Set(
      cibles.flatMap((c) => c.options?.instagram?.couverture?.mediaId ?? []),
    ),
  ];
  const images = couvertures.length
    ? await tx.media.findMany({
        where: { id: { in: couvertures }, marqueId, type: "IMAGE" },
        select: { id: true, nom: true, mime: true },
      })
    : [];
  for (const mediaId of couvertures) {
    const image = images.find((m) => m.id === mediaId);
    if (!image) {
      throw new ErreurMetier(
        "L'image de couverture du Reel n'est pas une image de la médiathèque de ce client. Choisis-en une autre.",
      );
    }
    if (image.mime.toLowerCase() !== "image/jpeg") {
      throw new ErreurMetier(
        `L'image de couverture « ${image.nom} » n'est pas un JPEG : Instagram ne prend que ce format pour une couverture.`,
      );
    }
  }
  // Couverture d'une vidéo Facebook, miniature YouTube : même règle, JPEG ou PNG.
  const autres = [
    ...new Set(
      cibles.flatMap((c) =>
        [
          c.options?.facebook?.couverture?.mediaId,
          c.options?.youtube?.miniature?.mediaId,
        ].flatMap((mediaId) => mediaId ?? []),
      ),
    ),
  ];
  const autresImages = autres.length
    ? await tx.media.findMany({
        where: { id: { in: autres }, marqueId, type: "IMAGE" },
        select: { id: true, nom: true, mime: true },
      })
    : [];
  for (const mediaId of autres) {
    const image = autresImages.find((m) => m.id === mediaId);
    if (!image) {
      throw new ErreurMetier(
        "L'image choisie comme couverture ou miniature n'est pas une image de la médiathèque de ce client. Choisis-en une autre.",
      );
    }
    if (!["image/jpeg", "image/png"].includes(image.mime.toLowerCase())) {
      throw new ErreurMetier(
        `L'image « ${image.nom} », choisie comme couverture ou miniature, doit être un JPEG ou un PNG.`,
      );
    }
  }
  const avecNomDeCouverture = (
    options: OptionsCible | null,
  ): OptionsCible | null => {
    const nomDe = (mediaId: string) =>
      autresImages.find((m) => m.id === mediaId)?.nom;
    if (options?.facebook?.couverture) {
      const { mediaId } = options.facebook.couverture;
      return {
        ...options,
        facebook: {
          ...options.facebook,
          couverture: { mediaId, nom: nomDe(mediaId) },
        },
      };
    }
    if (options?.youtube?.miniature) {
      const { mediaId } = options.youtube.miniature;
      return {
        ...options,
        youtube: {
          ...options.youtube,
          miniature: { mediaId, nom: nomDe(mediaId) },
        },
      };
    }
    const couverture = options?.instagram?.couverture;
    if (!options || !couverture?.mediaId) return options;
    const nom = images.find((m) => m.id === couverture.mediaId)?.nom;
    return {
      ...options,
      instagram: { ...options.instagram, couverture: { ...couverture, nom } },
    };
  };

  return cibles.map((cible) => {
    const canal = parId.get(cible.canalId);
    if (!canal) {
      throw new ErreurMetier(
        "Un des canaux choisis n'appartient pas à ce client. Recharge la page et choisis les canaux à nouveau.",
      );
    }
    if (!estFormatValide(canal.reseau, cible.format)) {
      throw new ErreurMetier(
        `Le format « ${LIBELLES_FORMAT[cible.format]} » n'existe pas ${RESEAUX[canal.reseau].sur}. Choisis-en un autre.`,
      );
    }
    return {
      canalId: canal.id,
      reseau: canal.reseau,
      format: cible.format,
      texte: cible.texte,
      titre: cible.titre,
      options: avecNomDeCouverture(
        optionsDuReseau(canal.reseau, cible.options),
      ),
    };
  });
}

async function exigerMediasDeLaMarque(
  tx: Tx,
  marqueId: string,
  mediaIds: readonly string[],
) {
  if (mediaIds.length === 0) return;
  const trouves = await tx.media.count({
    where: { id: { in: [...mediaIds] }, marqueId },
  });
  if (trouves !== mediaIds.length) {
    throw new ErreurMetier(
      "Un des médias choisis n'appartient pas à ce client ou n'existe plus. Retire-le et choisis-le à nouveau.",
    );
  }
}

function jsonOptions(
  options: OptionsCible | null,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return options === null ? Prisma.DbNull : (options as Prisma.InputJsonObject);
}

/** Écriture stable d'une valeur (clés triées, champs vides ignorés), pour comparer deux contenus. */
function stable(valeur: unknown): string {
  if (valeur === null || valeur === undefined) return "null";
  if (Array.isArray(valeur)) return `[${valeur.map(stable).join(",")}]`;
  if (typeof valeur === "object") {
    const entrees = Object.entries(valeur as Record<string, unknown>)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([cle, v]) => `${JSON.stringify(cle)}:${stable(v)}`);
    return entrees.length === 0 ? "null" : `{${entrees.join(",")}}`;
  }
  return JSON.stringify(valeur);
}

interface ContenuCible {
  canalId: string;
  format: FormatCible;
  texte: string | null;
  titre: string | null;
  options: OptionsCible | null;
}

/** Champs de contenu qui ont changé entre deux versions (règle 3). */
function champsModifies(
  avant: {
    texte: string;
    premierCommentaire: string | null;
    mediaIds: string[];
    cibles: ContenuCible[];
  },
  apres: {
    texte: string;
    premierCommentaire: string | null;
    mediaIds: string[];
    cibles: ContenuCible[];
  },
): string[] {
  const champs = new Set<string>();
  if (avant.texte !== apres.texte) champs.add("texte");
  if ((avant.premierCommentaire ?? "") !== (apres.premierCommentaire ?? "")) {
    champs.add("premierCommentaire");
  }
  if (avant.mediaIds.join("|") !== apres.mediaIds.join("|"))
    champs.add("medias");

  const avantParCanal = new Map(avant.cibles.map((c) => [c.canalId, c]));
  const apresParCanal = new Map(apres.cibles.map((c) => [c.canalId, c]));
  if (
    avantParCanal.size !== apresParCanal.size ||
    [...avantParCanal.keys()].some((id) => !apresParCanal.has(id))
  ) {
    champs.add("canaux");
  }
  for (const [canalId, a] of avantParCanal) {
    const b = apresParCanal.get(canalId);
    if (!b) continue;
    if (a.format !== b.format) champs.add("format");
    if ((a.texte ?? "") !== (b.texte ?? "")) champs.add("texte");
    if ((a.titre ?? "") !== (b.titre ?? "")) champs.add("titre");
    if (stable(a.options) !== stable(b.options)) champs.add("options");
  }
  return [...champs];
}

/** Remet à neuf les cibles encore en attente (nouvelle date, nouvel essai). */
async function reinitialiserCiblesEnAttente(
  tx: Tx,
  publicationId: string,
): Promise<void> {
  await tx.cible.updateMany({
    where: { publicationId, statut: "EN_ATTENTE" },
    data: {
      tentatives: 0,
      prochaineTentativeLe: null,
      verrouJusqua: null,
      erreur: null,
      erreurCode: null,
    },
  });
}

function validationInitiale(exigee: boolean): EtatValidation {
  return exigee ? "A_ENVOYER" : "NON_REQUISE";
}

/** Lance des notifications sans jamais faire échouer l'action déjà validée. */
async function apresValidation(
  envois: (() => Promise<unknown>)[],
): Promise<void> {
  for (const envoi of envois) {
    try {
      await envoi();
    } catch {
      // Un e-mail qui ne part pas ne doit pas faire échouer l'action.
    }
  }
}

// ───────────────────────── Statut dérivé des cibles ─────────────────────────

/**
 * Statut d'une publication d'après ses cibles (hors cibles annulées) :
 * toutes publiées → PUBLIE ; au moins une publiée et le reste en erreur →
 * PARTIEL ; toutes en erreur → ERREUR ; sinon EN_COURS dès qu'une cible a
 * quitté EN_ATTENTE. Tout en attente : un brouillon ou une publication annulée
 * le reste, les autres (re)deviennent PROGRAMME.
 */
export function statutDepuisCibles(
  actuel: StatutPublication,
  statuts: readonly StatutCible[],
): StatutPublication {
  const actives = statuts.filter((s) => s !== "ANNULE");
  if (actives.length === 0) return actuel;
  if (actives.every((s) => s === "PUBLIE")) return "PUBLIE";
  if (actives.every((s) => s === "ERREUR")) return "ERREUR";
  if (actives.every((s) => s === "PUBLIE" || s === "ERREUR")) return "PARTIEL";
  if (actives.some((s) => s !== "EN_ATTENTE")) return "EN_COURS";
  return actuel === "BROUILLON" || actuel === "ANNULE" ? actuel : "PROGRAMME";
}

/**
 * Recalcule le statut d'une publication à partir de ses cibles, dans la
 * transaction de l'appelant (moteur, relance, publication manuelle). Écrit
 * l'événement « publiée », « publiée en partie » ou « échec » quand le statut
 * y arrive.
 */
export async function recalculerStatut(
  tx: Tx,
  publicationId: string,
): Promise<Publication> {
  const publication = await tx.publication.findUnique({
    where: { id: publicationId },
    include: { cibles: { select: { statut: true, publieLe: true } } },
  });
  if (!publication) throw new ErreurMetier("Cette publication n'existe plus.");
  const { cibles, ...actuelle } = publication;

  const nouveau = statutDepuisCibles(
    actuelle.statut,
    cibles.map((c) => c.statut),
  );
  if (nouveau === actuelle.statut) return actuelle;

  let publieLe: Date | null = null;
  if (nouveau === "PUBLIE" || nouveau === "PARTIEL") {
    const instants = cibles
      .map((c) => c.publieLe?.getTime())
      .filter((t): t is number => typeof t === "number");
    publieLe =
      instants.length > 0 ? new Date(Math.max(...instants)) : new Date();
  }

  const aJour = await tx.publication.update({
    where: { id: publicationId },
    data: { statut: nouveau, publieLe },
  });

  const action: ActionEvenement | null =
    nouveau === "PUBLIE"
      ? "publication.publiee"
      : nouveau === "PARTIEL"
        ? "publication.partielle"
        : nouveau === "ERREUR"
          ? "publication.erreur"
          : null;
  if (action) {
    await journaliser(tx, null, action, {
      publicationId,
      marqueId: aJour.marqueId,
    });
  }
  return aJour;
}

// ───────────────────────── Créer, modifier ─────────────────────────

/** Crée un brouillon. Règle 1 : la validation dépend de la marque (ou du choix fait à la création). */
export async function creerPublication(
  acteur: Acteur,
  donnees: SaisieCreationPublication,
): Promise<Publication> {
  const d = valider(SchemaCreationPublication, donnees);
  const marque = await exigerAccesMarque(acteur, d.marqueId, "ecriture");
  if (marque.archive) {
    throw new ErreurMetier(
      "Ce client est archivé : restaure-le avant d'y créer une publication.",
    );
  }

  return transaction(async (tx) => {
    const cibles = await preparerCibles(tx, marque.id, d.cibles);
    await exigerMediasDeLaMarque(tx, marque.id, d.mediaIds);
    const quand = d.heureLocale
      ? dateDepuisHeure(d.heureLocale, marque.fuseau)
      : null;

    const publication = await tx.publication.create({
      data: {
        marqueId: marque.id,
        titre: d.titre,
        texte: d.texte,
        dateProgrammee: quand?.date ?? null,
        heureLocale: quand?.heureLocale ?? null,
        fuseau: marque.fuseau,
        statut: "BROUILLON",
        validation: validationInitiale(
          d.validationRequise ?? marque.validationRequise,
        ),
        premierCommentaire: d.premierCommentaire,
        creeParId: acteur.type === "utilisateur" ? acteur.id : null,
        cibles: {
          create: cibles.map((c) => ({
            canalId: c.canalId,
            format: c.format,
            texte: c.texte,
            titre: c.titre,
            options: jsonOptions(c.options),
          })),
        },
        medias: {
          create: d.mediaIds.map((mediaId, position) => ({
            mediaId,
            position,
          })),
        },
      },
    });
    await journaliser(tx, acteur, "publication.creee", {
      publicationId: publication.id,
      marqueId: marque.id,
    });
    return publication;
  });
}

/**
 * Modifie une publication encore modifiable (brouillon ou programmée, aucune
 * cible partie). Un champ absent n'est pas touché.
 *
 * Règle 3 : si le contenu change (texte, médias, canaux, format, titre ou
 * options d'un canal, premier commentaire) alors que la validation est
 * APPROUVEE ou EN_ATTENTE, elle repart à A_ENVOYER. La date et le libellé
 * interne ne remettent rien à zéro.
 */
export async function modifierPublication(
  acteur: Acteur,
  id: string,
  donnees: SaisieModificationPublication,
): Promise<Publication> {
  const d = valider(SchemaModificationPublication, donnees);
  await exigerAccesPublication(acteur, id, "ecriture");

  return transaction(async (tx) => {
    const publication = await verrouiller(tx, id);
    await exigerModifiable(tx, publication);
    const cible = { publicationId: id, marqueId: publication.marqueId };

    const [ciblesAvant, mediasAvant] = await Promise.all([
      tx.cible.findMany({
        where: { publicationId: id },
        select: {
          canalId: true,
          format: true,
          texte: true,
          titre: true,
          options: true,
        },
      }),
      tx.publicationMedia.findMany({
        where: { publicationId: id },
        orderBy: { position: "asc" },
        select: { mediaId: true },
      }),
    ]);
    const avant = {
      texte: publication.texte,
      premierCommentaire: publication.premierCommentaire,
      mediaIds: mediasAvant.map((m) => m.mediaId),
      cibles: ciblesAvant.map((c) => ({
        ...c,
        options: lireOptions(c.options),
      })),
    };

    const ciblesVoulues =
      d.cibles !== undefined
        ? await preparerCibles(tx, publication.marqueId, d.cibles)
        : null;
    if (d.mediaIds !== undefined) {
      await exigerMediasDeLaMarque(tx, publication.marqueId, d.mediaIds);
    }

    const apres = {
      texte: d.texte ?? avant.texte,
      premierCommentaire:
        d.premierCommentaire !== undefined
          ? d.premierCommentaire
          : avant.premierCommentaire,
      mediaIds: d.mediaIds ?? avant.mediaIds,
      cibles: ciblesVoulues ?? avant.cibles,
    };
    const champs = champsModifies(avant, apres);
    const contenuChange = champs.length > 0;

    const titre = d.titre !== undefined ? d.titre : publication.titre;
    if ((titre ?? "") !== (publication.titre ?? "")) champs.push("libelle");

    // ── Date ──
    let dateProgrammee = publication.dateProgrammee;
    let heureLocale = publication.heureLocale;
    let dateChange = false;
    if (d.heureLocale !== undefined) {
      if (d.heureLocale === null) {
        if (publication.dateProgrammee !== null) {
          if (publication.statut === "PROGRAMME") {
            throw new ErreurMetier(
              "Une publication programmée garde sa date. Remets-la en brouillon pour la retirer.",
            );
          }
          dateProgrammee = null;
          heureLocale = null;
          dateChange = true;
        }
      } else {
        const quand = dateDepuisHeure(d.heureLocale, publication.fuseau);
        if (quand.date.getTime() !== publication.dateProgrammee?.getTime()) {
          if (publication.statut === "PROGRAMME" && estPassee(quand.date)) {
            throw new ErreurMetier(HEURE_PASSEE);
          }
          dateProgrammee = quand.date;
          heureLocale = quand.heureLocale;
          dateChange = true;
        }
      }
    }

    // ── Validation ──
    let validation = publication.validation;
    const remiseAZero =
      contenuChange &&
      (validation === "APPROUVEE" || validation === "EN_ATTENTE");
    if (remiseAZero) validation = "A_ENVOYER";
    let choixValidation: "requise" | "non_requise" | null = null;
    if (d.validationRequise === true && validation === "NON_REQUISE") {
      validation = "A_ENVOYER";
      choixValidation = "requise";
    } else if (
      d.validationRequise === false &&
      validation !== "NON_REQUISE" &&
      validation !== "APPROUVEE"
    ) {
      await exigerDroitDeRemettre(acteur, publication, tx);
      validation = "NON_REQUISE";
      choixValidation = "non_requise";
    }
    const validationChange = validation !== publication.validation;

    if (
      !contenuChange &&
      !dateChange &&
      !validationChange &&
      champs.length === 0
    ) {
      return publication;
    }

    // ── Écritures ──
    if (ciblesVoulues) {
      await tx.cible.deleteMany({
        where: {
          publicationId: id,
          canalId: { notIn: ciblesVoulues.map((c) => c.canalId) },
        },
      });
      for (const c of ciblesVoulues) {
        const contenu = {
          format: c.format,
          texte: c.texte,
          titre: c.titre,
          options: jsonOptions(c.options),
        };
        await tx.cible.upsert({
          where: {
            publicationId_canalId: { publicationId: id, canalId: c.canalId },
          },
          create: { publicationId: id, canalId: c.canalId, ...contenu },
          update: contenu,
        });
      }
    }
    if (d.mediaIds !== undefined && champs.includes("medias")) {
      await tx.publicationMedia.deleteMany({ where: { publicationId: id } });
      await tx.publicationMedia.createMany({
        data: d.mediaIds.map((mediaId, position) => ({
          publicationId: id,
          mediaId,
          position,
        })),
      });
    }

    await tx.publication.update({
      where: { id },
      data: {
        titre,
        texte: apres.texte,
        premierCommentaire: apres.premierCommentaire,
        dateProgrammee,
        heureLocale,
        validation,
        ...(validationChange
          ? { validationEnvoyeeLe: null, valideeLe: null, valideeParNom: null }
          : {}),
        // Nouvelle date : une nouvelle alerte de retard redevient possible.
        ...(dateChange ? { alerteRetardEnvoyeeLe: null } : {}),
      },
    });
    if (dateChange) await reinitialiserCiblesEnAttente(tx, id);

    // ── Historique ──
    if (champs.length > 0) {
      await journaliser(tx, acteur, "publication.modifiee", cible, { champs });
    }
    if (dateChange) {
      await journaliser(tx, acteur, "publication.replanifiee", cible, {
        avant: publication.heureLocale,
        apres: heureLocale,
      });
    }
    if (remiseAZero) {
      await journaliser(tx, acteur, "validation.remise_a_zero", cible, {
        avant: publication.validation,
      });
    }
    if (choixValidation) {
      await journaliser(
        tx,
        acteur,
        choixValidation === "requise"
          ? "validation.requise"
          : "validation.non_requise",
        cible,
      );
    }

    const aJour = await tx.publication.findUniqueOrThrow({ where: { id } });
    // Une publication programmée doit rester publiable.
    if (aJour.statut === "PROGRAMME") await exigerControles(tx, aJour);
    return aJour;
  });
}

// ───────────────────────── Programmer, replanifier, annuler ─────────────────────────

/** Passe un brouillon en « programmée » : date à venir et contrôles sans point bloquant. */
export async function programmer(
  acteur: Acteur,
  id: string,
): Promise<Publication> {
  await exigerAccesPublication(acteur, id, "ecriture");
  return transaction(async (tx) => {
    const publication = await verrouiller(tx, id);
    if (publication.statut === "PROGRAMME") {
      throw new ErreurMetier(
        publication.validation === "EN_ATTENTE"
          ? "Cette publication est déjà programmée, mais elle attend la validation du client : elle ne partira qu'une fois approuvée. Pour la publier sans attendre, ouvre-la et retire la validation."
          : publication.validation === "MODIFS_DEMANDEES"
            ? "Cette publication est déjà programmée, mais le client a demandé une modification : elle ne partira qu'une fois corrigée et approuvée."
            : "Cette publication est déjà programmée.",
      );
    }
    if (publication.statut !== "BROUILLON") {
      throw new ErreurMetier(
        raisonNonModifiable(publication.statut, true) ??
          "Cette publication ne peut pas être programmée.",
      );
    }
    if (!publication.dateProgrammee) {
      throw new ErreurMetier(
        "Choisis une date et une heure avant de programmer.",
      );
    }
    if (estPassee(publication.dateProgrammee))
      throw new ErreurMetier(HEURE_PASSEE);
    await exigerControles(tx, publication);

    await reinitialiserCiblesEnAttente(tx, id);
    const aJour = await tx.publication.update({
      where: { id },
      data: {
        statut: "PROGRAMME",
        alerteRetardEnvoyeeLe: null,
        alerteErreurEnvoyeeLe: null,
      },
    });
    await journaliser(tx, acteur, "publication.programmee", {
      publicationId: id,
      marqueId: aJour.marqueId,
    });
    return aJour;
  });
}

/**
 * Remet en brouillon une publication programmée, ou restaure une publication
 * annulée dont rien n'est parti (aucun envoi tenté, même en échec). Une validation en attente est retirée (le
 * client ne voit pas les brouillons) : il faudra la renvoyer.
 */
export async function remettreEnBrouillon(
  acteur: Acteur,
  id: string,
): Promise<Publication> {
  await exigerAccesPublication(acteur, id, "ecriture");
  return transaction(async (tx) => {
    const publication = await verrouiller(tx, id);
    if (publication.statut === "BROUILLON") {
      throw new ErreurMetier("Cette publication est déjà un brouillon.");
    }
    if (publication.statut !== "PROGRAMME" && publication.statut !== "ANNULE") {
      throw new ErreurMetier(
        "Cette publication est déjà partie vers les réseaux : elle ne peut pas redevenir un brouillon. Duplique-la pour repartir de son contenu.",
      );
    }
    if (await envoiDejaTente(tx, id)) {
      throw new ErreurMetier(
        publication.statut === "ANNULE"
          ? "Un envoi avait déjà été tenté avant l'annulation de cette publication : elle ne peut pas redevenir un brouillon. Duplique-la pour repartir de son contenu."
          : "Une partie de cette publication est déjà partie : elle ne peut pas redevenir un brouillon. Duplique-la pour repartir de son contenu.",
      );
    }

    await tx.cible.updateMany({
      where: { publicationId: id },
      data: {
        statut: "EN_ATTENTE",
        tentatives: 0,
        prochaineTentativeLe: null,
        verrouJusqua: null,
        erreur: null,
        erreurCode: null,
      },
    });
    const validationRetiree = publication.validation === "EN_ATTENTE";
    const aJour = await tx.publication.update({
      where: { id },
      data: {
        statut: "BROUILLON",
        ...(validationRetiree
          ? { validation: "A_ENVOYER", validationEnvoyeeLe: null }
          : {}),
        alerteRetardEnvoyeeLe: null,
      },
    });
    await journaliser(
      tx,
      acteur,
      "publication.remise_en_brouillon",
      { publicationId: id, marqueId: aJour.marqueId },
      { depuis: publication.statut, validationRetiree },
    );
    return aJour;
  });
}

/**
 * Change la date d'une publication qui n'est pas encore partie. Refuse une
 * heure passée. La validation n'est pas remise à zéro (règle 3).
 */
export async function replanifier(
  acteur: Acteur,
  id: string,
  heureLocale: string,
): Promise<Publication> {
  const heure = valider(SchemaHeureLocale, heureLocale);
  await exigerAccesPublication(acteur, id, "ecriture");
  return transaction(async (tx) => {
    const publication = await verrouiller(tx, id);
    await exigerModifiable(tx, publication);

    const quand = dateDepuisHeure(heure, publication.fuseau);
    if (estPassee(quand.date)) throw new ErreurMetier(HEURE_PASSEE);
    if (quand.date.getTime() === publication.dateProgrammee?.getTime())
      return publication;

    await reinitialiserCiblesEnAttente(tx, id);
    const aJour = await tx.publication.update({
      where: { id },
      data: {
        dateProgrammee: quand.date,
        heureLocale: quand.heureLocale,
        alerteRetardEnvoyeeLe: null,
      },
    });
    await journaliser(
      tx,
      acteur,
      "publication.replanifiee",
      { publicationId: id, marqueId: aJour.marqueId },
      { avant: publication.heureLocale, apres: quand.heureLocale },
    );
    return aJour;
  });
}

/** Statuts de cible qu'une annulation peut encore arrêter : rien n'est en vol. */
const CIBLES_ANNULABLES: StatutCible[] = [
  "EN_ATTENTE",
  "A_PUBLIER_MANUELLEMENT",
  "ERREUR",
];

/**
 * Retire chez un fournisseur un envoi déjà remis mais pas encore en ligne.
 * Par défaut : `annulerEnvoiDistant` du moteur (lib/moteur). Les tests en
 * passent un autre, pour ne jamais appeler un vrai service.
 */
export type RetraitDistant = (
  cibleId: string,
) => Promise<{ ok: boolean; raison?: string }>;

export interface DependancesAnnulation {
  retirerEnvoi?: RetraitDistant;
}

/** Chargé à la demande : le moteur importe lui-même ce fichier (`recalculerStatut`). */
const retraitParLeMoteur: RetraitDistant = async (cibleId) => {
  const { annulerEnvoiDistant } = await import("@planner/lib/moteur");
  return annulerEnvoiDistant(cibleId);
};

/**
 * Avant d'annuler : les envois que le moteur a déjà remis à un fournisseur
 * (cible ENVOYE, avec sa référence là-bas) sont retirés chez lui, et un envoi
 * en attente d'un nouvel essai est arrêté. Chaque cible retirée passe à
 * ANNULE (c'est le moteur qui l'écrit, dans sa propre transaction).
 *
 * Aucun appel réseau n'a lieu dans une transaction : cette fonction tourne
 * avant celle d'`annuler`. Si un retrait échoue, la cible n'est PAS marquée
 * annulée et l'annulation s'arrête là, avec un message qui dit quoi vérifier.
 */
async function retirerEnvoisRemis(
  publicationId: string,
  retirer: RetraitDistant,
): Promise<void> {
  const cibles = await prisma.cible.findMany({
    where: {
      publicationId,
      OR: [
        { statut: "ENVOYE", idExterne: { not: null } },
        // Entre deux essais : rien n'est chez le fournisseur, mais le moteur y reviendrait.
        {
          statut: "PREPARATION",
          verrouJusqua: null,
          prochaineTentativeLe: { not: null },
        },
      ],
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      statut: true,
      fournisseur: true,
      canal: { select: { libelle: true, reseau: true, fournisseur: true } },
    },
  });

  for (const cible of cibles) {
    const fournisseur = cible.fournisseur ?? cible.canal.fournisseur;
    // Un fournisseur qui ne sait pas retirer : l'envoi reste « en vol », comme avant.
    if (
      cible.statut === "ENVOYE" &&
      !FOURNISSEURS_AVEC_RETRAIT.includes(fournisseur)
    )
      continue;

    let retrait: { ok: boolean; raison?: string };
    try {
      retrait = await retirer(cible.id);
    } catch (erreur) {
      console.error("[workflow.annuler] retrait d'un envoi interrompu", erreur);
      retrait = { ok: false };
    }
    if (retrait.ok) continue;

    const canal = `${cible.canal.libelle} (${RESEAUX[cible.canal.reseau].libelle})`;
    const apres = await prisma.cible.findUnique({
      where: { id: cible.id },
      select: { statut: true },
    });
    if (apres?.statut === "PUBLIE") {
      throw new ErreurMetier(
        `${canal} : cet envoi est déjà en ligne, il n'a pas pu être retiré. La publication n'a donc pas été annulée. Si elle ne devait pas paraître, supprime-la directement sur le réseau ; rouvre ensuite la publication pour arrêter ce qui reste.`,
      );
    }
    const raison =
      retrait.raison ??
      "Le retrait de l'envoi n'a pas abouti. Réessaie dans un instant.";
    throw new ErreurMetier(
      `La publication n'est pas annulée : l'envoi vers ${canal} n'a pas pu être retiré. ${raison} Tant que ce n'est pas fait, elle peut encore partir : vérifie directement sur le réseau.`,
    );
  }
}

/**
 * Annule une publication : les cibles qui ne sont pas parties (en attente, à
 * publier à la main, en échec) passent à ANNULE. Un envoi déjà remis à un
 * fournisseur mais pas encore en ligne est d'abord retiré chez lui (voir
 * `retirerEnvoisRemis`) ; si ce retrait échoue, rien n'est annulé. Si tout est
 * arrêté, la publication devient ANNULE ; si une partie est déjà en ligne ou
 * en cours d'envoi, son statut est recalculé d'après ce qui reste.
 */
export async function annuler(
  acteur: Acteur,
  id: string,
  dependances: DependancesAnnulation = {},
): Promise<Publication> {
  const lue = await exigerAccesPublication(acteur, id, "ecriture");
  // Rien n'est retiré chez un fournisseur pour une publication qu'on ne peut plus annuler.
  if (lue.statut !== "ANNULE" && lue.statut !== "PUBLIE") {
    // Une vidéo déjà programmée chez TikTok : la fenêtre l'y supprime, puis cette annulation est refaite.
    const { demanderRetraitTiktok } = await import("@planner/lib/poste/retrait");
    await demanderRetraitTiktok(acteur, id);
    await retirerEnvoisRemis(
      id,
      dependances.retirerEnvoi ?? retraitParLeMoteur,
    );
  }
  return transaction(async (tx) => {
    const publication = await verrouiller(tx, id);
    if (publication.statut === "ANNULE") {
      throw new ErreurMetier("Cette publication est déjà annulée.");
    }
    if (publication.statut === "PUBLIE") {
      throw new ErreurMetier(
        "Cette publication est déjà en ligne : elle ne peut plus être annulée ici. Supprime-la directement sur le réseau si besoin.",
      );
    }
    const statuts = await statutsDesCibles(tx, id);
    const annulables = statuts.filter((s) =>
      CIBLES_ANNULABLES.includes(s),
    ).length;
    const restantes = statuts.filter(
      (s) => s !== "ANNULE" && !CIBLES_ANNULABLES.includes(s),
    ).length;
    if (annulables === 0 && restantes > 0) {
      throw new ErreurMetier(
        "Il n'y a plus rien à annuler : l'envoi vers les réseaux est déjà en cours ou terminé.",
      );
    }

    await tx.cible.updateMany({
      where: { publicationId: id, statut: { in: CIBLES_ANNULABLES } },
      data: {
        statut: "ANNULE",
        prochaineTentativeLe: null,
        verrouJusqua: null,
      },
    });

    let aJour: Publication;
    if (restantes === 0) {
      aJour = await tx.publication.update({
        where: { id },
        data: { statut: "ANNULE" },
      });
    } else {
      aJour = await recalculerStatut(tx, id);
    }
    await journaliser(
      tx,
      acteur,
      "publication.annulee",
      { publicationId: id, marqueId: aJour.marqueId },
      { ciblesAnnulees: annulables, ciblesDejaParties: restantes },
    );
    return aJour;
  });
}

/**
 * Supprime définitivement une publication dont rien n'est parti (brouillon,
 * programmée, annulée avant envoi). Dès qu'un envoi a été tenté (même en
 * échec, même annulé depuis), on garde la trace : il faut l'annuler, pas la
 * supprimer.
 */
export async function supprimerPublication(
  acteur: Acteur,
  id: string,
): Promise<Publication> {
  await exigerAccesPublication(acteur, id, "ecriture");
  return transaction(async (tx) => {
    const publication = await verrouiller(tx, id);
    const partie =
      !["BROUILLON", "PROGRAMME", "ANNULE"].includes(publication.statut) ||
      (await envoiDejaTente(tx, id));
    if (partie) {
      throw new ErreurMetier(
        "Cette publication est déjà partie vers les réseaux : elle ne peut pas être supprimée, pour en garder la trace.",
      );
    }
    await tx.publication.delete({ where: { id } });
    await effacerRetour(tx, id);
    // L'historique de la publication disparaît avec elle : la trace reste sur le client.
    await journaliser(
      tx,
      acteur,
      "publication.supprimee",
      { publicationId: null, marqueId: publication.marqueId },
      {
        publicationId: id,
        nom: nomPublication(publication),
        statut: publication.statut,
      },
    );
    return publication;
  });
}

// ───────────────────────── Validation ─────────────────────────

/**
 * Envoie une ou plusieurs publications en validation (tout ou rien). Un
 * brouillon daté est programmé au passage : le client ne voit que les
 * publications programmées. Refuse une publication qui a des contrôles
 * bloquants. Les contacts du client sont prévenus par e-mail.
 */
export async function envoyerEnValidation(
  acteur: Acteur,
  ids: string[],
): Promise<Publication[]> {
  const liste = [...new Set(valider(SchemaListeIdentifiants, ids))];
  for (const id of liste) await exigerAccesPublication(acteur, id, "ecriture");
  const plusieurs = liste.length > 1;

  const publications = await transaction(async (tx) => {
    // Verrous pris dans un ordre stable : deux envois groupés lancés en même
    // temps ne peuvent pas s'attendre l'un l'autre.
    const verrouillees = new Map<string, Publication>();
    for (const id of [...liste].sort())
      verrouillees.set(id, await verrouiller(tx, id));

    const resultat: Publication[] = [];
    for (const id of liste) {
      const publication = verrouillees.get(id);
      if (!publication) continue;
      const nom = plusieurs ? `« ${nomPublication(publication)} » : ` : "";
      const dire = (message: string) =>
        nom
          ? `${nom}${message.charAt(0).toLowerCase()}${message.slice(1)}`
          : message;
      const cible = { publicationId: id, marqueId: publication.marqueId };

      if (
        publication.statut !== "BROUILLON" &&
        publication.statut !== "PROGRAMME"
      ) {
        throw new ErreurMetier(
          dire(
            raisonNonModifiable(publication.statut, true) ??
              "Cette publication ne peut pas être envoyée en validation.",
          ),
        );
      }
      if (
        contenuVerrouille(
          (await statutsDesCibles(tx, id)).map((statut) => ({ statut })),
        )
      ) {
        throw new ErreurMetier(
          dire(
            "L'envoi de cette publication a commencé : elle ne peut plus être envoyée en validation.",
          ),
        );
      }
      await exigerDroitDeRemettre(acteur, publication, tx);
      if (publication.validation === "EN_ATTENTE") {
        throw new ErreurMetier(
          dire("Cette publication attend déjà la validation du client."),
        );
      }
      if (publication.validation === "APPROUVEE") {
        throw new ErreurMetier(dire("Cette publication est déjà approuvée."));
      }
      if (!publication.dateProgrammee) {
        throw new ErreurMetier(
          dire("Choisis une date et une heure avant d'envoyer en validation."),
        );
      }
      const aProgrammer = publication.statut === "BROUILLON";
      if (aProgrammer && estPassee(publication.dateProgrammee)) {
        throw new ErreurMetier(dire(HEURE_PASSEE));
      }
      await exigerControles(tx, publication, plusieurs);

      const maintenant = new Date();
      if (aProgrammer) await reinitialiserCiblesEnAttente(tx, id);
      const aJour = await tx.publication.update({
        where: { id },
        data: {
          statut: "PROGRAMME",
          validation: "EN_ATTENTE",
          validationEnvoyeeLe: maintenant,
          valideeLe: null,
          valideeParNom: null,
        },
      });
      if (aProgrammer)
        await journaliser(tx, acteur, "publication.programmee", cible);
      await journaliser(tx, acteur, "validation.envoyee", cible, {
        depuis: publication.validation,
      });
      resultat.push(aJour);
    }
    return resultat;
  });

  const parMarque = new Map<string, Publication[]>();
  for (const p of publications) {
    parMarque.set(p.marqueId, [...(parMarque.get(p.marqueId) ?? []), p]);
  }
  await apresValidation(
    [...parMarque.entries()].map(
      ([marqueId, lot]) =>
        () =>
          notifierAValider(marqueId, lot),
    ),
  );
  return publications;
}

/**
 * Approuve une publication.
 *
 * - Client ou lien de partage (droit VALIDATION) : la publication doit être en
 *   attente de validation.
 * - Équipe : approbation « en interne » (règle 5), quand le client a donné son
 *   accord autrement. Possible tant que la publication n'est pas déjà
 *   approuvée ; tracée avec le nom de la personne.
 */
export async function approuver(
  acteur: Acteur,
  id: string,
  options: { interne?: boolean } = {},
): Promise<Publication> {
  await exigerAccesPublication(acteur, id, "validation");
  const interne = estEquipe(acteur);
  if (options.interne && !interne) {
    throw new ErreurAcces(
      "interdit",
      "L'approbation en interne est réservée à l'équipe.",
    );
  }

  const publication = await transaction(async (tx) => {
    const actuelle = await verrouiller(tx, id);
    exigerToujoursVisible(acteur, actuelle);
    if (actuelle.statut !== "BROUILLON" && actuelle.statut !== "PROGRAMME") {
      throw new ErreurMetier(
        actuelle.statut === "ANNULE"
          ? "Cette publication a été annulée : elle n'attend plus de validation."
          : "Cette publication est déjà partie : elle n'attend plus de validation.",
      );
    }
    await exigerDroitDeRemettre(acteur, actuelle, tx);
    if (actuelle.validation === "APPROUVEE") {
      throw new ErreurMetier("Cette publication est déjà approuvée.");
    }
    if (actuelle.validation === "NON_REQUISE") {
      throw new ErreurMetier("Cette publication n'a pas besoin de validation.");
    }
    if (!interne && actuelle.validation !== "EN_ATTENTE") {
      throw new ErreurMetier(
        actuelle.validation === "MODIFS_DEMANDEES"
          ? "Une modification a été demandée pour cette publication : elle sera de nouveau proposée à la validation une fois corrigée."
          : "Cette publication n'attend pas de validation pour le moment.",
      );
    }

    const aJour = await tx.publication.update({
      where: { id },
      data: {
        validation: "APPROUVEE",
        valideeLe: new Date(),
        valideeParNom: interne
          ? `${acteur.nom} (accord du client reçu)`
          : acteur.nom,
      },
    });
    await journaliser(
      tx,
      acteur,
      interne ? "validation.approuvee_interne" : "validation.approuvee",
      { publicationId: id, marqueId: aJour.marqueId },
      { depuis: actuelle.validation },
    );
    return aJour;
  });

  await apresValidation([
    () =>
      notifierApprouvee(id, {
        approbateur: acteur.nom,
        interne,
        saufUserId: acteur.type === "utilisateur" ? acteur.id : null,
      }),
  ]);
  return publication;
}

/** Délai minimum entre l'envoi en validation et un accord automatique. */
const DELAI_MINIMUM_TACITE_MS = 24 * 3_600_000;

/**
 * Accord d'office des publications restées sans réponse, pour les clients qui
 * l'ont choisi (Marque.validationTaciteHeures). Appelé à chaque passage du
 * moteur, avant les envois. Une publication est approuvée quand :
 * - elle est programmée et attend toujours l'avis du client (EN_ATTENTE :
 *   jamais une publication pour laquelle il a demandé une modification) ;
 * - sa date tombe dans les N heures choisies pour ce client ;
 * - elle a été envoyée en validation il y a au moins 24 h, pour que le client
 *   ait toujours eu le temps de répondre.
 * Rend le nombre de publications approuvées.
 */
export async function approuverSansReponse(maintenant: Date = new Date()): Promise<number> {
  const candidates = await prisma.publication.findMany({
    where: {
      statut: "PROGRAMME",
      validation: "EN_ATTENTE",
      dateProgrammee: { not: null, lte: new Date(maintenant.getTime() + 72 * 3_600_000) },
      validationEnvoyeeLe: { not: null, lte: new Date(maintenant.getTime() - DELAI_MINIMUM_TACITE_MS) },
      marque: { validationTaciteHeures: { not: null }, archive: false },
    },
    select: {
      id: true,
      dateProgrammee: true,
      marque: { select: { validationTaciteHeures: true } },
    },
    take: 200,
  });
  const dues = candidates.filter((p) => {
    const heures = p.marque.validationTaciteHeures;
    if (heures === null || !p.dateProgrammee) return false;
    return p.dateProgrammee.getTime() - heures * 3_600_000 <= maintenant.getTime();
  });

  let approuvees = 0;
  for (const { id } of dues) {
    try {
      const fait = await transaction(async (tx) => {
        const actuelle = await verrouiller(tx, id);
        // Revérifié sous verrou : l'équipe ou le client a pu agir entre-temps.
        if (actuelle.statut !== "PROGRAMME" || actuelle.validation !== "EN_ATTENTE") return false;
        await tx.publication.update({
          where: { id },
          data: { validation: "APPROUVEE", valideeLe: maintenant, valideeParNom: "Sans réponse du client" },
        });
        await journaliser(tx, null, "validation.approuvee_tacite", { publicationId: id, marqueId: actuelle.marqueId });
        return true;
      });
      if (!fait) continue;
      approuvees += 1;
      await apresValidation([
        () => notifierApprouvee(id, { approbateur: "Sans réponse du client", interne: false, saufUserId: null }),
      ]);
    } catch (erreur) {
      console.error("[validation.tacite]", id, erreur);
    }
  }
  return approuvees;
}

/** Articles traités par passage. */
const LIMITE_ARTICLES = 20;

/**
 * Un article de blog que personne n'a validé part tout seul dix jours après sa
 * date prévue, chez tous les clients (contrat, section 106). Appelé à chaque
 * passage du moteur, avant les envois. Deux cas :
 * - programmé, sans accord (à envoyer, ou en attente du client) ;
 * - brouillon d'une ligne du plan du blog, que l'équipe n'a pas relu.
 * Restent où ils sont : l'article pour lequel une modification est demandée
 * (section 100), celui qu'une personne a remis en brouillon ou annulé, et celui
 * qui a encore un point bloquant (« À valider » continue de le montrer).
 * Rend le nombre d'articles mis en route.
 */
export async function publierArticlesSansValidation(maintenant: Date = new Date(), marqueIds?: readonly string[]): Promise<number> {
  const candidates = await prisma.publication.findMany({
    where: {
      statut: { in: ["PROGRAMME", "BROUILLON"] },
      validation: { not: "MODIFS_DEMANDEES" },
      NOT: { statut: "PROGRAMME", validation: { in: ["NON_REQUISE", "APPROUVEE"] } },
      dateProgrammee: { not: null, lte: limiteSansValidation(maintenant) },
      marque: { archive: false },
      ...(marqueIds ? { marqueId: { in: [...marqueIds] } } : {}),
      cibles: { some: { format: "ARTICLE", statut: "EN_ATTENTE" }, every: { OR: [{ format: "ARTICLE" }, { statut: "ANNULE" }] } },
    },
    orderBy: { dateProgrammee: "asc" },
    select: { id: true, marqueId: true, statut: true },
    take: 200,
  });
  if (candidates.length === 0) return 0;

  const brouillons = candidates.filter((p) => p.statut === "BROUILLON");
  const [plans, retires] = await Promise.all([
    prisma.reglage.findMany({ where: { cle: { in: [...new Set(brouillons.map((p) => `plan-site:${p.marqueId}`))] } }, select: { valeur: true } }),
    prisma.evenement.findMany({ where: { publicationId: { in: brouillons.map((p) => p.id) }, action: "publication.remise_en_brouillon" }, select: { publicationId: true } }),
  ]);
  const mainsMises = new Set(retires.map((e) => e.publicationId));
  const dues = candidates.filter((p) => p.statut === "PROGRAMME" || (!mainsMises.has(p.id) && plans.some((r) => r.valeur.includes(`"${p.id}"`))));

  let parties = 0;
  for (const { id, statut } of dues) {
    if (parties >= LIMITE_ARTICLES) break;
    try {
      const fait = await transaction(async (tx) => {
        const actuelle = await verrouiller(tx, id);
        // Revérifié sous verrou : l'équipe ou le client a pu agir entre-temps.
        if (actuelle.statut !== statut || actuelle.validation === "MODIFS_DEMANDEES") return false;
        if (statut === "PROGRAMME" && (actuelle.validation === "NON_REQUISE" || actuelle.validation === "APPROUVEE")) return false;
        if (!actuelle.dateProgrammee || actuelle.dateProgrammee > limiteSansValidation(maintenant)) return false;
        if ((await controlesEnBase(tx, id)).bloquants.length > 0) return false;
        // Les contrôles laissent passer un article sans corps s'il a un résumé : ici, il doit être écrit.
        const articles = await tx.cible.findMany({ where: { publicationId: id, statut: "EN_ATTENTE" }, select: { titre: true, options: true } });
        if (articles.some((c) => !c.titre?.trim() || !lireOptions(c.options)?.siteWeb?.corps?.trim())) return false;
        await reinitialiserCiblesEnAttente(tx, id);
        await tx.publication.update({
          where: { id },
          data: {
            statut: "PROGRAMME",
            validation: "APPROUVEE",
            valideeLe: maintenant,
            valideeParNom: SANS_VALIDATION,
            // Le calendrier montre le jour où il sort vraiment.
            dateProgrammee: maintenant,
            heureLocale: utcVersLocal(maintenant, actuelle.fuseau),
            alerteErreurEnvoyeeLe: null,
          },
        });
        await journaliser(tx, null, "validation.article_sans_reponse", { publicationId: id, marqueId: actuelle.marqueId }, { prevueLe: actuelle.dateProgrammee.toISOString() });
        return true;
      });
      if (fait) parties += 1;
    } catch (erreur) {
      console.error("[articles.sans_validation]", id, erreur);
    }
  }
  return parties;
}

/**
 * Demande une modification (règle 4 : le commentaire est obligatoire). Le
 * commentaire est enregistré, visible du client et de l'équipe, et l'auteur de
 * la publication est prévenu. Possible tant que la publication n'est pas
 * partie, qu'elle soit en attente ou déjà approuvée.
 */
export async function demanderModifications(
  acteur: Acteur,
  id: string,
  texte: string,
): Promise<Publication> {
  await exigerAccesPublication(acteur, id, "validation");
  const lu = SchemaTexteCommentaire.safeParse(texte);
  if (!lu.success) {
    throw new ErreurMetier(
      typeof texte === "string" && texte.trim() === ""
        ? "Un commentaire est nécessaire pour demander une modification : il dit quoi changer."
        : messageDeValidation(lu.error),
    );
  }
  const commentaire = lu.data;

  const publication = await transaction(async (tx) => {
    const actuelle = await verrouiller(tx, id);
    exigerToujoursVisible(acteur, actuelle);
    if (actuelle.statut !== "BROUILLON" && actuelle.statut !== "PROGRAMME") {
      throw new ErreurMetier(
        actuelle.statut === "ANNULE"
          ? "Cette publication a été annulée : il n'y a plus rien à modifier."
          : "Cette publication est déjà partie : il est trop tard pour demander une modification.",
      );
    }
    if (
      actuelle.validation !== "EN_ATTENTE" &&
      actuelle.validation !== "APPROUVEE"
    ) {
      throw new ErreurMetier(
        actuelle.validation === "MODIFS_DEMANDEES"
          ? "Une modification est déjà demandée pour cette publication. Un commentaire suffit pour ajouter une précision."
          : "Cette publication n'est pas en validation pour le moment.",
      );
    }
    if (
      contenuVerrouille(
        (await statutsDesCibles(tx, id)).map((statut) => ({ statut })),
      )
    ) {
      throw new ErreurMetier(
        "Cette publication est déjà partie : il est trop tard pour demander une modification.",
      );
    }

    await tx.commentaire.create({
      data: {
        publicationId: id,
        ...auteurCommentaire(acteur),
        texte: commentaire,
        interne: false,
      },
    });
    if (!estEquipe(acteur)) await ouvrirRetour(tx, id, { auteurNom: acteur.nom, texte: commentaire }, true);
    const aJour = await tx.publication.update({
      where: { id },
      data: {
        validation: "MODIFS_DEMANDEES",
        valideeLe: null,
        valideeParNom: null,
      },
    });
    await journaliser(
      tx,
      acteur,
      "validation.modifs_demandees",
      { publicationId: id, marqueId: aJour.marqueId },
      { depuis: actuelle.validation },
    );
    return aJour;
  });

  await apresValidation([
    () =>
      notifierModifsDemandees(id, {
        demandeur: acteur.nom,
        commentaire,
        saufUserId: acteur.type === "utilisateur" ? acteur.id : null,
      }),
  ]);
  return publication;
}

function auteurCommentaire(acteur: Acteur): {
  auteurId: string | null;
  auteurNom: string;
} {
  return {
    auteurId: acteur.type === "utilisateur" ? acteur.id : null,
    auteurNom: acteur.nom,
  };
}

/**
 * Ajoute un commentaire. `interne` = note visible de l'équipe seulement :
 * réservée à l'équipe (un client ou un lien de partage ne peut jamais en
 * écrire). Un accès en lecture suffit pour commenter.
 *
 * Un message du client ouvre un retour à traiter et prévient l'équipe ; une
 * réponse de l'équipe prévient les contacts du client qui ont écrit ici
 * (contrat, section 40). Un retour du client arrête aussi la publication
 * jusqu'à la validation de l'agence (section 100).
 */
export async function ajouterCommentaire(
  acteur: Acteur,
  id: string,
  texte: string,
  interne: boolean,
): Promise<Publication> {
  await exigerAccesPublication(acteur, id, "lecture");
  if (interne && !estEquipe(acteur)) {
    throw new ErreurAcces(
      "interdit",
      "Les notes internes sont réservées à l'équipe.",
    );
  }
  const commentaire = valider(SchemaTexteCommentaire, texte);
  const duClient = !estEquipe(acteur);

  const publication = await transaction(async (tx) => {
    let publication = await verrouiller(tx, id);
    exigerToujoursVisible(acteur, publication);
    await tx.commentaire.create({
      data: {
        publicationId: id,
        ...auteurCommentaire(acteur),
        texte: commentaire,
        interne: interne === true,
      },
    });
    if (duClient) {
      await ouvrirRetour(tx, id, { auteurNom: acteur.nom, texte: commentaire });
      // EN_ATTENTE compris : sans cela, l'accord d'office la ferait partir malgré le retour.
      const partante = publication.statut === "PROGRAMME" && ["NON_REQUISE", "APPROUVEE", "EN_ATTENTE"].includes(publication.validation);
      if (
        partante &&
        !contenuVerrouille((await statutsDesCibles(tx, id)).map((statut) => ({ statut })))
      ) {
        const depuis = publication.validation;
        publication = await tx.publication.update({
          where: { id },
          data: { validation: "MODIFS_DEMANDEES", valideeLe: null, valideeParNom: null },
        });
        await journaliser(tx, acteur, "validation.modifs_demandees", { publicationId: id, marqueId: publication.marqueId }, { depuis });
      }
    }
    await journaliser(
      tx,
      acteur,
      interne ? "commentaire.interne_ajoute" : "commentaire.ajoute",
      { publicationId: id, marqueId: publication.marqueId },
    );
    return publication;
  });

  if (duClient) {
    await apresValidation([() => prevenirRetours([id])]);
  } else if (!interne && visibleParClient(publication)) {
    await apresValidation([() => notifierReponseAuClient(id, commentaire)]);
  }
  return publication;
}

// ───────────────────────── Dupliquer ─────────────────────────

/**
 * Copie une publication en brouillon, dans la même marque ou dans une autre.
 *
 * Vers une autre marque : chaque cible est reportée sur un canal actif du même
 * réseau de la marque de destination (dans l'ordre des canaux) ; s'il n'y en a
 * pas, la cible est écartée. Les médias appartiennent à une marque : ils ne
 * sont pas emportés ailleurs.
 */
export async function dupliquer(
  acteur: Acteur,
  id: string,
  options: SaisieDuplication = {},
): Promise<Publication> {
  const o = valider(SchemaDuplication, options);
  const source = await exigerAccesPublication(acteur, id, "ecriture");
  const marque = await exigerAccesMarque(
    acteur,
    o.marqueId ?? source.marqueId,
    "ecriture",
  );
  if (marque.archive) {
    throw new ErreurMetier(
      "Ce client est archivé : restaure-le avant d'y copier une publication.",
    );
  }
  const memeMarque = marque.id === source.marqueId;

  return transaction(async (tx) => {
    const origine = await tx.publication.findUnique({
      where: { id },
      include: {
        cibles: {
          orderBy: [{ canal: { ordre: "asc" } }, { createdAt: "asc" }],
          include: { canal: { select: { reseau: true, actif: true } } },
        },
        medias: { orderBy: { position: "asc" }, select: { mediaId: true } },
      },
    });
    if (!origine) throw new ErreurMetier("Cette publication n'existe plus.");

    // Canaux de destination disponibles, par réseau, dans l'ordre d'affichage.
    const libres = new Map<Reseau, Pick<Canal, "id">[]>();
    if (!memeMarque) {
      const canaux = await tx.canal.findMany({
        where: { marqueId: marque.id, actif: true },
        orderBy: [{ ordre: "asc" }, { createdAt: "asc" }],
        select: { id: true, reseau: true },
      });
      for (const canal of canaux) {
        libres.set(canal.reseau, [
          ...(libres.get(canal.reseau) ?? []),
          { id: canal.id },
        ]);
      }
    }

    const cibles: Prisma.CibleCreateWithoutPublicationInput[] = [];
    let ecartees = 0;
    for (const c of origine.cibles) {
      let canalId: string | null = null;
      if (memeMarque) {
        canalId = c.canal.actif ? c.canalId : null;
      } else {
        canalId = libres.get(c.canal.reseau)?.shift()?.id ?? null;
      }
      if (!canalId) {
        ecartees += 1;
        continue;
      }
      cibles.push({
        canal: { connect: { id: canalId } },
        format: c.format,
        texte: c.texte,
        titre: c.titre,
        options:
          c.options === null
            ? Prisma.DbNull
            : memeMarque
              ? (c.options as Prisma.InputJsonValue)
              : (optionsPourAutreClient(
                  lireOptions(c.options),
                ) as Prisma.InputJsonValue),
      });
    }

    const quand = o.heureLocale
      ? dateDepuisHeure(o.heureLocale, marque.fuseau)
      : null;
    const mediaIds = memeMarque ? origine.medias.map((m) => m.mediaId) : [];

    const copie = await tx.publication.create({
      data: {
        marqueId: marque.id,
        titre: origine.titre ? `${origine.titre} (copie)`.slice(0, 200) : null,
        texte: origine.texte,
        dateProgrammee: quand?.date ?? null,
        heureLocale: quand?.heureLocale ?? null,
        fuseau: marque.fuseau,
        statut: "BROUILLON",
        validation: validationInitiale(marque.validationRequise),
        premierCommentaire: origine.premierCommentaire,
        creeParId: acteur.type === "utilisateur" ? acteur.id : null,
        cibles: { create: cibles },
        medias: {
          create: mediaIds.map((mediaId, position) => ({ mediaId, position })),
        },
      },
    });
    await journaliser(
      tx,
      acteur,
      "publication.dupliquee",
      { publicationId: copie.id, marqueId: marque.id },
      {
        sourceId: origine.id,
        versAutreMarque: !memeMarque,
        ciblesReprises: cibles.length,
        ciblesEcartees: ecartees,
        mediasRepris: mediaIds.length,
        mediasLaisses: memeMarque ? 0 : origine.medias.length,
      },
    );
    return copie;
  });
}

// ───────────────────────── Cibles : publication manuelle, relance ─────────────────────────

async function exigerAccesCible(
  acteur: Acteur,
  cibleId: string,
): Promise<string> {
  const cible = cibleId
    ? await prisma.cible.findUnique({
        where: { id: cibleId },
        select: { publicationId: true },
      })
    : null;
  if (!cible) {
    throw new ErreurAcces(
      "introuvable",
      "Cet envoi est introuvable ou n'est pas accessible avec ce compte.",
    );
  }
  await exigerAccesPublication(acteur, cible.publicationId, "ecriture");
  return cible.publicationId;
}

/**
 * Publication manuelle : une personne a publié à la main et le confirme.
 * Possible seulement pour une cible « à publier à la main ».
 */
export async function marquerPublieeManuellement(
  acteur: Acteur,
  cibleId: string,
  urlPublique?: string | null,
): Promise<Publication> {
  const url = valider(SchemaUrlPublique, urlPublique ?? null);
  const publicationId = await exigerAccesCible(acteur, cibleId);

  return transaction(async (tx) => {
    const publication = await verrouiller(tx, publicationId);
    const cible = await tx.cible.findUnique({
      where: { id: cibleId },
      include: { canal: { select: { reseau: true, libelle: true } } },
    });
    if (!cible) throw new ErreurMetier("Cet envoi n'existe plus.");
    if (cible.statut !== "A_PUBLIER_MANUELLEMENT") {
      throw new ErreurMetier(
        cible.statut === "PUBLIE"
          ? "Cet envoi est déjà marqué comme publié."
          : "Cet envoi n'attend pas de publication à la main.",
      );
    }
    const maintenant = new Date();
    await tx.cible.update({
      where: { id: cibleId },
      data: {
        statut: "PUBLIE",
        publieLe: maintenant,
        urlPublique: url ?? cible.urlPublique,
        erreur: null,
        erreurCode: null,
        prochaineTentativeLe: null,
        verrouJusqua: null,
      },
    });
    await journaliser(
      tx,
      acteur,
      "cible.publiee_manuellement",
      { publicationId, marqueId: publication.marqueId },
      { cibleId, reseau: cible.canal.reseau, canal: cible.canal.libelle },
    );
    return recalculerStatut(tx, publicationId);
  });
}

/**
 * Relance une cible en échec : elle repart de zéro (tentatives remises à 0,
 * statut EN_ATTENTE) et le moteur la reprendra à son prochain passage. La
 * publication redevient PROGRAMME ou EN_COURS selon ses autres cibles.
 */
export async function relancerCible(
  acteur: Acteur,
  cibleId: string,
): Promise<Publication> {
  const publicationId = await exigerAccesCible(acteur, cibleId);

  return transaction(async (tx) => {
    const publication = await verrouiller(tx, publicationId);
    const cible = await tx.cible.findUnique({
      where: { id: cibleId },
      include: { canal: { select: { reseau: true, libelle: true } } },
    });
    if (!cible) throw new ErreurMetier("Cet envoi n'existe plus.");
    if (cible.statut !== "ERREUR") {
      throw new ErreurMetier("Seul un envoi en échec peut être relancé.");
    }
    if (publication.statut === "ANNULE" || publication.statut === "BROUILLON") {
      throw new ErreurMetier(
        "Cette publication n'est plus programmée : il n'y a rien à relancer.",
      );
    }

    // Les travaux de fenêtre déjà terminés de cet envoi sont rangés sous un rang négatif : sans cela,
    // le nouvel envoi (rang 0) retomberait sur l'ancien travail en échec au lieu d'en créer un neuf.
    const anciens = await tx.travailPoste.findMany({
      where: { cibleId },
      select: { id: true, tentative: true, statut: true },
      orderBy: { createdAt: "asc" },
    });
    if (anciens.some((t) => t.statut === "EN_ATTENTE" || t.statut === "EN_COURS")) {
      throw new ErreurMetier("Cet envoi est encore en cours dans la fenêtre : attends qu'il se termine avant de le relancer.");
    }
    let rangLibre = Math.min(0, ...anciens.map((t) => t.tentative)) - 1;
    for (const ancien of anciens) {
      if (ancien.tentative < 0) continue;
      await tx.travailPoste.update({ where: { id: ancien.id }, data: { tentative: rangLibre } });
      rangLibre -= 1;
    }
    // Même règle pour les envois YouTube terminés de cet envoi.
    const envoisYoutube = await tx.envoiYoutube.findMany({ where: { cibleId }, select: { id: true, tentative: true, statut: true } });
    let rangYoutube = Math.min(0, ...envoisYoutube.map((e) => e.tentative)) - 1;
    for (const envoi of envoisYoutube) {
      if (envoi.tentative < 0 || envoi.statut === "EN_COURS") continue;
      await tx.envoiYoutube.update({ where: { id: envoi.id }, data: { tentative: rangYoutube } });
      rangYoutube -= 1;
    }

    await tx.cible.update({
      where: { id: cibleId },
      data: {
        statut: "EN_ATTENTE",
        tentatives: 0,
        prochaineTentativeLe: null,
        verrouJusqua: null,
        erreur: null,
        erreurCode: null,
        idExterne: null,
        urlPublique: null,
        envoyeLe: null,
        publieLe: null,
      },
    });
    // Un nouvel échec devra de nouveau alerter l'équipe.
    await tx.publication.update({
      where: { id: publicationId },
      data: { alerteErreurEnvoyeeLe: null },
    });
    await journaliser(
      tx,
      acteur,
      "cible.relancee",
      { publicationId, marqueId: publication.marqueId },
      {
        cibleId,
        reseau: cible.canal.reseau,
        canal: cible.canal.libelle,
        erreurCode: cible.erreurCode,
      },
    );
    return recalculerStatut(tx, publicationId);
  });
}
