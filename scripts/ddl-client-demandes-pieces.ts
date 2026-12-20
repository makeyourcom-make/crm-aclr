/**
 * Pièces jointes des demandes clients : colonne client_demandes."piecesJointes".
 * DDL additif et idempotent. JAMAIS de « prisma db push » sur le CRM.
 *
 *   npx tsx --env-file=.env --env-file=.env.local scripts/ddl-client-demandes-pieces.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.$executeRawUnsafe(`ALTER TABLE "client_demandes" ADD COLUMN IF NOT EXISTS "piecesJointes" JSONB`);
  const cols = await prisma.$queryRawUnsafe<{ column_name: string }[]>(
    `SELECT column_name FROM information_schema.columns WHERE table_name='client_demandes' AND column_name='piecesJointes'`,
  );
  console.log(cols.length === 1 ? "colonne piecesJointes prête" : "colonne absente !");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
