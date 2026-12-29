/**
 * Avis de la Production sur le téléphone et l'ordinateur de la personne (notifications du CRM).
 * Appelé par planner/lib/creation/avis.ts, branché par scripts/sync-planner.mjs.
 */
import "server-only";

import { cheminDansLeCrm } from "@/lib/adresses-planner";
import { prisma } from "@/lib/db";
import { sendPushToUser } from "@/lib/push";

export async function envoyerAvisProduction(avis: { email: string; titre: string; texte: string; chemin: string; cle: string }): Promise<void> {
  const user = await prisma.user.findFirst({ where: { email: { equals: avis.email, mode: "insensitive" }, isActive: true }, select: { id: true } });
  if (!user) return;
  await sendPushToUser(user.id, { title: avis.titre, body: avis.texte, url: cheminDansLeCrm(avis.chemin), tag: avis.cle });
}
