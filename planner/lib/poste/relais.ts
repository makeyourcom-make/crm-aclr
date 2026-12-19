/**
 * Fenêtre de relais (décision du propriétaire, 10 décembre 2026 au soir) : une page
 * Facebook réglée sur la connexion officielle Meta part par une fenêtre connectée
 * dès que la publication demande un réglage que seule la fenêtre sait poser
 * (`demandeLaFenetre` de lib/reseaux.ts). La fenêtre de relais est la fenêtre
 * connectée du même réseau déjà rattachée à un autre canal du client (son profil,
 * par exemple) ; s'il y en a plusieurs, aucune n'est choisie à sa place.
 *
 * Depuis le 10 décembre 2026 (« Instagram par fenêtre ok »), un canal resté sur Meta peut
 * aussi porter sa propre fenêtre « en complément » (`Canal.sessionId` sans changer de
 * fournisseur) : elle passe avant toute autre, et c'est la seule voie pour Instagram, où
 * la fenêtre d'un autre canal serait connectée à un autre compte.
 */
import type { Prisma, PrismaClient, Reseau } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";

export interface CanalAvecFenetre {
  reseau: Reseau;
  fournisseur: string | null;
  actif: boolean;
  session: { id: string; statut: string } | null;
}

/**
 * La fenêtre de complément du canal lui-même si elle est connectée ; sinon, pour Facebook,
 * la seule fenêtre connectée de ce réseau parmi les canaux du client ; sinon rien.
 */
export function choisirFenetreDeRelais<S extends { id: string; statut: string }>(
  canaux: readonly (Omit<CanalAvecFenetre, "session"> & { session: S | null })[],
  reseau: Reseau,
  propre: S | null = null,
): S | null {
  if (propre) return propre.statut === "CONNECTE" ? propre : null;
  if (reseau !== "FACEBOOK") return null;
  const connectees = new Map<string, S>();
  for (const canal of canaux) {
    if (canal.reseau !== reseau || canal.fournisseur !== "NAVIGATEUR" || !canal.actif) continue;
    if (canal.session?.statut === "CONNECTE") connectees.set(canal.session.id, canal.session);
  }
  return connectees.size === 1 ? [...connectees.values()][0] : null;
}

/** Fenêtre de relais d'un client pour un réseau, lue en base. */
export async function fenetreDeRelais(
  marqueId: string,
  reseau: Reseau,
  client: Prisma.TransactionClient | PrismaClient = prisma,
  canalId?: string,
): Promise<{ id: string; statut: string; libelle: string } | null> {
  const propre = canalId
    ? ((
        await client.canal.findUnique({
          where: { id: canalId },
          select: { session: { select: { id: true, statut: true, libelle: true } } },
        })
      )?.session ?? null)
    : null;
  if (propre || reseau !== "FACEBOOK") return choisirFenetreDeRelais([], reseau, propre);
  const canaux = await client.canal.findMany({
    where: { marqueId, reseau, fournisseur: "NAVIGATEUR", actif: true, sessionId: { not: null } },
    select: {
      reseau: true,
      fournisseur: true,
      actif: true,
      session: { select: { id: true, statut: true, libelle: true } },
    },
  });
  return choisirFenetreDeRelais(canaux, reseau);
}
