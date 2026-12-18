import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

/** Colonne « traité » des mails (bouton Traité de la boîte de réception). */
async function main() {
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "emails" ADD COLUMN IF NOT EXISTS "traiteLe" TIMESTAMP(3)`,
  );
  const cols = await prisma.$queryRawUnsafe<{ column_name: string }[]>(
    `SELECT column_name FROM information_schema.columns WHERE table_name = 'emails' AND column_name = 'traiteLe'`,
  );
  console.log("colonne :", cols.map((c) => c.column_name).join(", "));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
