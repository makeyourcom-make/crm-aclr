"use server";

/**
 * Traitement des questions/messages envoyés par les clients depuis l'espace
 * client. Accès : l'admin (copié sur tout), ou la commerciale assignée à
 * l'entreprise concernée.
 */
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";

export async function resolveClientMessage(
  id: string,
): Promise<{ ok?: boolean; error?: string }> {
  const user = await requireUser();
  const msg = await prisma.clientMessage.findUnique({
    where: { id },
    select: { statut: true, prospect: { select: { assigneAId: true } } },
  });
  if (!msg) return { error: "Message introuvable." };
  if (user.role !== "ADMIN" && msg.prospect.assigneAId !== user.id) {
    return { error: "Accès refusé." };
  }
  if (msg.statut !== "EN_ATTENTE") return { error: "Déjà traité." };

  await prisma.clientMessage.update({
    where: { id },
    data: { statut: "TRAITE", traiteeParId: user.id, traiteeLe: new Date() },
  });
  revalidatePath("/");
  return { ok: true };
}
