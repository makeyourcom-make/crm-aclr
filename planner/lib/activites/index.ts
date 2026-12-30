/**
 * Suivi des activités des comptes (contrat, section 25) : qui a commenté, qui
 * s'est abonné, et les gestes faits en retour (aimer un commentaire, y répondre,
 * s'abonner en retour).
 *
 * Tout passe par la fenêtre connectée du compte, sur le poste (travail
 * `SUIVRE_ACTIVITE`), en deux temps :
 *   - « lire » : une ou deux fois par jour, le poste relève les commentaires et
 *     les nouveaux abonnés ; ils sont rangés ici (`Activite`) et les règles du
 *     compte posent les gestes à faire ;
 *   - « agir » : le poste fait les gestes en attente, un par un, à un rythme lent.
 *
 * Limites convenues avec le propriétaire (11 décembre 2026) : pas de marche en
 * continu, un ou deux passages par jour ; les gestes ne viennent que des règles
 * du compte ou d'une demande d'une personne ; un plafond par jour et par compte ;
 * devant un contrôle du réseau, arrêt, et aucun nouveau geste avant six heures ;
 * un geste manqué n'est jamais refait tout seul.
 */
import { createHash } from "node:crypto";

import { Prisma, type Activite, type Canal, type Reseau } from "@myc/planner-prisma";
import { z } from "zod";

import {
  AIME_RECOMMANDATION,
  aimeHorsFenetre,
  etoilesAvis,
  FAMILLES_ACTIVITE,
  RECOMMANDATION_FACEBOOK,
  recommandationFacebook,
  JOURS_ABONNE_A_LA_MAIN,
  suiviEnRetourImpossible,
  suiviHorsFenetre,
  HEURES_PASSAGE,
  lireSuivi,
  reponseMax,
  reponsePour,
  RESEAUX_SUIVIS,
  SchemaSuiviActivite,
  texteAvis,
  type ActiviteVue,
  type CompteSuivi,
  type FamilleActivite,
  type SuiviActivite,
} from "@planner/lib/activites/regles";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { commentairesInstagram, commentairesPage, aimerMeta, JOURS_RELEVES_META, recommandationsPage, repondreMeta } from "@planner/lib/activites/meta";
import { commentairesChaine, repondreYoutube } from "@planner/lib/activites/youtube";
import { localVersUtc } from "@planner/lib/dates";
import { demanderLectureAvis, derniereLectureAvis } from "@planner/lib/fiches-google/avis";
import { FORME_FICHE } from "@planner/lib/fiches-google/chrome";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { ErreurMeta } from "@planner/lib/meta/api";
import { lireConnexionMeta } from "@planner/lib/meta/connexion";
import { ErreurConnexionYoutube, jetonAccesDuCanal, lireConnexion as lireConnexionYoutube } from "@planner/lib/youtube/connexion";
import { ErreurYoutube } from "@planner/lib/youtube/api";
import { exigerAccesMarque, whereMarques, type Acteur } from "@planner/lib/permissions";
import { modePublicationActif } from "@planner/lib/reglages";
import { cleDuJour } from "@planner/lib/statistiques/calcul";

/** Gestes confiés au poste en un seul passage, au plus. */
export const GESTES_PAR_PASSAGE = 25;
/** Après un passage en échec (contrôle du réseau, panne) : aucun geste pendant ce délai. */
export const PAUSE_APRES_ECHEC_HEURES = 6;
/** Un passage que le poste n'a pas pris dans ce délai est abandonné. */
export const PASSAGE_PERIME_HEURES = 24;
/** Lectures demandées à la main, par compte et par jour. */
export const LECTURES_A_LA_MAIN_PAR_JOUR = 4;

const PLUS_AIME = "Le « J'aime » posé par le Planner n'apparaît pas sur le réseau : il n'a pas été gardé, ou il a été retiré.";
const PLUS_SUIVI = "L'abonnement en retour posé par le Planner n'apparaît pas sur le réseau : il n'a pas été gardé, ou il a été retiré.";
const ESSAI_A_BLANC = "Essai à blanc : le geste a été trouvé dans la fenêtre, rien n'a été cliqué.";

type CanalSuivi = Pick<Canal, "actif" | "fournisseur" | "reseau" | "sousType" | "statutConnexion" | "sessionId"> & {
  /** Fiche Google : l'identifiant de la fiche reliée (section 61). */
  identifiantExterne?: string | null;
  /** L'accord rangé : pour une chaîne YouTube, il dit si les commentaires sont accordés. */
  configChiffree?: string | null;
  /** La fenêtre du compte : à joindre pour un compte publié par un autre moteur (Meta), dont seul l'état de la fenêtre compte ici. */
  session?: { statut: Canal["statutConnexion"] } | null;
};

/**
 * Un compte Instagram ou Facebook publié par Meta et sans fenêtre connectée : ses commentaires
 * passent par Meta, depuis le serveur (section 51). Avec une fenêtre connectée, c'est elle qui lit.
 */
export function parMeta(canal: Pick<CanalSuivi, "fournisseur" | "reseau" | "session">): boolean {
  if (canal.fournisseur === "YOUTUBE" && canal.reseau === "YOUTUBE") return true;
  return canal.fournisseur === "META" && (canal.reseau === "INSTAGRAM" || canal.reseau === "FACEBOOK") && canal.session?.statut !== "CONNECTE";
}

/** Pourquoi un passage ne peut pas se faire sur ce compte (`null` : il peut). */
export function motifSansPassage(canal: CanalSuivi): string | null {
  if (!RESEAUX_SUIVIS.includes(canal.reseau)) return "Le suivi des activités n'est pas encore écrit pour ce réseau.";
  if (!canal.actif) return "Ce compte est désactivé.";
  if (canal.reseau === "GBP") {
    // Les avis passent par l'extension Chrome, comme les posts (section 61).
    return canal.fournisseur === "NAVIGATEUR" && FORME_FICHE.test(canal.identifiantExterne ?? "")
      ? null
      : "Cette fiche n'est pas reliée à sa fiche Google : choisis-la dans l'onglet « Canaux » (extension Chrome).";
  }
  if (canal.reseau === "YOUTUBE") {
    if (canal.fournisseur !== "YOUTUBE" || canal.statutConnexion !== "CONNECTE") return "Cette chaîne n'est pas connectée à YouTube.";
    if (canal.configChiffree !== undefined && !lireConnexionYoutube(canal.configChiffree)?.commentaires) {
      return "Pour suivre ses commentaires, redonne l'accord Google de cette chaîne (page « Connexions », carte YouTube, bouton « Renouveler l'accord ») en cochant toutes les cases.";
    }
    return null;
  }
  if (parMeta(canal)) return canal.statutConnexion === "CONNECTE" ? null : "L'accord Meta de ce compte est à redonner.";
  if (!canal.sessionId) return "Ce compte n'est pas relié à une fenêtre connectée.";
  // Un compte publié par un autre moteur (Meta) peut avoir sa fenêtre : c'est alors l'état de la fenêtre qui compte.
  const etat = canal.fournisseur === "NAVIGATEUR" ? canal.statutConnexion : canal.session?.statut;
  if (etat !== "CONNECTE") return "La fenêtre de ce compte est à reconnecter.";
  return null;
}

function debutDuJour(maintenant: Date): Date {
  return localVersUtc(`${cleDuJour(maintenant)}T00:00`, FUSEAU_PAR_DEFAUT);
}

/** Le dernier créneau de lecture déjà passé (aujourd'hui, sinon le dernier d'hier). */
export function dernierCreneau(passagesParJour: 1 | 2, maintenant: Date): Date {
  const heures = HEURES_PASSAGE[passagesParJour];
  const jours = [cleDuJour(maintenant), cleDuJour(new Date(maintenant.getTime() - 86_400_000))];
  const creneaux = jours
    .flatMap((jour) => heures.map((heure) => localVersUtc(`${jour}T${heure}`, FUSEAU_PAR_DEFAUT)))
    .filter((creneau) => creneau.getTime() <= maintenant.getTime())
    .sort((a, b) => b.getTime() - a.getTime());
  return creneaux[0] ?? new Date(maintenant.getTime() - 86_400_000);
}

/**
 * Ce qui désigne la publication dans la clé d'un commentaire : le numéro du commentaire quand
 * l'adresse le porte (Facebook change l'adresse d'une même publication d'un jour à l'autre),
 * sinon le début de la publication.
 */
function repereDePublication(publication: string): string {
  const numero = /[?&]comment_id=([0-9]+)/.exec(publication)?.[1];
  return numero ? `commentaire:${numero}` : publication.slice(0, 80);
}

function cle(...morceaux: string[]): string {
  return createHash("sha256").update(morceaux.join("\u0001")).digest("hex").slice(0, 40);
}

const MODE_LIRE = { path: ["mode"], equals: "lire" } satisfies Prisma.TravailPosteWhereInput["charge"];

type CanalPourTravail = Pick<Canal, "id" | "libelle" | "identifiantExterne" | "urlPublique" | "sousType" | "sessionId" | "aBlanc">;

async function mettreEnFile(canal: CanalPourTravail, charge: Record<string, unknown>, aBlanc: boolean, maintenant: Date) {
  if (!canal.sessionId) return null;
  return prisma.travailPoste.create({
    data: {
      type: "SUIVRE_ACTIVITE",
      sessionId: canal.sessionId,
      canalId: canal.id,
      aBlanc,
      charge: {
        canalId: canal.id,
        compte: { libelle: canal.libelle, identifiant: canal.identifiantExterne, url: canal.urlPublique, sousType: canal.sousType },
        ...charge,
      } as Prisma.InputJsonValue,
      createdAt: maintenant,
    },
    select: { id: true },
  });
}

/** Gestes en attente : demandés, pas encore faits, et pas arrêtés par un incident. */
const EN_ATTENTE: Prisma.ActiviteWhereInput = {
  incident: null,
  OR: [
    { aAimer: true, aimeLe: null },
    { reponse: { not: null }, reponduLe: null },
    { aSuivre: true, suiviLe: null },
  ],
};

async function gestesFaitsAujourdhui(canalId: string, maintenant: Date): Promise<number> {
  const depuis = debutDuJour(maintenant);
  const [aimes, reponses, suivis] = await Promise.all([
    prisma.activite.count({ where: { canalId, demandePar: { not: null }, aimeLe: { gte: depuis } } }),
    prisma.activite.count({ where: { canalId, reponduLe: { gte: depuis } } }),
    prisma.activite.count({ where: { canalId, demandePar: { not: null }, suiviLe: { gte: depuis } } }),
  ]);
  return aimes + reponses + suivis;
}

export interface ResumeSuivi {
  lectures: number;
  gestes: number;
}

/**
 * Appelé chaque minute par le moteur : met en file les lectures dues (créneaux du
 * jour) et les gestes en attente. Un seul travail de suivi à la fois par compte.
 */
export async function planifierSuivis(maintenant: Date = new Date()): Promise<ResumeSuivi> {
  await prisma.travailPoste.updateMany({
    where: {
      type: "SUIVRE_ACTIVITE",
      statut: "EN_ATTENTE",
      createdAt: { lt: new Date(maintenant.getTime() - PASSAGE_PERIME_HEURES * 3_600_000) },
    },
    data: { statut: "ECHEC", termineLe: maintenant, issue: "erreur", message: "Le poste n'a pas pris ce passage dans la journée : il est abandonné." },
  });

  const canaux = await prisma.canal.findMany({
    where: {
      actif: true,
      sessionId: { not: null },
      // Les avis des fiches Google ne passent pas par le poste (section 61).
      reseau: { in: RESEAUX_SUIVIS.filter((r) => r !== "GBP") },
      marque: { archive: false },
      AND: [
        // La fenêtre du compte est connectée (pour un compte publié par Meta, c'est l'état de sa fenêtre qui compte).
        { OR: [{ fournisseur: "NAVIGATEUR", statutConnexion: "CONNECTE" }, { fournisseur: { not: "NAVIGATEUR" }, session: { statut: "CONNECTE" } }] },
      ],
    },
    select: {
      id: true,
      libelle: true,
      identifiantExterne: true,
      urlPublique: true,
      sousType: true,
      sessionId: true,
      aBlanc: true,
      reseau: true,
      suiviActivite: true,
    },
  });

  const resume: ResumeSuivi = { lectures: 0, gestes: 0 };
  for (const canal of canaux) {
    const occupe = await prisma.travailPoste.count({
      where: { type: "SUIVRE_ACTIVITE", canalId: canal.id, statut: { in: ["EN_ATTENTE", "EN_COURS"] } },
    });
    if (occupe > 0) continue;
    const suivi = lireSuivi(canal.suiviActivite);

    if (suivi.actif) {
      const creneau = dernierCreneau(suivi.passagesParJour, maintenant);
      const dejaLu = await prisma.travailPoste.count({
        where: { type: "SUIVRE_ACTIVITE", canalId: canal.id, charge: MODE_LIRE, createdAt: { gte: creneau } },
      });
      if (dejaLu === 0) {
        // Une lecture ne clique sur rien : elle est toujours « à blanc ».
        await mettreEnFile(canal, { mode: "lire" }, true, maintenant);
        resume.lectures += 1;
        continue;
      }
    }

    if (await mettreGestesEnFile(canal, suivi, maintenant)) resume.gestes += 1;
  }

  // Comptes suivis par Meta : lecture et gestes faits ici même, sans le poste.
  const parMetaCanaux = await prisma.canal.findMany({
    where: {
      actif: true,
      statutConnexion: "CONNECTE",
      marque: { archive: false },
      OR: [
        { fournisseur: "META", reseau: { in: ["INSTAGRAM", "FACEBOOK"] }, NOT: { session: { statut: "CONNECTE" } } },
        { fournisseur: "YOUTUBE", reseau: "YOUTUBE" },
      ],
    },
    select: { id: true, reseau: true, configChiffree: true, suiviActivite: true, aBlanc: true },
  });
  for (const canal of parMetaCanaux) {
    const suivi = lireSuivi(canal.suiviActivite);
    try {
      if (suivi.actif) {
        const lu = await prisma.reglage.findUnique({ where: { cle: CLE_LECTURE_META + canal.id } });
        if (!lu || new Date(lu.valeur).getTime() < dernierCreneau(suivi.passagesParJour, maintenant).getTime()) {
          await releverParMeta(canal, maintenant);
          resume.lectures += 1;
        }
      }
      if (await gestesParMeta(canal, suivi, maintenant)) resume.gestes += 1;
    } catch {
      // Meta indisponible : le prochain passage du moteur réessaie la lecture ; un geste manqué porte son incident.
    }
  }
  return resume;
}

// ───────────────────────── Comptes suivis par Meta ─────────────────────────

const CLE_LECTURE_META = "suivi-meta:";

type CanalMeta = Pick<Canal, "id" | "reseau" | "configChiffree" | "suiviActivite"> & { aBlanc?: boolean };

/** Relève les commentaires d'un compte suivi par Meta et les range comme un passage de la fenêtre. */
export async function releverParMeta(canal: CanalMeta, maintenant: Date): Promise<number> {
  const depuis = new Date(maintenant.getTime() - JOURS_RELEVES_META * 86_400_000);
  let lus;
  if (canal.reseau === "YOUTUBE") {
    const chaine = lireConnexionYoutube(canal.configChiffree);
    if (!chaine?.commentaires) throw new ErreurMetier("Les commentaires de cette chaîne ne sont pas accordés : redonne l'accord Google.");
    const { jeton } = await jetonAccesDuCanal(canal.id);
    lus = await commentairesChaine(jeton, chaine.chaineId, depuis);
  } else {
    const connexion = lireConnexionMeta(canal.configChiffree);
    if (!connexion) throw new ErreurMetier("L'accord Meta de ce compte est à redonner.");
    lus =
      canal.reseau === "INSTAGRAM"
        ? connexion.instagram
          ? await commentairesInstagram(connexion.instagram, connexion.jeton, depuis)
          : []
        : [...(await commentairesPage(connexion.pageId, connexion.jeton, depuis)), ...(await recommandationsDeLaPage(connexion.pageId, connexion.jeton))];
  }
  const suivi = lireSuivi(canal.suiviActivite);
  const premierPassage = (await prisma.activite.count({ where: { canalId: canal.id } })) === 0;
  const regles = suivi.actif && !premierPassage;
  const dejaLues = await prisma.activite.findMany({ where: { canalId: canal.id, idExterne: { in: lus.map((c) => c.id) } }, select: { id: true, idExterne: true, auteur: true } });
  const connues = new Set(dejaLues.map((a) => a.idExterne));
  // Meta donne le nom une fois l'accès accordé : on le remet sur ce qui a été relevé sans lui.
  for (const a of dejaLues.filter((x) => x.auteur === "Quelqu'un")) {
    const nom = lus.find((c) => c.id === a.idExterne)?.auteur;
    if (nom && nom !== "Quelqu'un") await prisma.activite.update({ where: { id: a.id }, data: { auteur: nom } });
  }
  let rang = 0;
  for (const c of lus.filter((l) => !connues.has(l.id)).reverse()) {
    const reponse = regles && !c.dejaRepondu ? reponsePour(c.texte, suivi.reponses, canal.reseau) : null;
    const aAimer = regles && !c.dejaRepondu && suivi.aimerCommentaires && canal.reseau === "FACEBOOK" && !recommandationFacebook(c.publication);
    await prisma.activite.create({
      data: {
        canalId: canal.id,
        type: "COMMENTAIRE",
        cle: cle("M", c.id),
        idExterne: c.id,
        auteur: c.auteur,
        auteurUrl: c.auteurUrl,
        texte: c.texte,
        publication: c.publication,
        vueLe: new Date(maintenant.getTime() + rang++),
        revueLe: maintenant,
        aAimer,
        reponse,
        // Déjà répondu à la main : plus rien à faire.
        reponduLe: c.dejaRepondu ? maintenant : null,
        demandePar: aAimer || reponse ? "regle" : null,
      },
    });
  }
  const valeur = maintenant.toISOString();
  await prisma.reglage.upsert({ where: { cle: CLE_LECTURE_META + canal.id }, create: { cle: CLE_LECTURE_META + canal.id, valeur }, update: { valeur } });
  return rang;
}

/** Les recommandations d'une page (section 63) ; un refus de Meta ne bloque pas la lecture des commentaires. */
async function recommandationsDeLaPage(pageId: string, jeton: string) {
  try {
    return await recommandationsPage(pageId, jeton);
  } catch (erreur) {
    if (erreur instanceof ErreurMeta) {
      console.warn("[activites] recommandations Facebook non lues", erreur.message);
      return [];
    }
    throw erreur;
  }
}

/** Envoie les gestes en attente d'un compte suivi par Meta. Un geste manqué n'est jamais refait tout seul. */
async function gestesParMeta(canal: CanalMeta, suivi: SuiviActivite, maintenant: Date): Promise<boolean> {
  const reste = suivi.gestesParJour - (await gestesFaitsAujourdhui(canal.id, maintenant));
  if (reste <= 0) return false;
  const attente = await prisma.activite.findMany({
    where: { canalId: canal.id, type: "COMMENTAIRE", idExterne: { not: null }, ...EN_ATTENTE },
    orderBy: { vueLe: "asc" },
    take: Math.min(reste, GESTES_PAR_PASSAGE),
  });
  if (attente.length === 0) return false;
  const youtube = canal.reseau === "YOUTUBE";
  const connexion = youtube ? null : lireConnexionMeta(canal.configChiffree);
  if (!youtube && !connexion) return false;
  const reseau = canal.reseau === "INSTAGRAM" ? "INSTAGRAM" : "FACEBOOK";
  // Comme pour une publication : hors du mode réel, ou sur un compte « à blanc », rien ne part.
  const aBlanc = (await modePublicationActif()) !== "reel" || canal.aBlanc === true;
  for (const a of attente) {
    const id = a.idExterne as string;
    const data: Prisma.ActiviteUpdateInput = {};
    try {
      if (a.reponse && !a.reponduLe) {
        if (aBlanc) throw new ErreurMetier("Essai à blanc : la réponse n'a pas été envoyée.");
        if (youtube) await repondreYoutube((await jetonAccesDuCanal(canal.id)).jeton, id, a.reponse);
        else await repondreMeta(reseau, id, a.reponse, connexion!.jeton);
        data.reponduLe = maintenant;
      }
      if (a.aAimer && !a.aimeLe) {
        // Instagram et YouTube ne permettent pas d'aimer un commentaire par leur API : la demande est retirée.
        if (youtube || reseau === "INSTAGRAM") data.aAimer = false;
        else if (!aBlanc) {
          await aimerMeta(id, connexion!.jeton);
          data.aimeLe = maintenant;
          data.aAimer = false;
        }
      }
    } catch (erreur) {
      data.incident =
        erreur instanceof ErreurMeta || erreur instanceof ErreurMetier || erreur instanceof ErreurYoutube || erreur instanceof ErreurConnexionYoutube
          ? erreur.message
          : "Le réseau n'a pas confirmé le geste.";
    }
    await prisma.activite.update({ where: { id: a.id }, data });
  }
  return true;
}

async function mettreGestesEnFile(
  canal: CanalPourTravail & Pick<Canal, "reseau" | "suiviActivite">,
  suivi: SuiviActivite,
  maintenant: Date,
): Promise<boolean> {
  const dernier = await prisma.travailPoste.findFirst({
    where: { type: "SUIVRE_ACTIVITE", canalId: canal.id },
    orderBy: { createdAt: "desc" },
    select: { statut: true, termineLe: true },
  });
  if (
    dernier?.statut === "ECHEC" &&
    dernier.termineLe &&
    maintenant.getTime() - dernier.termineLe.getTime() < PAUSE_APRES_ECHEC_HEURES * 3_600_000
  ) {
    return false;
  }
  const reste = suivi.gestesParJour - (await gestesFaitsAujourdhui(canal.id, maintenant));
  if (reste <= 0) return false;
  const attente = await prisma.activite.findMany({
    where: { canalId: canal.id, ...EN_ATTENTE },
    orderBy: { vueLe: "asc" },
    take: Math.min(reste, GESTES_PAR_PASSAGE),
  });
  if (attente.length === 0) return false;
  const sansAime = Boolean(aimeHorsFenetre(canal.reseau));
  const sansSuivi = Boolean(suiviEnRetourImpossible(canal.reseau, canal.sousType) ?? suiviHorsFenetre(canal.reseau));
  const actions = attente
    .map((a) => ({
      id: a.id,
      type: a.type,
      auteur: a.auteur,
      texte: a.texte ?? "",
      publication: a.publication ?? "",
      ...(a.aAimer && !a.aimeLe && !sansAime ? { aimer: true } : {}),
      ...(a.reponse && !a.reponduLe ? { reponse: a.reponse } : {}),
      ...(a.aSuivre && !a.suiviLe && !sansSuivi ? { suivre: true } : {}),
    }))
    .filter((a) => "aimer" in a || "reponse" in a || "suivre" in a);
  if (actions.length === 0) return false;
  // Comme pour une publication : hors du mode réel, ou sur un compte « à blanc », rien n'est cliqué.
  const aBlanc = (await modePublicationActif()) !== "reel" || canal.aBlanc;
  await mettreEnFile(canal, { mode: "agir", actions }, aBlanc, maintenant);
  return true;
}

// ───────────────────────── Ce que le poste rend ─────────────────────────

const Texte = z.string().max(2_000);
const SchemaLecture = z.object({
  mode: z.literal("lire"),
  commentaires: z
    .array(
      z.object({
        auteur: z.string().min(1).max(120),
        auteurUrl: z.string().max(300).nullish(),
        texte: Texte.nullish(),
        publication: Texte.nullish(),
        dejaAime: z.boolean().optional(),
      }),
    )
    .max(200),
  abonnes: z
    .array(
      z.object({
        auteur: z.string().min(1).max(120),
        auteurUrl: z.string().max(300).nullish(),
        nomAffiche: z.string().max(200).nullish(),
        dejaSuivi: z.boolean().optional(),
      }),
    )
    .max(200),
});
const SchemaGestes = z.object({
  mode: z.literal("agir"),
  aBlanc: z.boolean().optional(),
  faits: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        aime: z.boolean().optional(),
        repondu: z.boolean().optional(),
        suivi: z.boolean().optional(),
        incident: z.string().max(400).optional(),
      }),
    )
    .max(200),
});

/**
 * Range ce qu'un passage de suivi a rendu (appelé à la réception du résultat du poste).
 * Lecture : les activités nouvelles sont créées et les règles du compte posent leurs
 * gestes ; le tout premier passage d'un compte ne pose aucun geste (c'est le point de
 * départ : on ne répond pas à des commentaires vieux de plusieurs semaines).
 */
export async function integrerPassage(travailId: string, maintenant: Date = new Date()): Promise<void> {
  const travail = await prisma.travailPoste.findUnique({
    where: { id: travailId },
    select: { type: true, statut: true, canalId: true, resultat: true },
  });
  if (!travail || travail.type !== "SUIVRE_ACTIVITE" || travail.statut !== "FAIT" || !travail.canalId || !travail.resultat) return;
  const canal = await prisma.canal.findUnique({
    where: { id: travail.canalId },
    select: { id: true, reseau: true, sousType: true, suiviActivite: true },
  });
  if (!canal) return;

  const gestes = SchemaGestes.safeParse(travail.resultat);
  if (gestes.success) {
    for (const fait of gestes.data.faits) {
      const incident = fait.incident ?? (gestes.data.aBlanc && !fait.aime && !fait.repondu && !fait.suivi ? ESSAI_A_BLANC : null);
      await prisma.activite.updateMany({
        where: { id: fait.id, canalId: canal.id },
        data: {
          ...(fait.aime ? { aimeLe: maintenant, aAimer: false } : {}),
          ...(fait.repondu ? { reponduLe: maintenant } : {}),
          ...(fait.suivi ? { suiviLe: maintenant, aSuivre: false } : {}),
          incident,
        },
      });
      // Un abonnement en retour raté ne se rattrape pas : la ligne quitte « À traiter » (demandes d'Arthur, 22 et 30.12).
      if (incident && incident !== ESSAI_A_BLANC) {
        await prisma.activite.updateMany({ where: { id: fait.id, canalId: canal.id, type: "ABONNE" }, data: { classeeLe: maintenant } });
      }
    }
    return;
  }

  const lecture = SchemaLecture.safeParse(travail.resultat);
  if (!lecture.success) return;
  const suivi = lireSuivi(canal.suiviActivite);
  const premierPassage = (await prisma.activite.count({ where: { canalId: canal.id } })) === 0;
  const regles = suivi.actif && !premierPassage;

  const vues = [
    ...lecture.data.commentaires.map((c) => ({
      type: "COMMENTAIRE" as const,
      cle: cle("C", c.auteur, c.texte ?? "", repereDePublication(c.publication ?? "")),
      auteur: c.auteur,
      auteurUrl: c.auteurUrl ?? null,
      texte: c.texte ?? "",
      publication: c.publication ?? null,
      dejaFait: c.dejaAime === true,
      // Instagram ne dit pas, à la lecture, si un commentaire est aimé : sans état, rien n'est corrigé.
      etatConnu: c.dejaAime !== undefined,
    })),
    ...lecture.data.abonnes.map((a) => ({
      type: "ABONNE" as const,
      cle: cle("A", a.auteur),
      auteur: a.auteur,
      auteurUrl: a.auteurUrl ?? null,
      texte: a.nomAffiche ?? null,
      publication: null,
      dejaFait: a.dejaSuivi === true,
      etatConnu: a.dejaSuivi !== undefined,
    })),
  ];
  const connues = new Map(
    (
      await prisma.activite.findMany({
        where: { canalId: canal.id, cle: { in: vues.map((v) => v.cle) } },
        select: { id: true, cle: true, aimeLe: true, suiviLe: true, demandePar: true },
      })
    ).map((a) => [a.cle, a]),
  );

  // Un compte qui ne peut pas s'abonner en retour : ses abonnés déjà listés n'attendent aucun geste.
  if (suiviEnRetourImpossible(canal.reseau, canal.sousType)) {
    await prisma.activite.updateMany({
      where: { canalId: canal.id, type: "ABONNE", classeeLe: null, suiviLe: null },
      data: { classeeLe: maintenant, aSuivre: false },
    });
  }

  if (suiviHorsFenetre(canal.reseau)) {
    await prisma.activite.updateMany({ where: { canalId: canal.id, type: "ABONNE", aSuivre: true }, data: { aSuivre: false } });
    await prisma.activite.updateMany({
      where: { canalId: canal.id, type: "ABONNE", classeeLe: null, suiviLe: null, vueLe: { lt: new Date(maintenant.getTime() - JOURS_ABONNE_A_LA_MAIN * 86_400_000) } },
      data: { classeeLe: maintenant },
    });
  }

  // Du plus ancien au plus récent : `vueLe` garde ainsi l'ordre du réseau.
  const nouvelles = vues.filter((v) => !connues.has(v.cle)).reverse();
  let rang = 0;
  const dejaCreees = new Set<string>();
  for (const vue of nouvelles) {
    if (dejaCreees.has(vue.cle)) continue;
    dejaCreees.add(vue.cle);
    const commentaire = vue.type === "COMMENTAIRE";
    const aAimer = regles && commentaire && suivi.aimerCommentaires && !vue.dejaFait && !aimeHorsFenetre(canal.reseau);
    const reponse = regles && commentaire ? reponsePour(vue.texte, suivi.reponses, canal.reseau) : null;
    const sansSuivi = !commentaire && Boolean(suiviEnRetourImpossible(canal.reseau, canal.sousType));
    const aSuivre = regles && !commentaire && suivi.suivreEnRetour && !vue.dejaFait && !sansSuivi && !suiviHorsFenetre(canal.reseau);
    const instant = new Date(maintenant.getTime() + rang);
    rang += 1;
    await prisma.activite.create({
      data: {
        canalId: canal.id,
        type: vue.type,
        cle: vue.cle,
        auteur: vue.auteur,
        auteurUrl: vue.auteurUrl,
        texte: vue.texte,
        publication: vue.publication,
        vueLe: instant,
        revueLe: maintenant,
        aAimer,
        aimeLe: commentaire && vue.dejaFait ? maintenant : null,
        reponse,
        aSuivre,
        suiviLe: !commentaire && vue.dejaFait ? maintenant : null,
        demandePar: aAimer || reponse || aSuivre ? "regle" : null,
        // Un abonné qu'on ne peut pas suivre en retour n'appelle aucun geste : il est rangé d'emblée.
        classeeLe: sansSuivi ? maintenant : null,
      },
    });
  }
  for (const vue of vues) {
    const connue = connues.get(vue.cle);
    if (!connue) continue;
    const commentaire = vue.type === "COMMENTAIRE";
    await prisma.activite.update({
      where: { id: connue.id },
      data: {
        revueLe: maintenant,
        // Fait à la main sur le réseau entre deux passages : le geste n'est plus à faire.
        ...(commentaire && vue.dejaFait && !connue.aimeLe ? { aimeLe: maintenant, aAimer: false } : {}),
        ...(!commentaire && vue.dejaFait && !connue.suiviLe ? { suiviLe: maintenant, aSuivre: false } : {}),
        // Un geste du Planner que le réseau ne montre plus (ou n'a jamais gardé) : il est dit, et n'est pas refait tout seul. L'abonnement est aussi rangé : TikTok le retire de lui-même, réessayer n'y change rien.
        ...(commentaire && vue.etatConnu && !vue.dejaFait && connue.aimeLe && connue.demandePar ? { aimeLe: null, incident: PLUS_AIME } : {}),
        ...(!commentaire && vue.etatConnu && !vue.dejaFait && connue.suiviLe && connue.demandePar ? { suiviLe: null, incident: PLUS_SUIVI, classeeLe: maintenant } : {}),
      },
    });
  }
}

// ───────────────────────── Ce que les personnes et Claude demandent ─────────────────────────

async function canalAccessible(acteur: Acteur, canalId: string, niveau: "lecture" | "ecriture") {
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, include: { session: { select: { statut: true } } } });
  if (!canal) throw new ErreurAcces("introuvable", "Ce compte est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, niveau);
  return canal;
}

/** Allume, éteint ou règle le suivi d'un compte. */
export async function reglerSuivi(acteur: Acteur, canalId: string, saisie: unknown): Promise<SuiviActivite> {
  const canal = await canalAccessible(acteur, canalId, "ecriture");
  const lu = SchemaSuiviActivite.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier("Ce réglage n'est pas lisible : vérifie les mots et les réponses (une réponse ne peut pas être vide).");
  const suivi: SuiviActivite = {
    ...lu.data,
    reponses: lu.data.reponses.map((r) => ({ mots: r.mots, reponse: r.reponse.slice(0, reponseMax(canal.reseau)) })),
  };
  const sansAime = aimeHorsFenetre(canal.reseau);
  if (sansAime && suivi.aimerCommentaires) throw new ErreurMetier(sansAime);
  const sansSuivi = suiviEnRetourImpossible(canal.reseau, canal.sousType) ?? suiviHorsFenetre(canal.reseau);
  if (sansSuivi && suivi.suivreEnRetour) throw new ErreurMetier(sansSuivi);
  if (suivi.actif) {
    const motif = motifSansPassage(canal);
    if (motif) throw new ErreurMetier(motif);
  }
  await prisma.canal.update({ where: { id: canal.id }, data: { suiviActivite: suivi as Prisma.InputJsonValue } });
  return suivi;
}

/** Demande une lecture tout de suite (« Relever maintenant »). */
export async function demanderPassage(acteur: Acteur, canalId: string, maintenant: Date = new Date()): Promise<{ travailId: string }> {
  const canal = await canalAccessible(acteur, canalId, "ecriture");
  const motif = motifSansPassage(canal);
  if (motif) throw new ErreurMetier(motif);
  if (canal.reseau === "GBP") {
    await demanderLectureAvis(canal.id);
    return { travailId: "" };
  }
  if (parMeta(canal)) {
    await releverParMeta(canal, maintenant);
    return { travailId: "" };
  }
  const occupe = await prisma.travailPoste.findFirst({
    where: { type: "SUIVRE_ACTIVITE", canalId: canal.id, statut: { in: ["EN_ATTENTE", "EN_COURS"] } },
    select: { id: true },
  });
  if (occupe) return { travailId: occupe.id };
  const aujourdhui = await prisma.travailPoste.count({
    where: { type: "SUIVRE_ACTIVITE", canalId: canal.id, charge: MODE_LIRE, createdAt: { gte: debutDuJour(maintenant) } },
  });
  if (aujourdhui >= LECTURES_A_LA_MAIN_PAR_JOUR + 2) {
    throw new ErreurMetier("Ce compte a déjà été relevé plusieurs fois aujourd'hui. Le prochain passage se fera à son heure.");
  }
  const travail = await mettreEnFile(canal, { mode: "lire" }, true, maintenant);
  if (!travail) throw new ErreurMetier("Ce compte n'est pas relié à une fenêtre connectée.");
  return { travailId: travail.id };
}

export const SchemaGeste = z.object({
  aimer: z.boolean().optional(),
  /** Texte de la réponse ; `null` retire une réponse pas encore partie. */
  reponse: z.string().trim().max(2_000).nullable().optional(),
  /** L'équipe et le client valident la même proposition : refuser si l'autre l'a déjà fait. */
  premiere: z.boolean().optional(),
  suivre: z.boolean().optional(),
  /** Ranger l'activité (elle quitte « À traiter »), ou la ressortir. */
  classer: z.boolean().optional(),
  /** Lever l'incident : le geste demandé sera retenté au prochain passage. */
  reessayer: z.boolean().optional(),
});
export type Geste = z.infer<typeof SchemaGeste>;

/** Pose (ou retire) un geste sur une activité : il sera fait au prochain passage du poste. */
export async function demanderGeste(acteur: Acteur, activiteId: string, saisie: Geste, maintenant: Date = new Date()): Promise<ActiviteVue> {
  const activite = await prisma.activite.findUnique({
    where: { id: activiteId },
    include: { canal: { include: { session: { select: { statut: true } } } } },
  });
  if (!activite) throw new ErreurAcces("introuvable", "Cette activité est introuvable.");
  await exigerAccesMarque(acteur, activite.canal.marqueId, "ecriture");
  const geste = SchemaGeste.parse(saisie);
  const commentaire = activite.type === "COMMENTAIRE";
  const data: Prisma.ActiviteUpdateInput = {};

  if (geste.aimer !== undefined) {
    if (!commentaire) throw new ErreurMetier("Seul un commentaire peut être aimé.");
    const sansAime = aimeHorsFenetre(activite.canal.reseau) ?? (recommandationFacebook(activite.publication) ? AIME_RECOMMANDATION : null);
    if (geste.aimer && sansAime) throw new ErreurMetier(sansAime);
    if (!activite.aimeLe) data.aAimer = geste.aimer;
  }
  if (geste.reponse !== undefined) {
    if (!commentaire) throw new ErreurMetier("On ne répond qu'à un commentaire.");
    if (activite.reponduLe) throw new ErreurMetier("Une réponse est déjà partie pour ce commentaire.");
    if (geste.premiere && activite.reponse) throw new ErreurMetier("Une réponse est déjà validée ici. Actualise la page pour la voir.");
    const maximum = reponseMax(activite.canal.reseau);
    if (geste.reponse && geste.reponse.length > maximum) {
      throw new ErreurMetier(`La réponse est trop longue : ${maximum} caractères au plus sur ce réseau.`);
    }
    data.reponse = geste.reponse || null;
  }
  if (geste.suivre !== undefined) {
    if (commentaire) throw new ErreurMetier("L'abonnement en retour vaut pour un nouvel abonné.");
    const sansSuivi = suiviEnRetourImpossible(activite.canal.reseau, activite.canal.sousType) ?? suiviHorsFenetre(activite.canal.reseau);
    if (geste.suivre && sansSuivi) throw new ErreurMetier(sansSuivi);
    if (!activite.suiviLe) data.aSuivre = geste.suivre;
  }
  if (geste.classer !== undefined) data.classeeLe = geste.classer ? maintenant : null;
  if (geste.aimer || geste.reponse || geste.suivre) {
    const motif = motifSansPassage(activite.canal);
    if (motif) throw new ErreurMetier(motif);
    data.demandePar = acteur.nom;
    data.incident = null;
  }
  if (geste.reessayer) {
    data.incident = null;
    data.classeeLe = null;
  }

  return vue(await prisma.activite.update({ where: { id: activite.id }, data }));
}

function vue(a: Activite): ActiviteVue {
  const date = (d: Date | null) => (d ? d.toISOString() : null);
  return {
    id: a.id,
    type: a.type,
    canalId: a.canalId,
    auteur: a.auteur,
    auteurUrl: a.auteurUrl,
    texte: etoilesAvis(a.publication) === null ? a.texte : texteAvis(a.texte),
    publication: a.publication,
    vueLe: a.vueLe.toISOString(),
    aAimer: a.aAimer,
    aimeLe: date(a.aimeLe),
    reponse: a.reponse,
    reponduLe: date(a.reponduLe),
    aSuivre: a.aSuivre,
    suiviLe: date(a.suiviLe),
    demandePar: a.demandePar,
    incident: a.incident,
    classeeLe: date(a.classeeLe),
  };
}

export interface FiltresActivites {
  marqueId?: string | null;
  canalId?: string | null;
  type?: "COMMENTAIRE" | "ABONNE" | null;
  /** « a_traiter » (par défaut) : ni rangées, ni entièrement traitées. « tout » : tout l'historique. */
  vue?: "a_traiter" | "tout";
  /** Une seule colonne : avis, commentaires des réseaux ou nouveaux abonnés. */
  famille?: FamilleActivite | null;
  limite?: number;
}

const RECOMMANDATIONS = [RECOMMANDATION_FACEBOOK.oui, RECOMMANDATION_FACEBOOK.non];
function whereFamille(famille: FamilleActivite | null | undefined): Prisma.ActiviteWhereInput {
  if (famille === "abonnes") return { type: "ABONNE" };
  if (famille === "avis") return { type: "COMMENTAIRE", OR: [{ canal: { reseau: "GBP" } }, { publication: { in: RECOMMANDATIONS } }] };
  if (famille === "commentaires")
    return { type: "COMMENTAIRE", canal: { reseau: { not: "GBP" } }, OR: [{ publication: null }, { publication: { notIn: RECOMMANDATIONS } }] };
  return {};
}

/** Les activités des comptes que la personne voit, de la plus récente à la plus ancienne. */
export async function listerActivites(acteur: Acteur, filtres: FiltresActivites = {}, maintenant: Date = new Date()): Promise<ActiviteVue[]> {
  const aTraiter: Prisma.ActiviteWhereInput =
    filtres.vue === "tout"
      ? {}
      : {
          classeeLe: null,
          OR: [
            { type: "COMMENTAIRE", reponduLe: null, OR: [{ aimeLe: null }, { reponse: { not: null } }, { incident: { not: null } }] },
            { type: "ABONNE", suiviLe: null },
          ],
        };
  const activites = await prisma.activite.findMany({
    where: {
      AND: [aTraiter, whereFamille(filtres.famille)],
      ...(filtres.type ? { type: filtres.type } : {}),
      ...(filtres.canalId ? { canalId: filtres.canalId } : {}),
      canal: {
        ...(filtres.marqueId ? { marqueId: filtres.marqueId } : {}),
        marque: { AND: [{ archive: false }, whereMarques(acteur, maintenant)] },
      },
    },
    orderBy: { vueLe: "desc" },
    take: Math.min(Math.max(filtres.limite ?? 150, 1), 300),
  });
  return activites.map(vue);
}

/**
 * Les trois colonnes chargées chacune de son côté : les avis Google, nombreux, ne
 * poussent plus les commentaires des réseaux hors de la liste (constat du 18.12).
 */
export async function listerActivitesParColonne(acteur: Acteur, filtres: Omit<FiltresActivites, "famille" | "type"> = {}, maintenant: Date = new Date()): Promise<ActiviteVue[]> {
  const colonnes = await Promise.all(FAMILLES_ACTIVITE.map((famille) => listerActivites(acteur, { ...filtres, famille }, maintenant)));
  return colonnes.flat();
}

/** Les comptes dont les activités peuvent être suivies, avec leur réglage et leur dernier passage. */
export async function comptesSuivis(acteur: Acteur, marqueId: string | null = null, maintenant: Date = new Date()): Promise<CompteSuivi[]> {
  const canaux = await prisma.canal.findMany({
    where: {
      actif: true,
      reseau: { in: [...RESEAUX_SUIVIS] },
      ...(marqueId ? { marqueId } : {}),
      marque: { AND: [{ archive: false }, whereMarques(acteur, maintenant)] },
    },
    include: { marque: { select: { nom: true } }, session: { select: { statut: true } } },
    orderBy: [{ marque: { nom: "asc" } }, { reseau: "asc" }, { libelle: "asc" }],
  });
  const comptes: CompteSuivi[] = [];
  for (const canal of canaux) {
    const [dernier, enAttente] = await Promise.all([
      prisma.travailPoste.findFirst({
        where: { type: "SUIVRE_ACTIVITE", canalId: canal.id },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, termineLe: true, statut: true, message: true },
      }),
      prisma.activite.count({ where: { canalId: canal.id, ...EN_ATTENTE } }),
    ]);
    const motif = motifSansPassage(canal);
    const meta = parMeta(canal);
    const luParMeta = meta ? await prisma.reglage.findUnique({ where: { cle: CLE_LECTURE_META + canal.id } }) : null;
    const avisLus = canal.reseau === "GBP" ? await derniereLectureAvis(canal.id) : null;
    comptes.push({
      canalId: canal.id,
      reseau: canal.reseau as Reseau,
      libelle: canal.libelle,
      marqueId: canal.marqueId,
      marque: canal.marque.nom,
      pret: motif === null,
      motif,
      sansSuiviEnRetour: canal.reseau === "GBP" ? suiviEnRetourImpossible("GBP", null) : meta ? "Ce réseau ne donne pas la liste des abonnés : seuls les commentaires sont suivis." : (suiviEnRetourImpossible(canal.reseau, canal.sousType) ?? suiviHorsFenetre(canal.reseau)),
      sansAime:
        aimeHorsFenetre(canal.reseau) ??
        (meta && canal.reseau !== "FACEBOOK" ? "Ce réseau ne permet pas d'aimer un commentaire par la connexion officielle." : null),
      aBlanc: canal.aBlanc,
      suivi: lireSuivi(canal.suiviActivite),
      dernierPassage: avisLus
        ? { le: avisLus, statut: "FAIT", message: null }
        : luParMeta
        ? { le: luParMeta.valeur, statut: "FAIT", message: null }
        : dernier
        ? { le: (dernier.termineLe ?? dernier.createdAt).toISOString(), statut: dernier.statut, message: dernier.message }
        : null,
      enAttente,
    });
  }
  return comptes;
}
