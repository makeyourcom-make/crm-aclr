/**
 * Client Prisma unique.
 *
 * - En production (Neon) : pilote serverless Neon, comme le CRM. Les requêtes
 *   simples passent par HTTP (pas de poignée de main TCP au démarrage à froid),
 *   les transactions interactives par WebSocket.
 * - En local (PostgreSQL embarqué, `npm run db:dev`) : client Prisma standard.
 *
 * Le choix se fait sur l'hôte de DATABASE_URL : adaptateur Neon uniquement
 * s'il contient « neon.tech ».
 */
import { neonConfig } from "@neondatabase/serverless";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@myc/planner-prisma";
import ws from "ws";

/** Vrai si l'adresse de base de données pointe vers Neon. */
export function estAdresseNeon(adresse: string | undefined): boolean {
  if (!adresse) return false;
  try {
    return new URL(adresse).hostname.includes("neon.tech");
  } catch {
    return false;
  }
}

const globalPourPrisma = globalThis as unknown as {
  prismaPlanner: PrismaClient | undefined;
};

function creerPrisma(): PrismaClient {
  const journal: ("error" | "warn")[] =
    process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"];

  if (estAdresseNeon(process.env.PLANNER_DATABASE_URL)) {
    neonConfig.webSocketConstructor = ws;
    neonConfig.poolQueryViaFetch = true;
    const adapter = new PrismaNeon({ connectionString: process.env.PLANNER_DATABASE_URL });
    return new PrismaClient({ adapter, log: journal });
  }

  return new PrismaClient({ log: journal });
}

export const prisma = globalPourPrisma.prismaPlanner ?? creerPrisma();

// Un seul client en développement, malgré le rechargement à chaud.
if (process.env.NODE_ENV !== "production") {
  globalPourPrisma.prismaPlanner = prisma;
}
