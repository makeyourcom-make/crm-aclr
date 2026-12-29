/**
 * « Créer avec Claude » (contrat, section 94) : une personne dit ce qu'elle veut, l'agent prépare,
 * elle corrige autant de fois qu'il faut, puis tout devient un brouillon ordinaire.
 *
 *   aAccesCreation(acteur)               la personne a-t-elle cet espace ? (Lucille seulement, par réglage)
 *   demarrerCreation / corriger / choisirVersion… la personne
 *   terminerCreation(acteur, saisie)     crée le brouillon ; ne programme rien
 *   suivreCreations(acteur)              où en est chaque demande : les siennes, ou toutes pour l'administrateur
 *   creationsEnAttente / prendreCreation / deposerCreation / repondreCreation   l'agent, par le connecteur
 *   integrerCreation(travailId)          l'ordinateur a fini : les visuels entrent dans la version
 *
 * Rangé dans `Reglage`, clé `creation:conversation:<id>`, sans changer le schéma Prisma.
 */
import { randomUUID } from "node:crypto";

import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { annulerMontage, demanderMontage, etatsMontage, rangerMontage, SchemaMontage, verifierMontage } from "@planner/lib/agent/montage";
import { cleAgent } from "@planner/lib/agent";
import { FORMATS_CREES, liensDe, SchemaAgent, type EtatMontage } from "@planner/lib/agent/regles";
import { audit } from "@planner/lib/audit";
import { annoncerReponse } from "@planner/lib/creation/avis";
import { appelerAgent, reglageCreation } from "@planner/lib/creation/reveil";
import {
  attendLAgent,
  cleVersion,
  DEMANDE_MAX,
  LISTE_SOUHAITS,
  MESSAGE_MAX,
  PHOTOS_MAX,
  postDuCompte,
  SchemaCreation,
  SOUHAITS,
  suiviCreation,
  TEXTE_MAX,
  VERSIONS_MAX,
  type Creation,
  type SuiviCreation,
  type VersionCreation,
} from "@planner/lib/creation/regles";
import { estHeureLocaleValide, utcVersLocal } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { separerExemples } from "@planner/lib/exemples/regles";
import { lireFicheMarque } from "@planner/lib/fiche-marque";
import { estAdmin, estEquipe, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import { mediaVersVue } from "@planner/lib/publications/requetes";
import type { MediaVue } from "@planner/lib/publications/vues";
import { creerPublication } from "@planner/lib/publications/workflow";

const PREFIXE = "creation:conversation:";
const cle = (id: string) => `${PREFIXE}${id}`;
const id = z.string().trim().min(1).max(80);
const photos = z.array(id).max(PHOTOS_MAX, `${PHOTOS_MAX} photos ou vidéos au plus.`).refine((l) => new Set(l).size === l.length, "Une photo est choisie deux fois.");
/** Les adresses des exemples joints ne comptent pas dans la longueur. */
const message = (quoi: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${quoi} : à remplir.`)
    .max(max + 8_000)
    .refine((t) => separerExemples(t).texte.length <= max, `${quoi} : ${max} caractères au plus.`);

function valider<T>(schema: z.ZodType<T>, saisie: unknown): T {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  return lu.data;
}

export async function aAccesCreation(acteur: Acteur): Promise<boolean> {
  return acteur.type === "utilisateur" && estEquipe(acteur) && (await reglageCreation()).personnes.includes(acteur.id);
}

async function exigerPersonne(acteur: Acteur): Promise<ActeurUtilisateur> {
  if (acteur.type !== "utilisateur" || !(await aAccesCreation(acteur))) throw new ErreurAcces("interdit", "Cet espace n'est pas ouvert pour ton compte.");
  return acteur;
}
function exigerAgent(acteur: Acteur): ActeurUtilisateur {
  if (acteur.type !== "utilisateur" || !estAdmin(acteur)) throw new ErreurAcces("interdit", "Réservé à l'agent de l'agence.");
  return acteur;
}

const INTROUVABLE = "Cette création est introuvable.";
const lireValeur = (valeur: string) => SchemaCreation.parse(JSON.parse(valeur));
async function lire(creationId: string): Promise<Creation> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: cle(creationId) }, select: { valeur: true } });
  if (!ligne) throw new ErreurMetier(INTROUVABLE);
  return lireValeur(ligne.valeur);
}
/** La sienne, et chez un client auquel elle a toujours accès. */
async function lireLaSienne(acteur: Acteur, creationId: string, niveau: "lecture" | "ecriture") {
  const membre = await exigerPersonne(acteur);
  const c = await lire(creationId);
  if (c.parId !== membre.id) throw new ErreurAcces("introuvable", INTROUVABLE);
  return { membre, c, marque: await exigerAccesMarque(acteur, c.marqueId, niveau) };
}

/** Un geste à la fois : deux envois simultanés ne s'écrasent pas. */
async function changer(membreId: string, creationId: string, suite: (avant: Creation) => Creation, maintenant: Date = new Date()): Promise<Creation> {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle(creationId)}))`;
    const ligne = await tx.reglage.findUnique({ where: { cle: cle(creationId) }, select: { valeur: true } });
    if (!ligne) throw new ErreurMetier(INTROUVABLE);
    const apres = { ...suite(lireValeur(ligne.valeur)), majLe: maintenant.toISOString() };
    await tx.reglage.update({ where: { cle: cle(creationId) }, data: { valeur: JSON.stringify(apres), majParId: membreId } });
    return apres;
  });
}

async function verifierMedias(marqueId: string, ids: readonly string[]) {
  const medias = await prisma.media.findMany({ where: { id: { in: [...ids] }, marqueId }, select: { id: true, type: true } });
  if (medias.length !== ids.length) throw new ErreurMetier("Un des fichiers choisis n'est pas dans la médiathèque de ce client.");
  return medias;
}

const enCoursDEchange = (c: Creation) => {
  if (c.etat === "terminee") throw new ErreurMetier("Cette création est déjà devenue une publication.");
  if (c.etat === "abandonnee") throw new ErreurMetier("Cette création a été abandonnée.");
};

// ───────────────────────── La personne ─────────────────────────

const SchemaDepart = z.object({
  marqueId: id,
  souhait: z.enum(LISTE_SOUHAITS),
  demande: message("Ce que tu veux", DEMANDE_MAX),
  mediaIds: photos.default([]),
  heureLocale: z.string().refine(estHeureLocaleValide).nullable().default(null),
});

export async function demarrerCreation(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<{ id: string; appele: boolean }> {
  const membre = await exigerPersonne(acteur);
  const s = valider(SchemaDepart, saisie);
  const marque = await exigerAccesMarque(acteur, s.marqueId, "ecriture");
  if (marque.archive) throw new ErreurMetier("Ce client est archivé.");
  await verifierMedias(s.marqueId, s.mediaIds);
  const le = maintenant.toISOString();
  const creation: Creation = {
    id: randomUUID(),
    marqueId: s.marqueId,
    parId: membre.id,
    parNom: membre.nom,
    creeLe: le,
    majLe: le,
    souhait: s.souhait,
    heureLocale: s.heureLocale,
    mediaIds: s.mediaIds,
    etat: "demande",
    priseLe: null,
    appele: false,
    echanges: [{ de: "personne", texte: s.demande, le, version: null }],
    versions: [],
    publicationId: null,
  };
  await prisma.reglage.create({ data: { cle: cle(creation.id), valeur: JSON.stringify(creation), majParId: membre.id } });
  await audit("creation.demandee", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
  return { id: creation.id, appele: await prevenirAgent(membre.id, creation.id) };
}

async function prevenirAgent(membreId: string, creationId: string): Promise<boolean> {
  const appele = await appelerAgent(creationId);
  if (appele) await changer(membreId, creationId, (c) => ({ ...c, appele: true }));
  return appele;
}

const SchemaCorrection = z.object({ id, demande: message("Ta correction", MESSAGE_MAX), mediaIds: photos.optional(), version: z.number().int().positive().nullable().default(null) });

export async function corrigerCreation(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<{ appele: boolean }> {
  const s = valider(SchemaCorrection, saisie);
  const { membre, c: avant } = await lireLaSienne(acteur, s.id, "ecriture");
  if (s.mediaIds) await verifierMedias(avant.marqueId, s.mediaIds);
  const apres = await changer(membre.id, s.id, (c) => {
    enCoursDEchange(c);
    if (c.versions.length >= VERSIONS_MAX) throw new ErreurMetier(`${VERSIONS_MAX} versions au plus : recommence une nouvelle création.`);
    if (s.version && !c.versions.some((v) => v.numero === s.version)) throw new ErreurMetier("Cette version n'existe plus. Recharge la page.");
    return {
      ...c,
      mediaIds: s.mediaIds ?? c.mediaIds,
      // L'agent y travaille déjà : il verra ce message en déposant, et la création lui reviendra.
      etat: c.etat === "en_cours" ? "en_cours" : "demande",
      appele: c.etat === "en_cours" ? c.appele : false,
      echanges: [...c.echanges, { de: "personne", texte: s.demande, le: maintenant.toISOString(), version: s.version }],
    };
  }, maintenant);
  await audit("creation.corrigee", { userId: membre.id, entite: "Marque", entiteId: apres.marqueId });
  return { appele: apres.etat === "en_cours" ? apres.appele : await prevenirAgent(membre.id, s.id) };
}

export async function abandonnerCreation(acteur: Acteur, creationId: string): Promise<void> {
  const { membre } = await lireLaSienne(acteur, creationId, "ecriture");
  const c = await changer(membre.id, creationId, (avant) => {
    enCoursDEchange(avant);
    return { ...avant, etat: "abandonnee" };
  });
  for (const v of c.versions) if (v.mediaIds.length === 0) await annulerMontage(v.montage?.travailId ?? null);
}

export async function relancerVisuels(acteur: Acteur, creationId: string): Promise<void> {
  const { membre, c } = await lireLaSienne(acteur, creationId, "ecriture");
  enCoursDEchange(c);
  const v = c.versions.at(-1);
  if (!v?.montage || (await etatsVersions(c))[v.numero]?.etat !== "rate") throw new ErreurMetier("Ces visuels sont déjà prêts ou en cours. Recharge la page.");
  await fabriquer(membre, c, v);
}

const SchemaFin = z.object({ id, version: z.number().int().positive(), canalIds: z.array(id).min(1, "Choisis au moins un compte.").max(10) });

/** « C'est bon » : un brouillon ordinaire, que la personne relit, date et programme elle-même. */
export async function terminerCreation(acteur: Acteur, saisie: unknown): Promise<{ publicationId: string }> {
  const s = valider(SchemaFin, saisie);
  const { membre, c, marque } = await lireLaSienne(acteur, s.id, "ecriture");
  enCoursDEchange(c);
  const v = c.versions.find((x) => x.numero === s.version);
  if (!v) throw new ErreurMetier("Cette version n'existe plus. Recharge la page.");
  if (v.mediaIds.length === 0) throw new ErreurMetier("Les visuels de cette version ne sont pas encore prêts.");
  const canaux = await prisma.canal.findMany({ where: { id: { in: s.canalIds }, marqueId: c.marqueId, actif: true }, select: { id: true, reseau: true } });
  if (canaux.length !== new Set(s.canalIds).size) throw new ErreurMetier("Un des comptes choisis n'est pas un compte actif de ce client.");
  const types = (await verifierMedias(c.marqueId, v.mediaIds)).map((m) => m.type);
  const cibles = canaux.map((canal) => {
    const post = postDuCompte(c.souhait, v, types, canal);
    if (!post) throw new ErreurMetier("Un des comptes choisis ne prend pas ce format.");
    const propre = v.textes[canal.id];
    return { canalId: canal.id, format: post.format, options: post.options, ...(propre && propre !== v.texte ? { texte: propre } : {}), ...(post.titre ? { titre: post.titre } : {}) };
  });
  // Réservée d'abord : deux clics ne créent pas deux brouillons.
  await changer(membre.id, s.id, (avant) => {
    enCoursDEchange(avant);
    return { ...avant, etat: "terminee" };
  });
  try {
    const { id: publicationId } = await creerPublication(acteur, {
      marqueId: c.marqueId,
      titre: (v.montage?.plan.titre || SOUHAITS[c.souhait].libelle).slice(0, 200),
      texte: v.texte,
      // Une heure passée entre-temps se rechoisit dans l'éditeur.
      heureLocale: c.heureLocale && c.heureLocale > utcVersLocal(new Date(), marque.fuseau) ? c.heureLocale : null,
      mediaIds: v.mediaIds,
      cibles,
    });
    await changer(membre.id, s.id, (avant) => ({ ...avant, publicationId }));
    await audit("creation.terminee", { userId: membre.id, entite: "Publication", entiteId: publicationId });
    return { publicationId };
  } catch (erreur) {
    await changer(membre.id, s.id, (avant) => ({ ...avant, etat: c.etat }));
    throw erreur;
  }
}

// ───────────────────────── L'écran ─────────────────────────

async function etatsVersions(c: Creation): Promise<Record<number, EtatMontage>> {
  const etats = await etatsMontage(c.versions.map((v) => ({ id: String(v.numero), montage: v.montage, mediaIds: v.mediaIds })));
  return Object.fromEntries(
    Object.entries(etats).map(([n, e]) => [
      Number(n),
      // Aucun travail créé : ici, ce n'est pas une affaire de client.
      e.etat === "rate" && !c.versions.find((v) => v.numero === Number(n))?.montage?.travailId
        ? { etat: "rate" as const, message: "L'ordinateur de l'agence n'a pas pu prendre ce travail. Relance la fabrication ; si cela recommence, préviens Arthur." }
        : e,
    ]),
  );
}

export interface VueCreation {
  creation: Creation;
  /** L'administrateur qui suit la demande d'une autre personne. */
  lectureSeule: boolean;
  suivi: SuiviCreation;
  client: string;
  medias: Record<string, MediaVue>;
  etats: Record<number, EtatMontage>;
  comptes: { id: string; reseau: import("@myc/planner-prisma").Reseau; libelle: string; connecte: boolean }[];
}

/** L'administrateur lit la création d'une autre personne pour la suivre ; il n'y écrit pas. */
async function lirePourVoir(acteur: Acteur, creationId: string) {
  if (acteur.type !== "utilisateur" || !estAdmin(acteur)) return { ...(await lireLaSienne(acteur, creationId, "lecture")), lectureSeule: false };
  const c = await lire(creationId);
  const lectureSeule = c.parId !== acteur.id || !(await aAccesCreation(acteur));
  return { c, marque: await exigerAccesMarque(acteur, c.marqueId, "lecture"), lectureSeule };
}

const etatVisuels = (c: Creation, etats: Record<number, EtatMontage>) => {
  const v = c.versions.at(-1);
  return v ? (v.mediaIds.length > 0 ? "pret" : (etats[v.numero]?.etat === "rate" ? "rate" : "en_cours")) : null;
};

export async function voirCreation(acteur: Acteur, creationId: string, maintenant: Date = new Date()): Promise<VueCreation> {
  const { c, marque, lectureSeule } = await lirePourVoir(acteur, creationId);
  const ids = [...new Set([...c.mediaIds, ...c.versions.flatMap((v) => [...v.mediaIds, ...(v.montage?.couvertureId ? [v.montage.couvertureId] : [])])])];
  const [medias, etats, canaux] = await Promise.all([
    prisma.media.findMany({ where: { id: { in: ids }, marqueId: c.marqueId } }),
    etatsVersions(c),
    prisma.canal.findMany({ where: { marqueId: c.marqueId, actif: true }, orderBy: [{ ordre: "asc" }, { id: "asc" }], select: { id: true, reseau: true, libelle: true, fournisseur: true, statutConnexion: true } }),
  ]);
  return {
    creation: c,
    lectureSeule,
    suivi: suiviCreation(c, etatVisuels(c, etats), maintenant),
    client: marque.nom,
    medias: Object.fromEntries(medias.map((m) => [m.id, mediaVersVue(m)])),
    etats,
    comptes: canaux.map(({ id: canalId, reseau, libelle, fournisseur, statutConnexion }) => ({ id: canalId, reseau, libelle, connecte: fournisseur !== "MANUEL" && statutConnexion === "CONNECTE" })),
  };
}

export interface LigneCreation {
  id: string;
  client: string;
  par: string;
  souhait: Creation["souhait"];
  debut: string;
  demandeLe: string;
  suivi: SuiviCreation;
}

/** Où en est chaque création pas finie, la dernière touchée en tête : les siennes ; toutes pour l'administrateur. Vide pour les autres. */
export async function suivreCreations(acteur: Acteur, maintenant: Date = new Date()): Promise<LigneCreation[]> {
  if (acteur.type !== "utilisateur") return [];
  const toutes = estAdmin(acteur);
  if (!toutes && !(await aAccesCreation(acteur))) return [];
  const ouverte = { OR: ["demande", "en_cours", "a_relire"].map((e) => ({ valeur: { contains: `"etat":"${e}"` } })) };
  const lignes = await prisma.reglage.findMany({
    where: { AND: [{ cle: { startsWith: PREFIXE } }, ouverte, ...(toutes ? [] : [{ valeur: { contains: acteur.id } }])] },
    orderBy: { updatedAt: "desc" },
    take: 60,
    select: { valeur: true },
  });
  const creations = lignes.map((l) => lireValeur(l.valeur)).filter((c) => (toutes || c.parId === acteur.id) && c.etat !== "terminee" && c.etat !== "abandonnee");
  const marques = await prisma.marque.findMany({ where: { id: { in: creations.map((c) => c.marqueId) }, archive: false }, select: { id: true, nom: true } });
  const noms = new Map(marques.map((m) => [m.id, m.nom]));
  return Promise.all(
    creations
      .filter((c) => noms.has(c.marqueId))
      .map(async (c) => ({
        id: c.id,
        client: noms.get(c.marqueId)!,
        par: c.parNom,
        souhait: c.souhait,
        debut: separerExemples(c.echanges[0].texte).texte.slice(0, 120),
        demandeLe: c.echanges.findLast((e) => e.de === "personne")?.le ?? c.creeLe,
        suivi: suiviCreation(c, etatVisuels(c, await etatsVersions(c)), maintenant),
      })),
  );
}

// ───────────────────────── L'agent ─────────────────────────

export async function creationsEnAttente(acteur: Acteur, maintenant: Date = new Date()) {
  exigerAgent(acteur);
  const lignes = await prisma.reglage.findMany({ where: { cle: { startsWith: PREFIXE }, OR: [{ valeur: { contains: '"etat":"demande"' } }, { valeur: { contains: '"etat":"en_cours"' } }] }, orderBy: { updatedAt: "asc" }, select: { valeur: true } });
  return lignes.map((l) => lireValeur(l.valeur)).filter((c) => attendLAgent(c, maintenant)).map((c) => ({ creationId: c.id, marqueId: c.marqueId, souhait: c.souhait, par: c.parNom, depuis: c.majLe }));
}

/** Prend une création : tout ce qu'il faut pour y répondre. Refusée si un autre passage s'en occupe. */
export async function prendreCreation(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()) {
  const membre = exigerAgent(acteur);
  const { creationId } = valider(z.object({ creationId: id }), saisie);
  const c = await changer(membre.id, creationId, (avant) => {
    if (!attendLAgent(avant, maintenant)) throw new ErreurMetier("Cette création n'attend rien, ou un autre passage s'en occupe déjà : passe à la suivante.");
    return { ...avant, etat: "en_cours", priseLe: maintenant.toISOString() };
  }, maintenant);
  const ids = [...new Set([...c.mediaIds, ...c.versions.flatMap((v) => v.mediaIds)])];
  const [marque, medias, canaux, fiche, agent] = await Promise.all([
    exigerAccesMarque(acteur, c.marqueId, "lecture"),
    prisma.media.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true, type: true, url: true, largeur: true, hauteur: true, dureeSecondes: true } }),
    prisma.canal.findMany({ where: { marqueId: c.marqueId, actif: true }, select: { id: true, reseau: true, libelle: true } }),
    lireFicheMarque(acteur, c.marqueId),
    prisma.reglage.findUnique({ where: { cle: cleAgent(c.marqueId) }, select: { valeur: true } }),
  ]);
  const par = new Map(medias.map(({ id: mediaId, ...m }) => [mediaId, { mediaId, ...m }]));
  const habituelle = agent ? (SchemaAgent.safeParse(JSON.parse(agent.valeur)).data?.propositions.find((p) => p.statut !== "refusee" && p.montage?.plan.presentation)?.montage?.plan.presentation ?? null) : null;
  return {
    creationId: c.id,
    marqueId: c.marqueId,
    client: marque.nom,
    par: c.parNom,
    souhait: c.souhait,
    formatsPermis: SOUHAITS[c.souhait].formats,
    /** Dans l'ordre : le dernier message de la personne est ce qu'il faut faire maintenant. */
    echanges: c.echanges.map((e) => ({ ...e, liens: e.de === "personne" ? liensDe(e.texte) : [] })),
    photosDonnees: c.mediaIds.flatMap((m) => par.get(m) ?? []),
    versions: c.versions.map((v) => ({ numero: v.numero, texte: v.texte, textes: v.textes, montage: v.montage?.plan ?? null, exemple: v.exemple, visuels: v.mediaIds.flatMap((m) => par.get(m) ?? []) })),
    comptes: canaux,
    ficheRelue: fiche?.relue ?? false,
    presentationHabituelle: habituelle,
  };
}

/** Rend la main à la personne, sauf si elle a écrit pendant que l'agent travaillait. */
function rendre(c: Creation): Creation {
  const nouveau = c.echanges.some((e) => e.de === "personne" && c.priseLe !== null && e.le > c.priseLe);
  return { ...c, etat: nouveau ? "demande" : "a_relire", priseLe: null, appele: false };
}
const exigerPrise = (c: Creation) => {
  if (c.etat !== "en_cours") throw new ErreurMetier("Cette création n'est plus à toi : relis lister_creations.");
};

const SchemaDepotVersion = z.object({
  creationId: id,
  message: message("Ton message", 600),
  texte: z.string().trim().min(1, "Le texte : à remplir.").max(TEXTE_MAX, `Le texte : ${TEXTE_MAX} caractères au plus.`),
  textes: z.array(z.object({ canalId: id, texte: z.string().trim().min(1).max(TEXTE_MAX) })).max(10).default([]),
  montage: SchemaMontage.optional(),
  mediaIds: photos.default([]),
  memesVisuels: z.boolean().default(false),
  exemple: z.string().trim().max(3000, "`exemple` : 3000 caractères au plus.").default(""),
});
/** Une construction décrite plan par plan ne tient pas en deux mots. */
const EXEMPLE_MIN = 120;

export async function deposerCreation(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<{ version: number; visuels: string; encoreUnMessage: boolean }> {
  const membre = exigerAgent(acteur);
  const s = valider(SchemaDepotVersion, saisie);
  const avant = await lire(s.creationId);
  exigerPrise(avant);
  if ([Boolean(s.montage), s.mediaIds.length > 0, s.memesVisuels].filter(Boolean).length !== 1) throw new ErreurMetier("Donne une seule chose : `montage` (visuels à créer), `mediaIds` (fichiers tels quels) ou `memesVisuels` (seul le texte change).");
  const derniere = avant.versions.at(-1);
  if (s.memesVisuels && !derniere) throw new ErreurMetier("Il n'y a pas encore de version : crée d'abord les visuels.");
  if (s.montage) {
    if (!FORMATS_CREES.includes(s.montage.format)) throw new ErreurMetier("Ici, seulement les formats créés à partir des images du client.");
    if (!(SOUHAITS[avant.souhait].formats as readonly string[]).includes(s.montage.format)) throw new ErreurMetier(`La personne a demandé « ${SOUHAITS[avant.souhait].libelle} » : ${SOUHAITS[avant.souhait].formats.join(" ou ")}.`);
  }
  const exemple = s.exemple || derniere?.exemple || "";
  if (s.montage && avant.souhait === "reel" && exemple.length < EXEMPLE_MIN && avant.echanges.some((e) => e.de === "personne" && liensDe(e.texte).length > 0)) {
    throw new ErreurMetier("La personne a donné un exemple : regarde sa vidéo (voir_reference avec `video`), décris sa construction plan par plan dans `exemple`, et refais la même avec la matière du client (format « bande_annonce »).");
  }
  await verifierMedias(avant.marqueId, s.mediaIds);
  const montage = s.montage ? await verifierMontage(acteur, avant.marqueId, s.montage, s.texte, []) : s.memesVisuels ? derniere!.montage : null;
  if (s.textes.length > 0) {
    const n = await prisma.canal.count({ where: { id: { in: s.textes.map((t) => t.canalId) }, marqueId: avant.marqueId } });
    if (n !== s.textes.length) throw new ErreurMetier("Un des comptes de `textes` n'est pas un compte de ce client.");
  }
  const version: VersionCreation = {
    numero: (derniere?.numero ?? 0) + 1,
    le: maintenant.toISOString(),
    texte: s.texte,
    textes: Object.fromEntries(s.textes.map((t) => [t.canalId, t.texte])),
    mediaIds: s.memesVisuels ? derniere!.mediaIds : s.mediaIds,
    montage,
    exemple,
  };
  const apres = await changer(membre.id, s.creationId, (c) => {
    exigerPrise(c);
    return rendre({ ...c, versions: [...c.versions, version], echanges: [...c.echanges, { de: "agent", texte: s.message, le: maintenant.toISOString(), version: version.numero }] });
  }, maintenant);
  // Mêmes visuels encore en fabrication : ils sont refaits pour cette version-ci.
  if (montage && version.mediaIds.length === 0) await fabriquer(membre, apres, version);
  else if (apres.etat === "a_relire") await annoncerReponse(apres, s.message);
  await audit("creation.version", { userId: membre.id, entite: "Marque", entiteId: apres.marqueId });
  return { version: version.numero, visuels: montage ? "L'ordinateur de l'agence les fabrique (une à trois minutes)." : "Déjà prêts.", encoreUnMessage: apres.etat === "demande" };
}

/** L'agent pose une question ou dit ce qui manque, sans nouvelle version. */
export async function repondreCreation(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<void> {
  const membre = exigerAgent(acteur);
  const s = valider(z.object({ creationId: id, message: message("Ton message", 600) }), saisie);
  const apres = await changer(membre.id, s.creationId, (c) => {
    exigerPrise(c);
    return rendre({ ...c, echanges: [...c.echanges, { de: "agent", texte: s.message, le: maintenant.toISOString(), version: null }] });
  }, maintenant);
  if (apres.etat === "a_relire") await annoncerReponse(apres, s.message);
}

async function fabriquer(membre: ActeurUtilisateur, c: Creation, v: VersionCreation): Promise<void> {
  const travailId = await demanderMontage(membre, c.marqueId, { id: cleVersion(c.id, v.numero), montage: v.montage });
  await changer(membre.id, c.id, (avant) => ({ ...avant, versions: avant.versions.map((x) => (x.numero === v.numero && x.montage ? { ...x, montage: { ...x.montage, travailId } } : x)) }));
}

/** L'ordinateur a rendu les visuels : sans effet pour un autre travail, ou une création abandonnée. */
export async function integrerCreation(travailId: string): Promise<void> {
  const rendu = await rangerMontage(travailId, async (_marqueId, cleDuTravail) => {
    const [creationId, numero] = cleDuTravail.split("#");
    if (!numero) return false;
    const c = await lire(creationId).catch(() => null);
    return c !== null && c.etat !== "abandonnee" && c.versions.some((v) => v.numero === Number(numero) && v.montage?.travailId === travailId && v.mediaIds.length === 0);
  });
  if (!rendu) return;
  const [creationId, numero] = rendu.propositionId.split("#");
  const apres = await changer(rendu.membre.id, creationId, (c) => ({
    ...c,
    versions: c.versions.map((v) => (v.numero === Number(numero) ? { ...v, mediaIds: rendu.mediaIds, montage: v.montage && { ...v.montage, couvertureId: rendu.couvertureId } } : v)),
  }));
  if (apres.etat === "a_relire" && apres.versions.at(-1)?.numero === Number(numero)) await annoncerReponse(apres, `La version ${numero} est prête : regarde-la.`);
}
