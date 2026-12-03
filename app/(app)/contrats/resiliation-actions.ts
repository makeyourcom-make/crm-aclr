"use server";

/**
 * Traitement des demandes de résiliation émises par les clients depuis le
 * portail. Accès : l'admin (copié sur toutes), ou la commerciale assignée au
 * contrat concerné.
 */
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";

export interface ResiliationActionResult {
  ok?: boolean;
  error?: string;
}

export async function resolveResiliation(
  requestId: string,
  decision: "TRAITEE" | "REFUSEE",
  note?: string,
): Promise<ResiliationActionResult> {
  const user = await requireUser();

  const req = await prisma.resiliationRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      statut: true,
      contract: { select: { assigneAId: true } },
    },
  });
  if (!req) return { error: "Demande introuvable." };
  if (user.role !== "ADMIN" && req.contract.assigneAId !== user.id) {
    return { error: "Accès refusé." };
  }
  if (req.statut !== "EN_ATTENTE") {
    return { error: "Cette demande a déjà été traitée." };
  }

  await prisma.resiliationRequest.update({
    where: { id: requestId },
    data: {
      statut: decision,
      traiteeParId: user.id,
      traiteeLe: new Date(),
      noteInterne: note?.trim() ? note.trim().slice(0, 2000) : null,
    },
  });

  revalidatePath("/");
  return { ok: true };
}
