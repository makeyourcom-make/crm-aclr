/**
 * Journal d'activité : trace des actions sensibles (connexions, comptes,
 * réglages). Consultable dans les réglages.
 *
 *   await audit("connexion.reussie", { userId: user.id });
 *   await audit("canal.supprime", { userId, entite: "Canal", entiteId: id });
 *
 * Règle d'or : un échec d'écriture du journal ne fait JAMAIS échouer l'action
 * métier. Cette fonction ne lève donc jamais d'erreur.
 * Ne jamais y mettre de secret (mot de passe, jeton, clé).
 */
import type { Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";

export interface OptionsAudit {
  userId?: string | null;
  entite?: string | null;
  entiteId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function audit(action: string, options: OptionsAudit = {}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        userId: options.userId ?? null,
        entite: options.entite ?? null,
        entiteId: options.entiteId ?? null,
        metadata: options.metadata
          ? (JSON.parse(JSON.stringify(options.metadata)) as Prisma.InputJsonValue)
          : undefined,
      },
    });
  } catch {
    // On n'interrompt jamais l'action métier pour un échec de journalisation.
  }
}
