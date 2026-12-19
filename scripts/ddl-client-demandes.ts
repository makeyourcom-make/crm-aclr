/**
 * Demandes clients (« Mes demandes » de l'espace client) : table client_demandes.
 * DDL 100 % additif et idempotent. JAMAIS de « prisma db push » sur le CRM.
 *
 *   npx tsx --env-file=.env --env-file=.env.local scripts/ddl-client-demandes.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS "client_demandes" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "prospectId" TEXT NOT NULL,
    "clientAccountId" TEXT,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "pieceJointeUrl" TEXT,
    "pieceJointeNom" TEXT,
    "statut" TEXT NOT NULL DEFAULT 'RECUE',
    "reponse" TEXT,
    "termineeLe" TIMESTAMP(3),
    "planningTacheId" TEXT,
    CONSTRAINT "client_demandes_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "client_demandes_planningTacheId_key" ON "client_demandes"("planningTacheId")`,
  `CREATE INDEX IF NOT EXISTS "client_demandes_prospectId_createdAt_idx" ON "client_demandes"("prospectId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "client_demandes_statut_idx" ON "client_demandes"("statut")`,
  `DO $$ BEGIN
    ALTER TABLE "client_demandes" ADD CONSTRAINT "client_demandes_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "client_demandes" ADD CONSTRAINT "client_demandes_clientAccountId_fkey" FOREIGN KEY ("clientAccountId") REFERENCES "client_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "client_demandes" ADD CONSTRAINT "client_demandes_planningTacheId_fkey" FOREIGN KEY ("planningTacheId") REFERENCES "planning_taches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
];

async function main() {
  for (const sql of STATEMENTS) await prisma.$executeRawUnsafe(sql);
  const cols = await prisma.$queryRawUnsafe<{ column_name: string }[]>(
    `SELECT column_name FROM information_schema.columns WHERE table_name='client_demandes' ORDER BY ordinal_position`,
  );
  console.log(`client_demandes prête (${cols.length} colonnes)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
