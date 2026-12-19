/**
 * Regarder les vidéos virales dans la fenêtre TikTok du client (contrat, section 46).
 *
 *   demanderRegards(acteur, saisie)   met des vidéos dans la file du poste, 10 par jour au plus
 *   integrerRegard(travailId)         le poste a fini : le relevé est rangé avec la vidéo
 *   voirRegard(acteur, saisie)        la planche d'images et le relevé, pour écrire la recette
 *
 * Le travail est un SUIVRE_ACTIVITE de mode « regarder », sans `canalId` : il passe
 * après les publications et ne compte pas comme un passage de suivi du compte.
 * Lecture seule : ni « J'aime », ni commentaire, ni fichier vidéo enregistré.
 */
import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { localVersUtc } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { ErreurMetier } from "@planner/lib/erreurs";
import type { Acteur } from "@planner/lib/permissions";
import { etatPoste, VERSION_POSTE_TRAVAUX } from "@planner/lib/poste";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { changerTendances, etatTendances, exigerEquipeSur, valider } from "@planner/lib/tendances";
import { REGARDS_PAR_JOUR, type VideoVirale } from "@planner/lib/tendances/regles";

/** Les planches pèsent lourd : elles s'effacent après ce délai, la recette reste. */
export const PLANCHES_JOURS = 30;

const id = z.string().trim().min(1).max(80);
const SchemaDemande = z.object({ marqueId: id, videoIds: z.array(id).min(1).max(REGARDS_PAR_JOUR).optional() });
const SchemaVoir = z.object({ marqueId: id, videoId: id });
const SchemaDonnees = z.object({
  videoId: z.string(),
  vuSecondes: z.number().min(0).max(36_000),
  couvertureLue: z.boolean(),
  son: z.object({ titre: z.string().nullable(), artiste: z.string().nullable(), original: z.boolean().nullable() }),
  coupes: z.array(z.number()).max(200),
});

const regardsDe = (marqueId: string) =>
  ({
    type: "SUIVRE_ACTIVITE",
    AND: [{ charge: { path: ["mode"], equals: "regarder" } }, { charge: { path: ["marqueId"], equals: marqueId } }],
  }) satisfies Prisma.TravailPosteWhereInput;

/** Les plus utiles d'abord : beaucoup de vues, vidéo courte, jamais regardée ni écartée. */
function aRegarder(videos: VideoVirale[]): VideoVirale[] {
  return videos
    .filter((v) => v.reseau === "TIKTOK" && !v.ecartee && !v.releve && !v.echecRegard && (v.dureeSecondes ?? 0) <= 60)
    .sort((a, b) => b.vues - a.vues);
}

export async function demanderRegards(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()) {
  const s = valider(SchemaDemande, saisie);
  await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  const canal = await prisma.canal.findFirst({
    where: { marqueId: s.marqueId, reseau: "TIKTOK", actif: true, fournisseur: "NAVIGATEUR", statutConnexion: "CONNECTE", sessionId: { not: null } },
    orderBy: { id: "asc" },
    select: { id: true, sessionId: true, libelle: true, identifiantExterne: true, urlPublique: true, sousType: true },
  });
  if (!canal?.sessionId) throw new ErreurMetier("Ce client n'a pas de fenêtre TikTok connectée : les vidéos ne peuvent pas être regardées.");
  const poste = await etatPoste(maintenant);
  // Poste en veille (il se réveille à 6h20) : les demandes attendent dans la file et partent à son retour.
  if (!poste.version || Number(poste.version) < VERSION_POSTE_TRAVAUX) throw new ErreurMetier("Le poste des fenêtres n'est pas installé : les vidéos ne peuvent pas être regardées.");

  const { videos } = await etatTendances(acteur, s.marqueId);
  const voulues = s.videoIds
    ? s.videoIds.map((v) => {
        const video = videos.find((x) => x.id === v);
        if (!video || video.reseau !== "TIKTOK") throw new ErreurMetier(`« ${v} » n'est pas une vidéo TikTok repérée pour ce client.`);
        return video;
      })
    : aRegarder(videos);

  const jour = localVersUtc(`${cleDuJour(maintenant)}T00:00`, FUSEAU_PAR_DEFAUT);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`regards:${s.marqueId}`}))`;
    await tx.travailPoste.updateMany({
      where: { ...regardsDe(s.marqueId), preuve: { not: null }, createdAt: { lt: new Date(maintenant.getTime() - PLANCHES_JOURS * 86_400_000) } },
      data: { preuve: null },
    });
    const faits = await tx.travailPoste.findMany({ where: { ...regardsDe(s.marqueId), createdAt: { gte: jour } }, select: { statut: true, issue: true, charge: true } });
    // TikTok a demandé une vérification aujourd'hui : on n'insiste pas.
    if (faits.some((t) => t.issue === "intervention")) throw new ErreurMetier("TikTok a demandé une vérification dans cette fenêtre aujourd'hui : plus aucune vidéo n'y sera regardée avant demain.");
    const enFile = new Set(
      faits.filter((t) => t.statut === "EN_ATTENTE" || t.statut === "EN_COURS").map((t) => (t.charge as { video?: { id?: string } } | null)?.video?.id),
    );
    const places = Math.max(0, REGARDS_PAR_JOUR - faits.length);
    const choisies = voulues.filter((v) => !enFile.has(v.id)).slice(0, places);
    for (const v of choisies) {
      await tx.travailPoste.create({
        data: {
          type: "SUIVRE_ACTIVITE",
          sessionId: canal.sessionId!,
          aBlanc: true,
          charge: {
            mode: "regarder",
            marqueId: s.marqueId,
            compte: { libelle: canal.libelle, identifiant: canal.identifiantExterne, url: canal.urlPublique, sousType: canal.sousType },
            video: { id: v.id, url: v.url },
          },
        },
      });
    }
    return {
      demandees: choisies.map((v) => v.id),
      dejaEnFile: enFile.size,
      resteAujourdhui: places - choisies.length,
      ...(poste.enLigne ? {} : { note: "L'ordinateur dort : les vidéos seront regardées à son réveil, vers 6h20." }),
    };
  });
}

/** Range le relevé rendu par le poste. Sans effet pour un autre travail. */
export async function integrerRegard(travailId: string, maintenant: Date = new Date()): Promise<void> {
  const travail = await prisma.travailPoste.findUnique({
    where: { id: travailId },
    select: { type: true, issue: true, charge: true, resultat: true, sessionId: true, message: true },
  });
  const charge = travail?.charge as { mode?: string; marqueId?: string; video?: { id?: string } } | null | undefined;
  if (travail?.type !== "SUIVRE_ACTIVITE" || charge?.mode !== "regarder" || !charge.marqueId || !charge.video?.id) return;

  if (travail.issue === "intervention") {
    await prisma.travailPoste.updateMany({
      where: { type: "SUIVRE_ACTIVITE", charge: { path: ["mode"], equals: "regarder" }, sessionId: travail.sessionId, statut: "EN_ATTENTE" },
      data: { statut: "ANNULE", termineLe: maintenant, message: "TikTok a demandé une vérification : les autres vidéos n'ont pas été regardées." },
    });
    return;
  }
  const lu = travail.issue === "fait" ? SchemaDonnees.safeParse(travail.resultat) : null;
  // Le client a pu être effacé entre-temps : sa liste n'est pas recréée.
  await changerTendances(null, charge.marqueId, (avant) => ({
    ...avant,
    videos: avant.videos.map((v) => {
      if (v.id !== charge.video!.id) return v;
      if (!lu?.success || lu.data.videoId !== v.id) return { ...v, echecRegard: travail.message ?? "La vidéo n'a pas pu être regardée." };
      const { vuSecondes, couvertureLue, son, coupes } = lu.data;
      return { ...v, echecRegard: null, releve: { le: maintenant.toISOString(), travailId, vuSecondes, couvertureLue, son, coupes } };
    }),
  }));
}

export async function voirRegard(acteur: Acteur, saisie: unknown) {
  const s = valider(SchemaVoir, saisie);
  const { videos } = await etatTendances(acteur, s.marqueId);
  const video = videos.find((v) => v.id === s.videoId);
  if (!video) throw new ErreurMetier("Cette vidéo n'est pas dans les tendances de ce client.");
  if (!video.releve) throw new ErreurMetier(video.echecRegard ?? "Cette vidéo n'a pas encore été regardée : demande-le avec regarder_videos.");
  const travail = await prisma.travailPoste.findUnique({ where: { id: video.releve.travailId }, select: { preuve: true } });
  if (!travail?.preuve) throw new ErreurMetier("Les images de cette vidéo ont été effacées. Demande à la regarder à nouveau.");
  return { video, planche: Buffer.from(travail.preuve).toString("base64") };
}
