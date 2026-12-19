/**
 * Meilleurs moments (contrat, section 26) : relevé et lecture des heures où
 * l'audience d'un compte est en ligne.
 *
 *   releverMomentsInstagram(canal)     lit les 28 derniers jours chez Meta et garde la grille
 *   momentsDesCanaux(canaux)           ce que le calendrier montre, compte par compte
 *
 * La grille d'un compte est gardée dans la table `Reglage`, sous la clé
 * `moments_audience:<canalId>` (le schéma de la base est figé ; une grille par
 * compte, remplacée à chaque relevé). Rien n'est jamais inventé : un compte
 * sans mesure n'a pas de grille, et l'écran dit pourquoi.
 */
import type { Fournisseur, Reseau } from "@myc/planner-prisma";
import { z } from "zod";

import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { prisma } from "@planner/lib/db";
import { estFuseauValide, localVersUtc, utcVersLocal } from "@planner/lib/dates";
import { abonnesEnLigneInstagram } from "@planner/lib/meta/api";
import { jetonPageDuCanal } from "@planner/lib/meta/connexion";
import {
  cleMoments,
  enPourcentages,
  grilleDepuisMesures,
  HEURES_PAR_JOUR,
  lireMoments,
  type MesureHoraire,
  type MomentsGardes,
  type SourceMoments,
} from "@planner/lib/moments/regles";

type Requeteur = typeof fetch;

/** Jours relus chez Meta à chaque relevé (Meta en garde 30). */
export const JOURS_MOMENTS = 28;

/** Garde la grille d'un compte ; elle remplace la précédente. */
export async function garderMoments(canalId: string, moments: MomentsGardes): Promise<void> {
  const valeur = JSON.stringify(moments);
  await prisma.reglage.upsert({
    where: { cle: cleMoments(canalId) },
    create: { cle: cleMoments(canalId), valeur },
    update: { valeur },
  });
}

/**
 * Lit chez Meta les heures où les abonnés du compte Instagram sont en ligne, et
 * garde la grille. Rend false si Meta n'a rien rendu (compte de moins de 100
 * abonnés, ou pas encore de mesure) : la grille précédente, s'il y en a une, est
 * alors laissée telle quelle.
 */
export async function releverMomentsInstagram(
  canal: { id: string },
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<boolean> {
  const connexion = await jetonPageDuCanal(canal.id);
  const compte = connexion.instagram?.id;
  if (!compte) return false;
  const marque = await prisma.canal.findUnique({ where: { id: canal.id }, select: { marque: { select: { fuseau: true } } } });
  const fuseau = marque && estFuseauValide(marque.marque.fuseau) ? marque.marque.fuseau : FUSEAU_PAR_DEFAUT;
  const depuis = new Date(maintenant.getTime() - JOURS_MOMENTS * 86_400_000);
  const heures = await abonnesEnLigneInstagram(compte, connexion.jeton, depuis, maintenant, requeteur);
  const reunies = grilleDepuisMesures(heures, fuseau);
  if (!reunies) return false;
  await garderMoments(canal.id, {
    source: "META",
    fuseau,
    releveLe: maintenant.toISOString(),
    jours: reunies.jours,
    grille: reunies.grille,
  });
  return true;
}

/**
 * Ce que la fenêtre TikTok rend, au passage de la lecture des abonnés : les
 * heures d'activité telles que TikTok Studio les sert. Une entrée par jour, du
 * plus ancien au plus récent ; `value` = les 24 heures (0 h → 23 h), ou null si
 * le jour n'a pas de mesure (`status` ≠ 0).
 */
const SchemaHeuresTikTok = z.object({
  heures: z
    .array(
      z.object({
        status: z.number().int(),
        value: z.array(z.number()).length(HEURES_PAR_JOUR).nullable(),
      }),
    )
    .max(40),
  /** Instant « maintenant » rendu par TikTok (ms), pour dater le dernier jour. */
  nowMs: z.number().int().positive().nullable().optional(),
});

/** Ajoute `delta` jours à une date `YYYY-MM-DD` (calcul sur le calendrier, sans heure). */
function dateDecalee(dateISO: string, delta: number): string {
  const [annee, mois, jour] = dateISO.split("-").map(Number);
  return new Date(Date.UTC(annee, mois - 1, jour + delta)).toISOString().slice(0, 10);
}

/**
 * Range les heures d'activité d'un compte TikTok lues dans sa fenêtre connectée
 * (contrat, sections 19 et 26). TikTok rend les derniers jours heure par heure,
 * dans le fuseau du compte. On garde les jours complets — le jour en cours, qui
 * est partiel, est écarté — et on en fait la grille de semaine. Rien n'est inventé :
 * sans mesure utilisable, aucune grille n'est gardée (une grille précédente, s'il
 * y en a une, est laissée telle quelle). Rend true si une grille a été gardée.
 */
export async function rangerMomentsTikTok(
  canalId: string,
  donnees: unknown,
  maintenant: Date = new Date(),
): Promise<boolean> {
  const brut = (donnees as { momentsTikTok?: unknown } | null | undefined)?.momentsTikTok;
  const lu = SchemaHeuresTikTok.safeParse(brut);
  if (!lu.success) return false;

  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: { marque: { select: { fuseau: true } } } });
  if (!canal) return false;
  const fuseau = estFuseauValide(canal.marque.fuseau) ? canal.marque.fuseau : FUSEAU_PAR_DEFAUT;

  const now = lu.data.nowMs ? new Date(lu.data.nowMs) : maintenant;
  const aujourdhui = utcVersLocal(now, fuseau).slice(0, 10);

  // Jours avec mesure, du plus ancien au plus récent : la dernière entrée est le jour en cours.
  const joursPleins = lu.data.heures.filter((e) => e.status === 0 && e.value !== null);
  const mesures: MesureHoraire[] = [];
  joursPleins.forEach((entree, i) => {
    const date = dateDecalee(aujourdhui, -(joursPleins.length - 1 - i));
    if (date >= aujourdhui) return; // le jour en cours est partiel : on l'écarte
    entree.value!.forEach((valeur, heure) => {
      if (!Number.isFinite(valeur) || valeur < 0) return;
      mesures.push({ instant: localVersUtc(`${date}T${String(heure).padStart(2, "0")}:00`, fuseau), valeur });
    });
  });

  const reunies = grilleDepuisMesures(mesures, fuseau);
  if (!reunies) return false;
  await garderMoments(canalId, {
    source: "FENETRE",
    fuseau,
    releveLe: maintenant.toISOString(),
    jours: reunies.jours,
    grille: reunies.grille,
  });
  return true;
}

/** Ce que le calendrier sait des meilleurs moments d'un compte. */
export interface MomentsCompte {
  canalId: string;
  reseau: Reseau;
  libelle: string;
  /** `pourcentages[jour][heure]`, lundi = 0 ; 100 = l'heure la plus chargée. Null : pas de mesure. */
  pourcentages: number[][] | null;
  source: SourceMoments | null;
  releveLe: string | null;
  /** Nombre de jours de mesures réunis. */
  jours: number | null;
  /** Sans mesure : la raison, en clair. */
  motif: string | null;
}

type CanalMoments = { id: string; reseau: Reseau; libelle: string; fournisseur: Fournisseur };

/** Pourquoi ce compte n'a pas (encore) de meilleurs moments. */
export function motifSansMoments(canal: Pick<CanalMoments, "reseau" | "fournisseur">): string {
  if (canal.reseau === "INSTAGRAM") {
    return canal.fournisseur === "META"
      ? "Pas encore de mesure : Instagram ne donne ces heures qu'à partir de 100 abonnés, et le relevé passe une fois par jour."
      : "Ce compte Instagram n'est pas relié par la connexion officielle Meta, qui seule donne ces heures.";
  }
  if (canal.reseau === "TIKTOK") {
    return canal.fournisseur === "NAVIGATEUR"
      ? "Pas encore de mesure : TikTok ne donne ces heures qu'à partir de 100 abonnés, et la fenêtre connectée les lit une fois par jour."
      : "Ce compte TikTok n'est pas relié par une fenêtre connectée, qui seule permet de lire ces heures dans TikTok Studio.";
  }
  if (canal.reseau === "YOUTUBE") return "YouTube ne donne pas ces heures par sa connexion officielle : la lecture dans YouTube Studio n'est pas encore écrite.";
  if (canal.reseau === "LINKEDIN") return "LinkedIn ne montre nulle part les heures de présence des abonnés.";
  if (canal.reseau === "FACEBOOK") return "Meta ne donne plus les heures de présence des abonnés d'une page Facebook.";
  return "Ce canal n'a pas d'heures de présence.";
}

/** Les meilleurs moments de ces comptes, dans leur ordre. */
export async function momentsDesCanaux(canaux: readonly CanalMoments[]): Promise<MomentsCompte[]> {
  if (canaux.length === 0) return [];
  const lignes = await prisma.reglage.findMany({
    where: { cle: { in: canaux.map((c) => cleMoments(c.id)) } },
    select: { cle: true, valeur: true },
  });
  const parCle = new Map(lignes.map((l) => [l.cle, l.valeur]));
  return canaux.map((canal) => {
    const gardes = lireMoments(parCle.get(cleMoments(canal.id)));
    const pourcentages = gardes ? enPourcentages(gardes.grille) : null;
    return {
      canalId: canal.id,
      reseau: canal.reseau,
      libelle: canal.libelle,
      pourcentages,
      source: pourcentages ? gardes!.source : null,
      releveLe: pourcentages ? gardes!.releveLe : null,
      jours: pourcentages ? gardes!.jours : null,
      motif: pourcentages ? null : motifSansMoments(canal),
    };
  });
}
