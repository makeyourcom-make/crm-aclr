/**
 * Posts programmés à l'avance chez LinkedIn et TikTok, par la fenêtre connectée (contrat, sections 37 et 38).
 *
 * Un seul travail du poste par cible et par essai ; son étape est le `format` de sa charge :
 *
 *   PROGRAMMER_PUBLICATION ─► CONFIRMER_PUBLICATION ─► fait (publie)
 *            └─ plus le temps, ou le réseau ne le permet pas ─► format d'origine, à l'heure prévue
 *
 * Ces deux formats n'existent que pour le poste : un parcours plus ancien les refuse et ne
 * publie rien, il ne peut donc jamais publier un post trop tôt.
 *
 * Ce qui évite un double ou un post parti malgré une annulation : la publication, le mode et
 * l'essai à blanc sont relus juste avant le clic final (`accorderProgrammation`). Coupure avant
 * cet accord : rien n'est parti, le travail est repris ; après : « à vérifier ».
 */
import { Prisma, type TravailPoste } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import type { ContexteCible } from "@planner/lib/fournisseurs/types";
import { instantSql } from "@planner/lib/moteur/sql";
import { modePublicationActif } from "@planner/lib/reglages";

export const FORMAT_PROGRAMMER = "PROGRAMMER_PUBLICATION";
export const FORMAT_CONFIRMER = "CONFIRMER_PUBLICATION";

const MINUTE = 60_000;
/** Remis à la fenêtre jusqu'à trois jours à l'avance : un week-end ordinateur éteint ne gêne pas. */
export const AVANCE_FENETRE_MINUTES = 3 * 24 * 60;
export const CONFIRMATION_FENETRE_MINUTES = 3 * 24 * 60;
/** LinkedIn demande 10 minutes au moins, TikTok 15 ; le reste laisse le temps de remplir. En dessous : départ à l'heure. */
export const MARGE_PROGRAMMATION_MINUTES = 30;
/** Poste absent jusque-là après l'heure prévue : on renonce, rien n'est parti. */
export const RETARD_MAX_MINUTES = 60;
const PRISES_MAX = 3;
const CONTROLES_MAX = 6;
const PAS_CONTROLE = 15 * MINUTE;
/** En dessous, le post ne serait pas reconnu à coup sûr dans la liste du réseau. */
const TEXTE_MINIMUM = 15;

type Charge = Record<string, unknown> & { format?: string; formatFinal?: string; nomReseau?: string; heurePrevue?: string; prises?: number; controles?: number };
export const chargeDe = (t: { charge: Prisma.JsonValue }): Charge =>
  t.charge && typeof t.charge === "object" && !Array.isArray(t.charge) ? (t.charge as Charge) : {};
const json = (charge: Charge) => charge as unknown as Prisma.InputJsonValue;

/**
 * Ce post peut-il être déposé d'avance chez le réseau ? Post sans texte : non. LinkedIn : ni sondage ni
 * document. TikTok : seulement aux minutes rondes (de cinq en cinq), les seules que son site propose.
 */
export function programmableEnAvance(ctx: ContexteCible): boolean {
  const { reseau } = ctx.canal;
  const { format, options } = ctx.cible;
  const accepte =
    (reseau === "LINKEDIN" && format === "PUBLICATION" && !options.linkedin?.sondage) ||
    (reseau === "TIKTOK" && (format === "VIDEO" || format === "CARROUSEL") && ctx.publication.dateProgrammee.getTime() % (5 * MINUTE) === 0);
  return (
    accepte &&
    ctx.textePublie &&
    ctx.texte.trim().length >= TEXTE_MINIMUM &&
    ctx.publication.dateProgrammee.getTime() - ctx.maintenant.getTime() > MARGE_PROGRAMMATION_MINUTES * MINUTE
  );
}

/** Trop tard pour programmer chez le réseau : ces posts partiront de la fenêtre, à l'heure. */
export async function rabattreEnRetard(maintenant: Date, seulement: Prisma.Sql = Prisma.empty): Promise<void> {
  const limite = new Date(maintenant.getTime() + MARGE_PROGRAMMATION_MINUTES * MINUTE);
  await prisma.$executeRaw(Prisma.sql`
    UPDATE travaux_poste t2
       SET charge = jsonb_set(t2.charge, '{format}', coalesce(t2.charge->'formatFinal', '"PUBLICATION"'::jsonb)),
           "pasAvant" = ((t2.charge->>'heurePrevue')::timestamptz AT TIME ZONE 'UTC')
     WHERE t2.statut = 'EN_ATTENTE' AND t2.type = 'PUBLIER'
       AND t2.charge->>'format' = ${FORMAT_PROGRAMMER}
       AND ((t2.charge->>'heurePrevue')::timestamptz AT TIME ZONE 'UTC') <= ${instantSql(limite)}
       ${seulement}
  `);
}

/** À la prise : le poste reçoit l'identifiant du travail, pour demander l'accord avant le clic. */
export async function marquerPrise(travail: TravailPoste): Promise<Prisma.JsonValue> {
  const charge = chargeDe(travail);
  if (charge.format !== FORMAT_PROGRAMMER) return travail.charge;
  const suite = { ...charge, travailId: travail.id, prises: (charge.prises ?? 0) + 1 };
  await prisma.travailPoste.update({ where: { id: travail.id }, data: { charge: json(suite), resultat: Prisma.DbNull } });
  return suite as unknown as Prisma.JsonValue;
}

/** Remet en file un contrôle sans réponse, ou s'arrête et demande de regarder. */
async function recontroler(t: TravailPoste, charge: Charge, maintenant: Date): Promise<void> {
  const controles = (charge.controles ?? 0) + 1;
  const fini = controles >= CONTROLES_MAX;
  await prisma.travailPoste.updateMany({
    where: { id: t.id, statut: "EN_COURS" },
    data: fini
      ? {
          statut: "ECHEC",
          termineLe: maintenant,
          issue: "a_verifier",
          message: `Ce post a été programmé chez ${charge.nomReseau ?? "LinkedIn"}, mais il n'a pas été retrouvé en ligne après l'heure prévue. Regarde sur ${charge.nomReseau ?? "LinkedIn"} : s'il y est, n'y touche plus ; s'il est encore dans les posts programmés, supprime-le là-bas avant de relancer l'envoi.`,
        }
      : {
          statut: "EN_ATTENTE",
          prisLe: null,
          pasAvant: new Date(maintenant.getTime() + PAS_CONTROLE),
          charge: json({ ...charge, controles }),
        },
  });
}

/**
 * Travail interrompu (poste arrêté en plein parcours). Vrai s'il a été repris ici ; faux s'il
 * faut l'arrêter en « à vérifier », comme toute publication interrompue.
 */
export async function reprendreInterrompu(t: TravailPoste, maintenant: Date): Promise<boolean> {
  const charge = chargeDe(t);
  if (charge.format === FORMAT_CONFIRMER) {
    // Le premier commentaire est peut-être déjà posté : il n'est jamais retenté.
    await recontroler(t, { ...charge, premierCommentaire: null }, maintenant);
    return true;
  }
  if (charge.format !== FORMAT_PROGRAMMER || t.resultat !== null) return false;
  if ((charge.prises ?? 0) >= PRISES_MAX) {
    await prisma.travailPoste.updateMany({
      where: { id: t.id, statut: "EN_COURS" },
      data: {
        statut: "ECHEC",
        termineLe: maintenant,
        issue: "erreur",
        message: "Le poste s'est arrêté trois fois pendant le remplissage. Rien n'est parti. Relance l'envoi.",
      },
    });
    return true;
  }
  // `resultat` relu dans la condition : un accord donné entre-temps l'emporte.
  const repris = await prisma.travailPoste.updateMany({
    where: { id: t.id, statut: "EN_COURS", resultat: { equals: Prisma.DbNull } },
    data: { statut: "EN_ATTENTE", prisLe: null },
  });
  return repris.count === 1;
}

/** Dernière question avant le clic sur « Programmer ». Faux : la fenêtre se referme sans rien envoyer. */
export async function accorderProgrammation(travailId: string, maintenant: Date = new Date()): Promise<boolean> {
  const t = await prisma.travailPoste.findUnique({ where: { id: travailId } });
  if (!t?.cibleId || t.statut !== "EN_COURS" || t.aBlanc || t.resultat !== null) return false;
  const charge = chargeDe(t);
  if (charge.format !== FORMAT_PROGRAMMER) return false;
  const cible = await prisma.cible.findUnique({
    where: { id: t.cibleId },
    select: {
      statut: true,
      idExterne: true,
      canal: { select: { aBlanc: true, actif: true, sessionId: true } },
      publication: { select: { statut: true, dateProgrammee: true, marque: { select: { archive: true } } } },
    },
  });
  if (!cible || cible.statut !== "ENVOYE" || cible.idExterne !== t.id) return false;
  if (cible.publication.statut === "ANNULE" || cible.publication.marque.archive) return false;
  if (cible.publication.dateProgrammee?.toISOString() !== charge.heurePrevue) return false;
  if (!cible.canal.actif || cible.canal.aBlanc || cible.canal.sessionId !== t.sessionId) return false;
  if ((await modePublicationActif()) !== "reel") return false;
  const accord = await prisma.travailPoste.updateMany({
    where: { id: t.id, statut: "EN_COURS", resultat: { equals: Prisma.DbNull } },
    data: { resultat: { accordLe: maintenant.toISOString() } },
  });
  return accord.count === 1;
}

/**
 * Range le résultat d'une étape qui n'est pas la dernière. Vrai si le travail continue ;
 * faux si le résultat clôt le travail, comme pour toute publication.
 */
export async function poursuivre(t: TravailPoste, issue: string, preuve: Uint8Array<ArrayBuffer> | null, maintenant: Date): Promise<boolean> {
  const charge = chargeDe(t);
  const prevue = new Date(charge.heurePrevue ?? maintenant);
  if (charge.format === FORMAT_PROGRAMMER && issue === "programme") {
    await prisma.travailPoste.updateMany({
      where: { id: t.id, statut: "EN_COURS" },
      data: {
        statut: "EN_ATTENTE",
        prisLe: null,
        issue,
        pasAvant: new Date(prevue.getTime() + 3 * MINUTE),
        charge: json({ ...charge, format: FORMAT_CONFIRMER, medias: [], controles: 0, programmeLe: maintenant.toISOString() }),
        ...(preuve ? { preuve } : {}),
      },
    });
    return true;
  }
  if (charge.format === FORMAT_PROGRAMMER && issue === "non_programmable") {
    await prisma.travailPoste.updateMany({
      where: { id: t.id, statut: "EN_COURS" },
      data: { statut: "EN_ATTENTE", prisLe: null, pasAvant: prevue, charge: json({ ...charge, format: charge.formatFinal ?? "PUBLICATION" }) },
    });
    return true;
  }
  if (charge.format === FORMAT_CONFIRMER && issue !== "publie") {
    await recontroler(t, charge, maintenant);
    return true;
  }
  return false;
}
