/**
 * Demandes clients (« Mes demandes » de l'espace client).
 *
 * Une demande crée une tâche dans le planning de production de l'admin
 * (ligne du service concerné si elle existe, sinon ligne « Autre »). Son
 * avancement est LU sur la tâche : rien à synchroniser à la main.
 *   tâche A_FAIRE -> Reçue · EN_COURS / ATTENTE_CLIENT -> En cours ·
 *   FAIT -> Terminée · ABANDONNEE -> Close
 * Toutes les demandes sont incluses dans l'abonnement (décision 19.12.2026).
 */
import "server-only";

import type { PlanningTacheStatut } from "@prisma/client";

import { prisma } from "@/lib/db";
import { addDays, isWorkingDay, todayZurich } from "@/lib/planning/dates";
import { createLigne } from "@/lib/planning/engine";
import type { ServiceCode } from "@/lib/planning/templates";

export const TYPES_DEMANDE = {
  SITE: { libelle: "Mon site internet", service: "SITE" },
  FICHE_GOOGLE: { libelle: "Ma fiche Google", service: "SITE" },
  REFERENCEMENT: { libelle: "Mon référencement", service: "SITE" },
  BLOG: { libelle: "Mon blog, mes actualités", service: "SITE" },
  RESEAUX: { libelle: "Mes réseaux sociaux", service: "RS" },
  PUBLICITE: { libelle: "Ma publicité (Google / Meta)", service: "ADS" },
  AUTRE: { libelle: "Autre chose", service: "AUTRE" },
} as const satisfies Record<string, { libelle: string; service: ServiceCode }>;
export type TypeDemande = keyof typeof TYPES_DEMANDE;

export type StatutDemande = "RECUE" | "EN_COURS" | "TERMINEE" | "CLOTUREE";
export const LIBELLES_STATUT_DEMANDE: Record<StatutDemande, string> = {
  RECUE: "Reçue",
  EN_COURS: "En cours",
  TERMINEE: "Terminée",
  CLOTUREE: "Close",
};

/** Fichier joint par le client à une demande (Vercel Blob public). */
export interface PieceJointe {
  url: string;
  nom: string;
  taille: number;
  type: string;
}
export const PIECES_MAX = 5;

/**
 * Valide les pièces jointes envoyées par le navigateur : seulement des URL de
 * notre Blob public, rangées sous `client-demandes/<prospectId>/` (la route
 * d'envoi n'en délivre pas d'autres). Tout le reste est ignoré.
 */
export function validerPieces(brut: unknown, prospectId: string): PieceJointe[] {
  if (!Array.isArray(brut)) return [];
  const ok: PieceJointe[] = [];
  for (const p of brut.slice(0, PIECES_MAX)) {
    if (!p || typeof p !== "object") continue;
    const { url, nom, taille, type } = p as Record<string, unknown>;
    if (typeof url !== "string" || url.length > 600) continue;
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      continue;
    }
    if (u.protocol !== "https:" || !u.hostname.endsWith(".public.blob.vercel-storage.com")) continue;
    if (!u.pathname.startsWith(`/client-demandes/${prospectId}/`)) continue;
    ok.push({
      url: u.toString(),
      nom: (typeof nom === "string" && nom.trim() ? nom.trim() : "fichier").slice(0, 160),
      taille: typeof taille === "number" && taille >= 0 ? Math.round(taille) : 0,
      type: typeof type === "string" ? type.slice(0, 100) : "",
    });
  }
  return ok;
}

/** Relit la colonne JSON (tolérant : une ligne abîmée donne une liste vide). */
export function lirePieces(json: unknown): PieceJointe[] {
  if (!Array.isArray(json)) return [];
  return json.filter(
    (p): p is PieceJointe =>
      !!p && typeof p === "object" && typeof (p as PieceJointe).url === "string" && typeof (p as PieceJointe).nom === "string",
  );
}

export function statutDepuisTache(
  t: PlanningTacheStatut | null | undefined,
  stocke: string,
): StatutDemande {
  switch (t) {
    case "A_FAIRE":
      return "RECUE";
    case "EN_COURS":
    case "ATTENTE_CLIENT":
      return "EN_COURS";
    case "FAIT":
      return "TERMINEE";
    case "ABANDONNEE":
      return "CLOTUREE";
    default:
      return (
        ["RECUE", "EN_COURS", "TERMINEE", "CLOTUREE"].includes(stocke)
          ? stocke
          : "RECUE"
      ) as StatutDemande;
  }
}

/** Prochain jour ouvré (lun-ven hors fériés), à partir de demain. */
function prochainJourOuvre(depuis = todayZurich()): Date {
  let d = addDays(depuis, 1);
  while (!isWorkingDay(d)) d = addDays(d, 1);
  return d;
}

/**
 * Crée la tâche de production d'une demande. Propriétaire : le planning de
 * l'admin qui suit déjà ce client, sinon le premier admin actif.
 */
export async function creerTacheDemande(demande: {
  id: string;
  prospectId: string;
  type: TypeDemande;
  message: string;
  pieces?: PieceJointe[];
}): Promise<string | null> {
  const service = TYPES_DEMANDE[demande.type].service as ServiceCode;
  const lignes = await prisma.planningLigne.findMany({
    where: {
      prospectId: demande.prospectId,
      actif: true,
      owner: { isActive: true },
    },
    select: {
      id: true,
      service: true,
      ownerId: true,
      owner: { select: { role: true } },
    },
  });
  const parAdmin = lignes.filter((l) => l.owner.role === "ADMIN");
  let ligne =
    parAdmin.find((l) => l.service === service) ??
    lignes.find((l) => l.service === service) ??
    parAdmin.find((l) => l.service === "AUTRE") ??
    null;

  if (!ligne) {
    const ownerId =
      parAdmin[0]?.ownerId ??
      (
        await prisma.user.findFirst({
          where: { role: "ADMIN", isActive: true },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        })
      )?.id;
    if (!ownerId) return null;
    await createLigne(ownerId, demande.prospectId, "AUTRE", {
      auto: false,
      libelle: "Demandes du client",
    });
    const l = await prisma.planningLigne.findUnique({
      where: {
        ownerId_prospectId_service: {
          ownerId,
          prospectId: demande.prospectId,
          service: "AUTRE",
        },
      },
      select: {
        id: true,
        service: true,
        ownerId: true,
        owner: { select: { role: true } },
      },
    });
    if (!l) return null;
    ligne = l;
  }

  const extrait = demande.message.replace(/\s+/g, " ").trim().slice(0, 90);
  const tache = await prisma.planningTache.create({
    data: {
      ownerId: ligne.ownerId,
      ligneId: ligne.id,
      titre:
        `Demande client - ${TYPES_DEMANDE[demande.type].libelle} : ${extrait}`.slice(
          0,
          200,
        ),
      date: prochainJourOuvre(),
      dureeMin: 30,
      notes: [
        demande.message.slice(0, 3000),
        ...(demande.pieces?.length
          ? ["", "Pièces jointes :", ...demande.pieces.map((p) => `- ${p.nom} : ${p.url}`)]
          : []),
      ].join("\n"),
    },
    select: { id: true },
  });
  await prisma.clientDemande.update({
    where: { id: demande.id },
    data: { planningTacheId: tache.id },
  });
  return tache.id;
}

export interface DemandeVue {
  id: string;
  createdAt: string;
  type: TypeDemande;
  typeLibelle: string;
  message: string;
  pieces: PieceJointe[];
  statut: StatutDemande;
  statutLibelle: string;
  reponse: string | null;
  termineeLe: string | null;
  tacheDate: string | null;
}

const SELECT = {
  id: true,
  createdAt: true,
  type: true,
  message: true,
  piecesJointes: true,
  statut: true,
  reponse: true,
  termineeLe: true,
  planningTache: { select: { statut: true, faitLe: true, date: true } },
} as const;

type Ligne = {
  id: string;
  createdAt: Date;
  type: string;
  message: string;
  piecesJointes: unknown;
  statut: string;
  reponse: string | null;
  termineeLe: Date | null;
  planningTache: {
    statut: PlanningTacheStatut;
    faitLe: Date | null;
    date: Date;
  } | null;
};

export function versVue(d: Ligne): DemandeVue {
  const type = (d.type in TYPES_DEMANDE ? d.type : "AUTRE") as TypeDemande;
  const statut = statutDepuisTache(d.planningTache?.statut, d.statut);
  const fin = d.planningTache?.faitLe ?? d.termineeLe;
  return {
    id: d.id,
    createdAt: d.createdAt.toISOString(),
    type,
    typeLibelle: TYPES_DEMANDE[type].libelle,
    message: d.message,
    pieces: lirePieces(d.piecesJointes),
    statut,
    statutLibelle: LIBELLES_STATUT_DEMANDE[statut],
    reponse: d.reponse,
    termineeLe: statut === "TERMINEE" && fin ? fin.toISOString() : null,
    tacheDate: d.planningTache?.date.toISOString() ?? null,
  };
}

export async function demandesDuClient(
  prospectIds: string[],
): Promise<(DemandeVue & { prospectId: string })[]> {
  const rows = await prisma.clientDemande.findMany({
    where: { prospectId: { in: prospectIds } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { ...SELECT, prospectId: true },
  });
  return rows.map((r) => ({ ...versVue(r), prospectId: r.prospectId }));
}

export async function demandesEquipe(filtre: "ouvertes" | "toutes") {
  const rows = await prisma.clientDemande.findMany({
    where:
      filtre === "ouvertes"
        ? {
            OR: [
              {
                planningTache: {
                  statut: { in: ["A_FAIRE", "EN_COURS", "ATTENTE_CLIENT"] },
                },
              },
              { planningTacheId: null, statut: { in: ["RECUE", "EN_COURS"] } },
            ],
          }
        : {},
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      ...SELECT,
      prospect: { select: { id: true, raisonSociale: true } },
      clientAccount: { select: { email: true } },
      planningTacheId: true,
    },
  });
  return rows.map((r) => ({
    ...versVue(r),
    prospectId: r.prospect.id,
    raisonSociale: r.prospect.raisonSociale,
    email: r.clientAccount?.email ?? null,
    planningTacheId: r.planningTacheId,
  }));
}

export async function nombreDemandesOuvertes(): Promise<number> {
  return prisma.clientDemande.count({
    where: {
      OR: [
        {
          planningTache: {
            statut: { in: ["A_FAIRE", "EN_COURS", "ATTENTE_CLIENT"] },
          },
        },
        { planningTacheId: null, statut: { in: ["RECUE", "EN_COURS"] } },
      ],
    },
  });
}
