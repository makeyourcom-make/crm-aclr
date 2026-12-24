"use server";

/** Gestes de la fiche entreprise : tâches et espace Production. */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/db";
import { creerProductionDuContrat } from "@/lib/production/contrat";
import { requireAdmin, requireUser } from "@/lib/session";

const NouvelleTache = z.object({
  prospectId: z.string().min(1),
  titre: z.string().trim().min(1).max(200),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`))),
});

/**
 * Ajoute une tâche dans le planning de la personne connectée, pour cette
 * entreprise. Elle rejoint sa ligne « Autre », créée au besoin : aucune
 * récurrence n'est touchée et rien ne part au client.
 */
export async function ajouterTacheFiche(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const user = await requireUser();
  const p = NouvelleTache.safeParse(input);
  if (!p.success) return { ok: false, error: "Écris la tâche et choisis une date." };
  const { prospectId, titre, date } = p.data;

  const prospect = await prisma.prospect.findUnique({ where: { id: prospectId }, select: { assigneAId: true } });
  if (!prospect || (user.role !== "ADMIN" && prospect.assigneAId !== user.id)) return { ok: false, error: "Accès refusé." };

  const ligne = await prisma.planningLigne.upsert({
    where: { ownerId_prospectId_service: { ownerId: user.id, prospectId, service: "AUTRE" } },
    create: { ownerId: user.id, prospectId, service: "AUTRE", auto: false, libelle: "Tâches du client" },
    update: { actif: true },
    select: { id: true },
  });
  await prisma.planningTache.create({
    data: { ownerId: user.id, ligneId: ligne.id, titre, date: new Date(`${date}T00:00:00.000Z`), dureeMin: 30 },
  });
  revalidatePath(`/prospects/${prospectId}`);
  revalidatePath("/dossiers/planning");
  return { ok: true };
}

/** Crée l'espace Production d'un client signé avant que ce soit automatique. */
export async function creerProductionFiche(prospectId: string): Promise<{ marqueId?: string; error?: string }> {
  await requireAdmin();
  const contrat = await prisma.contract.findFirst({
    where: { prospectId: String(prospectId), statut: { in: ["ACTIF", "SUSPENDU"] } },
    orderBy: [{ statut: "asc" }, { dateDebut: "desc" }],
    select: { id: true },
  });
  if (!contrat) return { error: "Aucun contrat en cours pour cette entreprise." };
  try {
    const r = await creerProductionDuContrat(contrat.id);
    if (!r.ok) return { error: r.erreur };
    revalidatePath(`/prospects/${prospectId}`);
    revalidatePath("/planner/clients");
    return { marqueId: r.marqueId };
  } catch (e) {
    console.error("[production de la fiche]", e);
    return { error: "L'espace Production n'a pas pu être créé. Réessaie." };
  }
}
