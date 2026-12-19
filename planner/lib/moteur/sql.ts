/**
 * Petits morceaux de SQL partagés par les requêtes du moteur.
 */
import { Prisma } from "@myc/planner-prisma";

/**
 * Un instant, comparable aux colonnes de date (stockées en UTC, sans fuseau).
 * Passé en texte ISO puis converti : le résultat ne dépend ni du fuseau de la
 * session PostgreSQL ni de celui de la machine.
 */
export function instantSql(date: Date): Prisma.Sql {
  return Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}

/**
 * Restreint une requête à certains clients. `undefined` : tous ; liste vide :
 * aucun (un passage limité à « aucun client » ne doit jamais tout prendre).
 */
export function filtreMarques(marqueIds: readonly string[] | undefined, alias: "p" | "p2"): Prisma.Sql {
  if (marqueIds === undefined) return Prisma.empty;
  if (marqueIds.length === 0) return Prisma.sql`AND FALSE`;
  return Prisma.sql`AND ${Prisma.raw(alias)}."marqueId" IN (${Prisma.join([...marqueIds])})`;
}
