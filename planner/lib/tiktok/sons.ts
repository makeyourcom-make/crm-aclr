/**
 * Bibliothèque de sons de TikTok (contrat, section 14).
 *
 * TikTok n'ouvre sa bibliothèque à aucun outil : elle ne se consulte que dans
 * l'outil d'envoi de TikTok Studio. La lecture passe donc par la fenêtre
 * connectée du compte : le Planner met une demande dans la file du poste
 * (travail CHERCHER_SONS), le poste lit la liste affichée et la rend. Rien
 * n'est publié ni enregistré chez TikTok.
 *
 * Une même recherche refaite dans le quart d'heure reprend la liste déjà lue,
 * sans repasser par la fenêtre.
 */
import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { exigerAccesMarque, type Acteur } from "@planner/lib/permissions";
import { etatPoste, VERSION_POSTE_TRAVAUX, type ChargeFenetre } from "@planner/lib/poste";
import type { LectureSons, OngletSonsTiktok } from "@planner/lib/reseaux";

export interface DemandeSons {
  canalId: string;
  /** Titre ou artiste cherché. Vide : les sons de l'onglet. */
  recherche?: string;
  onglet?: OngletSonsTiktok;
  /** L'écran des photos a sa propre bibliothèque. */
  format?: "VIDEO" | "CARROUSEL";
}

/** Une liste lue il y a moins longtemps est resservie telle quelle. */
export const SONS_EN_MEMOIRE_MINUTES = 15;
/** Une demande que le poste n'a pas prise au bout de ce temps est abandonnée. */
export const DEMANDE_SONS_PERIMEE_MINUTES = 3;
/** Garde-fou : pas plus de tant de lectures de la bibliothèque par compte et par heure. */
export const RECHERCHES_SONS_PAR_HEURE = 40;

const SANS_FENETRE =
  "La bibliothèque de sons de TikTok ne se consulte que dans la fenêtre connectée du compte, et ce compte n'en a pas. Donne le titre exact du son et son artiste.";

const SchemaSons = z.object({
  sons: z
    .array(
      z.object({
        titre: z.string().trim().min(1).max(300),
        artiste: z.string().trim().max(300).nullish(),
        dureeSecondes: z.number().int().min(0).max(36_000).nullish(),
      }),
    )
    .max(60),
});

function memeDemande(charge: unknown, demande: { recherche: string; onglet: OngletSonsTiktok; format: string }): boolean {
  if (typeof charge !== "object" || charge === null) return false;
  const c = charge as Record<string, unknown>;
  return c.recherche === demande.recherche && c.onglet === demande.onglet && c.format === demande.format;
}

/**
 * Demande la lecture de la bibliothèque de sons dans la fenêtre du compte.
 * Rend l'identifiant de la demande, à relire avec `lireSons`.
 */
export async function demanderSons(
  acteur: Acteur,
  demande: DemandeSons,
  maintenant: Date = new Date(),
): Promise<{ travailId: string }> {
  const canal = await prisma.canal.findUnique({
    where: { id: demande.canalId },
    select: {
      id: true,
      marqueId: true,
      reseau: true,
      libelle: true,
      sousType: true,
      identifiantExterne: true,
      urlPublique: true,
      fournisseur: true,
      statutConnexion: true,
      sessionId: true,
    },
  });
  if (!canal) throw new ErreurAcces("introuvable", "Ce compte est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  if (canal.reseau !== "TIKTOK") {
    throw new ErreurMetier("La bibliothèque de sons de TikTok ne se consulte que pour un compte TikTok.");
  }
  if (canal.fournisseur !== "NAVIGATEUR" || !canal.sessionId) throw new ErreurMetier(SANS_FENETRE);
  if (canal.statutConnexion !== "CONNECTE") {
    throw new ErreurMetier(
      "La fenêtre TikTok de ce compte est à reconnecter : la bibliothèque de sons ne peut pas être lue. En attendant, donne le titre exact du son et son artiste.",
    );
  }
  const poste = await etatPoste(maintenant);
  if (!poste.enLigne) {
    throw new ErreurMetier(
      "Le poste des fenêtres est arrêté : la bibliothèque de sons ne peut pas être lue. En attendant, donne le titre exact du son et son artiste.",
    );
  }
  if (Number(poste.version) < VERSION_POSTE_TRAVAUX) {
    throw new ErreurMetier(
      "Le poste des fenêtres est à relancer pour savoir lire la bibliothèque de sons (arrête-le, puis « npm run planner »).",
    );
  }

  const voulu = {
    recherche: (demande.recherche ?? "").trim().slice(0, 100),
    onglet: demande.onglet ?? "POUR_TOI",
    format: demande.format ?? "VIDEO",
  };
  const depuis = new Date(maintenant.getTime() - 60 * 60_000);
  const recents = await prisma.travailPoste.findMany({
    where: { type: "CHERCHER_SONS", canalId: canal.id, createdAt: { gte: depuis } },
    orderBy: { createdAt: "desc" },
    select: { id: true, statut: true, issue: true, charge: true, createdAt: true, termineLe: true },
  });

  // Une demande restée sans réponse ne doit pas partir plus tard, quand plus personne ne l'attend.
  const perimee = new Date(maintenant.getTime() - DEMANDE_SONS_PERIMEE_MINUTES * 60_000);
  const perimees = recents.filter((t) => t.statut === "EN_ATTENTE" && t.createdAt < perimee).map((t) => t.id);
  if (perimees.length > 0) {
    await prisma.travailPoste.updateMany({
      where: { id: { in: perimees }, statut: "EN_ATTENTE" },
      data: {
        statut: "ECHEC",
        termineLe: maintenant,
        issue: "erreur",
        message: "Le poste des fenêtres n'a pas pris cette recherche à temps.",
      },
    });
  }

  const memoire = new Date(maintenant.getTime() - SONS_EN_MEMOIRE_MINUTES * 60_000);
  const reprise = recents.find(
    (t) =>
      !perimees.includes(t.id) &&
      memeDemande(t.charge, voulu) &&
      (t.statut === "EN_ATTENTE" ||
        t.statut === "EN_COURS" ||
        (t.issue === "fait" && (t.termineLe ?? t.createdAt) >= memoire)),
  );
  if (reprise) return { travailId: reprise.id };

  if (recents.length >= RECHERCHES_SONS_PAR_HEURE) {
    throw new ErreurMetier(
      "Beaucoup de recherches de sons ont été faites sur ce compte dans l'heure : attends un peu, pour ne pas alerter TikTok. Tu peux aussi donner le titre exact du son et son artiste.",
    );
  }

  const charge: ChargeFenetre = {
    canalId: canal.id,
    compte: {
      libelle: canal.libelle,
      identifiant: canal.identifiantExterne,
      url: canal.urlPublique,
      sousType: canal.sousType,
    },
    ...voulu,
  };
  const travail = await prisma.travailPoste.create({
    data: {
      type: "CHERCHER_SONS",
      sessionId: canal.sessionId,
      canalId: canal.id,
      // Rien n'est envoyé : la lecture ne fait que regarder la bibliothèque.
      aBlanc: true,
      charge: charge as unknown as Prisma.InputJsonValue,
      createdAt: maintenant,
    },
    select: { id: true },
  });
  return { travailId: travail.id };
}

/** Où en est une lecture demandée, et sa liste de sons quand elle est prête. */
export async function lireSons(acteur: Acteur, travailId: string): Promise<LectureSons> {
  const travail = await prisma.travailPoste.findUnique({
    where: { id: travailId },
    select: { type: true, canalId: true, statut: true, issue: true, message: true, resultat: true },
  });
  if (!travail || travail.type !== "CHERCHER_SONS" || !travail.canalId) {
    throw new ErreurAcces("introuvable", "Cette recherche est introuvable.");
  }
  const canal = await prisma.canal.findUnique({ where: { id: travail.canalId }, select: { marqueId: true } });
  if (!canal) throw new ErreurAcces("introuvable", "Ce compte est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");

  if (travail.statut === "EN_ATTENTE" || travail.statut === "EN_COURS") return { etat: "attente" };
  if (travail.issue !== "fait") {
    return {
      etat: "echec",
      message: `${travail.message ?? "La bibliothèque de sons n'a pas pu être lue."} Tu peux donner le titre exact du son et son artiste.`,
    };
  }
  const lu = SchemaSons.safeParse(travail.resultat);
  if (!lu.success) return { etat: "echec", message: "La liste rendue par la fenêtre TikTok est illisible." };
  return {
    etat: "pret",
    sons: lu.data.sons.map((son) => ({
      titre: son.titre,
      artiste: son.artiste || null,
      dureeSecondes: son.dureeSecondes ?? null,
    })),
  };
}

/**
 * Demande la lecture et attend sa réponse (connecteur de Claude). Au bout de
 * `attenteMs` sans réponse, rend « attente » avec l'identifiant à relire.
 */
export async function chercherSons(
  acteur: Acteur,
  demande: DemandeSons,
  options: { attenteMs?: number; pasMs?: number } = {},
): Promise<LectureSons & { travailId: string }> {
  const { travailId } = await demanderSons(acteur, demande);
  const fin = Date.now() + (options.attenteMs ?? 100_000);
  for (;;) {
    const lecture = await lireSons(acteur, travailId);
    if (lecture.etat !== "attente" || Date.now() >= fin) return { ...lecture, travailId };
    await new Promise((suite) => setTimeout(suite, options.pasMs ?? 2_000));
  }
}
