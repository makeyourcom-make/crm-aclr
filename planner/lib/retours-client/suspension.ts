/**
 * Clients dont un retour suspend la publication (contrat, section 100) : elle ne
 * part plus, et seul un administrateur la remet en route. Il reçoit aussi les
 * e-mails de retour. Liste d'identifiants dans `Reglage`. Pour les autres, un
 * retour n'arrête rien (section 40).
 *
 * Suspendue = programmée, « Modification demandée » : le moteur ne l'envoie pas.
 */
import type { Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { ErreurAcces } from "@planner/lib/erreurs";
import { estEquipe, type Acteur } from "@planner/lib/permissions";

export const CLE_RETOURS_SUSPENDENT = "retours:suspendent";

/** Illisible : on suspend. Mieux vaut une publication qui attend qu'une publication partie malgré un retour. */
export async function retourSuspend(marqueId: string, tx: Prisma.TransactionClient = prisma): Promise<boolean> {
  const ligne = await tx.reglage.findUnique({ where: { cle: CLE_RETOURS_SUSPENDENT }, select: { valeur: true } });
  if (!ligne) return false;
  try {
    const liste: unknown = JSON.parse(ligne.valeur);
    if (Array.isArray(liste)) return liste.includes(marqueId);
  } catch {
    // Signalé juste après.
  }
  console.error(`[retours] ${CLE_RETOURS_SUSPENDENT} est illisible`);
  return true;
}

interface PourSuspension {
  statut: string;
  validation: string;
  marqueId: string;
}

export async function estSuspendue(p: PourSuspension, tx: Prisma.TransactionClient = prisma): Promise<boolean> {
  return p.statut === "PROGRAMME" && p.validation === "MODIFS_DEMANDEES" && (await retourSuspend(p.marqueId, tx));
}

/** Une community manager corrige, mais ne remet pas en route une publication suspendue. */
export async function exigerDroitDeRemettre(acteur: Acteur, p: PourSuspension, tx: Prisma.TransactionClient = prisma): Promise<void> {
  if (!estEquipe(acteur) || acteur.role === "ADMIN" || !(await estSuspendue(p, tx))) return;
  throw new ErreurAcces("interdit", "Le client a fait un retour : seul un administrateur peut remettre cette publication en route.");
}
