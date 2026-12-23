/**
 * Vidéos virales repérées pour un client (contrat, section 45).
 *
 *   etatTendances(acteur, marqueId)          l'écran et Claude
 *   deposerTendances(acteur, saisie)         Claude : vidéos à 200 000 vues et plus, avec ou sans recette
 *   reglerHashtags(acteur, saisie)           une personne : ce qu'on cherche chaque jour
 *   noterRecette(acteur, saisie)             la recette d'une vidéo regardée (section 46)
 *   trierTendances(acteur, saisie)           écarter le hors sujet, ou le remettre
 *
 * Seul un lien est gardé, jamais le fichier vidéo. Rangé dans `Reglage`, clé
 * `tendances:<marqueId>`, sans changer le schéma Prisma.
 */
import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estEquipe, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import {
  DEPOT_MAX,
  HASHTAGS_MAX,
  lireHashtags,
  lireLienVideo,
  musiquesRepetees,
  SchemaRecette,
  SchemaTendances,
  VIDEOS_GARDEES,
  plancherVues,
  type Tendances,
  type VideoVirale,
} from "@planner/lib/tendances/regles";

export const cleTendances = (marqueId: string) => `tendances:${marqueId}`;

const id = z.string().trim().min(1).max(80);
const compte = z.number().int().min(0).max(1e12);
const SchemaDepot = z.object({
  marqueId: id,
  videos: z
    .array(
      z.object({
        url: z.string().max(500),
        auteur: z.string().trim().max(60),
        abonnesAuteur: compte.nullish(),
        publieeLe: z.iso.date("La date de publication s'écrit ainsi : 2026-12-17."),
        vues: compte,
        partages: compte.nullish(),
        dureeSecondes: z.number().min(0).max(36_000).nullish(),
        texte: z.string().default(""),
        recherche: z.string().trim().max(60).default(""),
        recette: SchemaRecette.nullish(),
      }),
    )
    .min(1)
    .max(DEPOT_MAX, `${DEPOT_MAX} vidéos au plus par dépôt.`),
});
const SchemaNote = z.object({ marqueId: id, videoId: id, recette: SchemaRecette });
const SchemaTri = z.object({ marqueId: id, videoIds: z.array(id).min(1).max(VIDEOS_GARDEES), ecartee: z.boolean() });
const SchemaHashtags = z.object({ marqueId: id, hashtags: z.string().max(2000) });

export function valider<T>(schema: z.ZodType<T>, saisie: unknown): T {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  return lu.data;
}

export async function exigerEquipeSur(acteur: Acteur, marqueId: string, niveau: "lecture" | "ecriture") {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Les tendances sont réservées à l'équipe.");
  const marque = await exigerAccesMarque(acteur, marqueId, niveau);
  if (niveau === "ecriture" && marque.archive) throw new ErreurMetier("Ce client est archivé.");
  return acteur as ActeurUtilisateur;
}

/** Illisible : on s'arrête, plutôt que d'effacer la liste. */
const lireValeur = (valeur: string | undefined): Tendances => (valeur ? SchemaTendances.parse(JSON.parse(valeur)) : { hashtags: [], videos: [] });

/** `membre` vide : le poste range un relevé ; il ne crée jamais de liste. */
export async function changerTendances(membre: ActeurUtilisateur | null, marqueId: string, suite: (avant: Tendances) => Tendances): Promise<void> {
  const cle = cleTendances(marqueId);
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
    if (!ligne && !membre) return;
    const valeur = JSON.stringify(suite(lireValeur(ligne?.valeur)));
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId: membre?.id }, update: { valeur, ...(membre ? { majParId: membre.id } : {}) } });
  });
}

export async function etatTendances(acteur: Acteur, marqueId: string): Promise<Tendances> {
  await exigerEquipeSur(acteur, marqueId, "lecture");
  return lireValeur((await prisma.reglage.findUnique({ where: { cle: cleTendances(marqueId) }, select: { valeur: true } }))?.valeur);
}

/** Une vidéo déjà connue est mise à jour ; sa recette reste si le dépôt n'en donne pas. */
export async function deposerTendances(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()) {
  const s = valider(SchemaDepot, saisie);
  const membre = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  const instant = maintenant.toISOString();
  const recues = new Map<string, VideoVirale>();
  let sousLePlancher = 0;
  const plancher = plancherVues(await etatTendances(acteur, s.marqueId));
  for (const v of s.videos) {
    const lien = lireLienVideo(v.url);
    if (!lien) throw new ErreurMetier(`« ${v.url.slice(0, 80)} » n'est pas le lien d'une vidéo TikTok ou d'un reel Instagram.`);
    const auteur = lien.auteur ?? v.auteur.replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9._]{1,30}$/.test(auteur)) throw new ErreurMetier(`L'auteur de ${lien.url} manque ou n'est pas valide.`);
    if (v.vues < plancher) {
      sousLePlancher += 1;
      continue;
    }
    recues.set(lien.id, {
      id: lien.id,
      reseau: lien.reseau,
      url: lien.url,
      auteur,
      abonnesAuteur: v.abonnesAuteur ?? null,
      publieeLe: v.publieeLe,
      vues: v.vues,
      partages: v.partages ?? null,
      dureeSecondes: v.dureeSecondes ?? null,
      texte: v.texte.slice(0, 300),
      recherche: v.recherche,
      trouveeLe: instant,
      releveeLe: instant,
      recette: v.recette ?? null,
      releve: null,
      echecRegard: null,
      ecartee: false,
    });
  }
  let nouvelles = 0;
  if (recues.size > 0) {
    await changerTendances(membre, s.marqueId, (avant) => {
      const connues = new Map(avant.videos.map((v) => [v.id, v]));
      nouvelles = [...recues.keys()].filter((k) => !connues.has(k)).length;
      for (const [k, v] of recues) {
        const deja = connues.get(k);
        connues.set(k, deja ? { ...deja, ...v, trouveeLe: deja.trouveeLe, recherche: deja.recherche, recette: v.recette ?? deja.recette, releve: deja.releve, echecRegard: deja.echecRegard, ecartee: deja.ecartee } : v);
      }
      // Les plus récentes d'abord : une tendance vieillit vite.
      const videos = [...connues.values()].sort((a, b) => b.publieeLe.localeCompare(a.publieeLe) || b.vues - a.vues).slice(0, VIDEOS_GARDEES);
      return { ...avant, videos };
    });
    await audit("tendances.depot", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
  }
  return { nouvelles, misesAJour: recues.size - nouvelles, sousLePlancher };
}

export async function reglerHashtags(acteur: Acteur, saisie: unknown): Promise<{ hashtags: string[] }> {
  const s = valider(SchemaHashtags, saisie);
  const membre = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  const hashtags = lireHashtags(s.hashtags);
  if (hashtags.length > HASHTAGS_MAX) throw new ErreurMetier(`${HASHTAGS_MAX} hashtags au plus.`);
  await changerTendances(membre, s.marqueId, (avant) => ({ ...avant, hashtags }));
  await audit("tendances.hashtags", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
  return { hashtags };
}

/** Une recette ne s'écrit que pour une vidéo dont les images ont été relevées. */
export async function noterRecette(acteur: Acteur, saisie: unknown): Promise<{ videoId: string }> {
  const s = valider(SchemaNote, saisie);
  const membre = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  await changerTendances(membre, s.marqueId, (avant) => {
    const video = avant.videos.find((v) => v.id === s.videoId);
    if (!video) throw new ErreurMetier("Cette vidéo n'est pas dans les tendances de ce client.");
    if (!video.releve) throw new ErreurMetier("Cette vidéo n'a pas encore été regardée : pas de recette sans ses images.");
    return { ...avant, videos: avant.videos.map((v) => (v === video ? { ...v, recette: s.recette } : v)) };
  });
  await audit("tendances.recette", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
  return { videoId: s.videoId };
}

export async function trierTendances(acteur: Acteur, saisie: unknown): Promise<{ changees: number }> {
  const s = valider(SchemaTri, saisie);
  const membre = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  const voulues = new Set(s.videoIds);
  let changees = 0;
  await changerTendances(membre, s.marqueId, (avant) => {
    changees = avant.videos.filter((v) => voulues.has(v.id) && v.ecartee !== s.ecartee).length;
    return { ...avant, videos: avant.videos.map((v) => (voulues.has(v.id) ? { ...v, ecartee: s.ecartee } : v)) };
  });
  await audit("tendances.tri", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
  return { changees };
}

/** Les vidéos déjà prises dans un montage du client (une proposition refusée ou refaite ne compte pas). Lu ici pour ne pas dépendre de lib/agent. */
async function videosMontees(marqueId: string): Promise<Set<string>> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: `agent:${marqueId}` }, select: { valeur: true } });
  if (!ligne) return new Set();
  const { propositions = [] } = JSON.parse(ligne.valeur) as { propositions?: { statut?: string; montage?: { plan?: { voitures?: { videoId?: string }[] } } | null }[] };
  return new Set(propositions.filter((p) => p.statut !== "refusee" && p.statut !== "retouchee").flatMap((p) => (p.montage?.plan?.voitures ?? []).flatMap((v) => (v.videoId ? [v.videoId] : []))));
}

/** Ce que Claude relit. */
export async function contexteTendances(acteur: Acteur, marqueId: string) {
  const tendances = await etatTendances(acteur, marqueId);
  const montees = await videosMontees(marqueId);
  const { hashtags } = tendances;
  const videos = tendances.videos.map((v) => ({ ...v, dejaMontee: montees.has(v.id) }));
  const utiles = videos.filter((v) => !v.ecartee);
  type Vue = (typeof videos)[number];
  const parVues = (a: Vue, b: Vue) => b.vues - a.vues;
  // D'abord toute la matière prête : regardée et jamais montée, la dernière regardée en tête. Triée par vues,
  // les vidéos géantes et inutilisables cachaient les bonnes (Media Car, 23.12). Puis les meilleures déjà
  // montées, pour leur recette et leur son ; enfin les dernières trouvées, encore à regarder.
  const pretes = utiles.filter((v) => v.releve && !v.dejaMontee).sort((a, b) => b.releve!.le.localeCompare(a.releve!.le) || parVues(a, b)).slice(0, 70);
  const etudiees = utiles.filter((v) => v.releve && v.dejaMontee).sort(parVues).slice(0, 15);
  const reste = utiles.filter((v) => !v.releve).sort((a, b) => b.trouveeLe.localeCompare(a.trouveeLe) || parVues(a, b)).slice(0, 50);
  return { hashtags, vuesMinimum: plancherVues(tendances), horsSujet: videos.length - utiles.length, musiquesRepetees: musiquesRepetees(utiles), videos: [...pretes, ...etudiees, ...reste] };
}
