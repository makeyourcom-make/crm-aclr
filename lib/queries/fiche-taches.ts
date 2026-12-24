/**
 * « Ce qui reste à faire » d'une entreprise : tâches du planning (demandes du
 * client comprises) et projets encore ouverts, dans une seule liste.
 *
 * Cloisonnement : comme dans le planning, une commerciale ne lit que les tâches
 * qui sont à elle ou qu'on lui a confiées ; l'admin lit tout. L'accès à la fiche
 * elle-même est contrôlé avant l'affichage (getProspectById).
 */
import "server-only";

import type { DossierStatut, PlanningTacheStatut } from "@prisma/client";

import { zurichDayKey, zurichStartOfDay } from "@/components/prospects/zurich-format";
import { prisma } from "@/lib/db";
import { getDossierStatutLabel } from "@/lib/dossiers";
import { addDays, todayZurich } from "@/lib/planning/dates";
import type { SessionUser } from "@/lib/session";

/** Le planning est rempli douze mois à l'avance : la fiche montre le mois qui vient. */
const HORIZON_JOURS = 31;
const OUVERTS: PlanningTacheStatut[] = ["A_FAIRE", "EN_COURS", "ATTENTE_CLIENT"];

export interface TacheFiche {
  id: string;
  sorte: "tache" | "projet";
  titre: string;
  /** AAAA-MM-JJ */
  date: string | null;
  retard: boolean;
  fait: boolean;
  /** Vient de « Mes demandes » de l'espace client. */
  demande: boolean;
  /** Statut avant de cocher, pour pouvoir décocher. */
  statut: string;
  /** Précision utile (« En attente », « Attend le client »). */
  etat: string | null;
  qui: string | null;
  modifiable: boolean;
  href: string;
}

export async function tachesDeLaFiche(user: SessionUser, prospectId: string): Promise<{ taches: TacheFiche[]; demandeIds: string[] }> {
  const admin = user.role === "ADMIN";
  const aujourdhui = todayZurich();
  const cle = aujourdhui.toISOString().slice(0, 10);
  const matin = zurichStartOfDay(Date.now());

  const [planning, projets] = await Promise.all([
    prisma.planningTache.findMany({
      where: {
        ligne: { prospectId, actif: true },
        ...(admin ? {} : { OR: [{ ownerId: user.id }, { assigneeId: user.id }] }),
        AND: [
          {
            OR: [
              { statut: { in: OUVERTS }, date: { lte: addDays(aujourdhui, HORIZON_JOURS) } },
              // Cochée aujourd'hui : elle reste visible, pour pouvoir la décocher.
              { statut: "FAIT", faitLe: { gte: matin } },
            ],
          },
        ],
      },
      select: {
        id: true, titre: true, date: true, statut: true, ownerId: true, assigneeId: true,
        owner: { select: { name: true } },
        assignee: { select: { name: true } },
        demande: { select: { id: true } },
      },
      orderBy: { date: "asc" },
    }),
    prisma.dossier.findMany({
      where: { prospectId, OR: [{ statut: { not: "TERMINE" } }, { statut: "TERMINE", termineLe: { gte: matin } }] },
      select: { id: true, titre: true, statut: true, echeance: true, assigneAId: true, creeParId: true, assigneA: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const taches: TacheFiche[] = [
    ...planning.map((t) => {
      const date = t.date.toISOString().slice(0, 10);
      const fait = t.statut === "FAIT";
      return {
        id: t.id,
        sorte: "tache" as const,
        titre: t.titre.replace(/^Demande client - /, ""),
        date,
        retard: !fait && date < cle,
        fait,
        demande: !!t.demande,
        statut: t.statut,
        etat: t.statut === "EN_COURS" ? "En cours" : t.statut === "ATTENTE_CLIENT" ? "Attend le client" : null,
        qui: (t.assignee ?? t.owner).name.split(" ")[0] ?? null,
        modifiable: true,
        href: "/dossiers/planning",
      };
    }),
    ...projets.map((d) => {
      const date = d.echeance ? zurichDayKey(d.echeance) : null;
      const fait = d.statut === "TERMINE";
      return {
        id: d.id,
        sorte: "projet" as const,
        titre: d.titre,
        date,
        retard: !fait && !!date && date < cle,
        fait,
        demande: false,
        statut: d.statut as string,
        etat: d.statut === "A_FAIRE" || fait ? null : getDossierStatutLabel(d.statut as DossierStatut),
        qui: d.assigneA.name.split(" ")[0] ?? null,
        // Mêmes droits que le tableau des projets (assertCanAccessDossier).
        modifiable: admin || d.assigneAId === user.id || d.creeParId === user.id,
        href: admin ? `/dossiers?espace=${d.assigneAId}` : "/dossiers",
      };
    }),
  ];
  taches.sort((a, b) => Number(a.fait) - Number(b.fait) || (a.date ?? "9999").localeCompare(b.date ?? "9999"));
  return { taches, demandeIds: planning.flatMap((t) => (t.demande ? [t.demande.id] : [])) };
}
