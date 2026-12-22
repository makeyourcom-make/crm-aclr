/**
 * Espace client commun à plusieurs sociétés d'un même client.
 * DDL 100 % additif et idempotent. JAMAIS de « prisma db push » sur le CRM.
 *
 *   npx tsx --env-file=.env --env-file=.env.local scripts/ddl-client-groupes.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS "client_groupes_entreprises" (
    "prospectId" TEXT NOT NULL,
    "groupeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "client_groupes_entreprises_pkey" PRIMARY KEY ("prospectId")
  )`,
  `CREATE INDEX IF NOT EXISTS "client_groupes_entreprises_groupeId_idx" ON "client_groupes_entreprises"("groupeId")`,
  `DO $$ BEGIN
    ALTER TABLE "client_groupes_entreprises" ADD CONSTRAINT "client_groupes_entreprises_prospectId_fkey"
      FOREIGN KEY ("prospectId") REFERENCES "prospects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
];

async function main() {
  for (const s of STATEMENTS) await prisma.$executeRawUnsafe(s);
  const [{ n }] = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM "client_groupes_entreprises"`);
  console.log(`Table client_groupes_entreprises prête (${n} ligne(s)).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
