/**
 * Un retour du client arrête la publication (contrat, section 100), chez tous les
 * clients : elle ne part plus, et seul un administrateur la remet en route.
 * Exception : les clients de `retours:cm-valide`, dont la community manager décide seule.
 *
 * Arrêtée = « Modification demandée » et retour encore ouvert : le moteur ne l'envoie pas.
 */
import type { Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { ErreurAcces } from "@planner/lib/erreurs";
import { estEquipe, type Acteur } from "@planner/lib/permissions";
import { cleRetour } from "@planner/lib/retours-client/etat";

export const CLE_CM_VALIDE = "retours:cm-valide";

interface PourSuspension {
  id: string;
  statut: string;
  validation: string;
  marqueId: string;
}

async function lireReglage(cle: string, tx: Prisma.TransactionClient): Promise<unknown> {
  const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
  if (!ligne) return null;
  try {
    return JSON.parse(ligne.valeur);
  } catch {
    console.error(`[retours] ${cle} est illisible`);
    return null;
  }
}

async function retenue(p: PourSuspension, tx: Prisma.TransactionClient): Promise<boolean> {
  if (p.validation !== "MODIFS_DEMANDEES") return false;
  const retour = (await lireReglage(cleRetour(p.id), tx)) as { ouvert?: unknown } | null;
  return retour?.ouvert === true;
}

export async function estSuspendue(p: PourSuspension, tx: Prisma.TransactionClient = prisma): Promise<boolean> {
  return p.statut === "PROGRAMME" && (await retenue(p, tx));
}

/** Une community manager corrige, mais ne remet pas en route une publication arrêtée (même repassée en brouillon). */
export async function exigerDroitDeRemettre(acteur: Acteur, p: PourSuspension, tx: Prisma.TransactionClient = prisma): Promise<void> {
  if (!estEquipe(acteur) || acteur.role === "ADMIN" || !(await retenue(p, tx))) return;
  const clients = await lireReglage(CLE_CM_VALIDE, tx);
  if (Array.isArray(clients) && clients.includes(p.marqueId)) return;
  throw new ErreurAcces("interdit", "Le client a fait un retour : seul un administrateur peut remettre cette publication en route.");
}
