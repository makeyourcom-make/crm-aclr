/**
 * Interrupteur du moteur de publication : un seul site le fait tourner.
 *
 * Le réglage `moteur_hote` (base de la Production) vaut « crm » quand c'est ce
 * site. Absent ou différent, les tâches planifiées du CRM répondent « en veille »
 * sans rien faire : deux moteurs ne tournent jamais en même temps.
 */
import "server-only";

import { prisma } from "@planner/lib/db";

export const CLE_MOTEUR = "moteur_hote";

export async function moteurIci(): Promise<boolean> {
  const reglage = await prisma.reglage.findUnique({ where: { cle: CLE_MOTEUR }, select: { valeur: true } });
  return reglage?.valeur === "crm";
}
