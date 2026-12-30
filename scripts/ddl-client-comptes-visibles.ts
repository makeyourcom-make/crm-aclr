/**
 * Comptes visibles par personne dans un espace client ; liste vide = tous.
 * JAMAIS de « prisma db push » sur le CRM. Additif, idempotent, à passer AVANT la mise en ligne.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.$executeRawUnsafe(`ALTER TABLE "client_accounts" ADD COLUMN IF NOT EXISTS "marqueIds" TEXT[] NOT NULL DEFAULT '{}'`);
  const [{ n }] = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM "client_accounts" WHERE cardinality("marqueIds") = 0`);
  console.log(`${n} accès voient tout leur espace, comme avant.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
