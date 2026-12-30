import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  // Additif, idempotent : pas de prisma db push sur la prod partagée.
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "remboursements" JSONB`,
  );
  const check = await prisma.$queryRawUnsafe<{ column_name: string }[]>(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'invoices' AND column_name = 'remboursements'`,
  );
  console.log("invoices.remboursements présent :", check.length === 1);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
