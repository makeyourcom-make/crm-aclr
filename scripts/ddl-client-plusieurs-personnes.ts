/**
 * Plusieurs personnes pour un même espace client.
 * JAMAIS de « prisma db push » sur le CRM. Idempotent, en deux temps :
 *
 *   1. avant la mise en ligne : la colonne du nom (l'ancien code l'ignore)
 *      npx tsx --env-file=.env scripts/ddl-client-plusieurs-personnes.ts nom
 *   2. après la mise en ligne : une fiche peut avoir plusieurs accès
 *      npx tsx --env-file=.env scripts/ddl-client-plusieurs-personnes.ts plusieurs
 *
 * L'adresse e-mail, elle, reste unique : une adresse = une personne.
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const ETAPES: Record<string, string[]> = {
  nom: [`ALTER TABLE "client_accounts" ADD COLUMN IF NOT EXISTS "nom" TEXT`],
  plusieurs: [
    `CREATE INDEX IF NOT EXISTS "client_accounts_prospectId_idx" ON "client_accounts"("prospectId")`,
    `DROP INDEX IF EXISTS "client_accounts_prospectId_key"`,
  ],
};

async function main() {
  const etape = ETAPES[process.argv[2] ?? ""];
  if (!etape) throw new Error("Étape attendue : nom ou plusieurs.");
  for (const s of etape) await prisma.$executeRawUnsafe(s);
  const index = await prisma.$queryRawUnsafe<{ indexname: string }[]>(`SELECT indexname FROM pg_indexes WHERE tablename = 'client_accounts' ORDER BY 1`);
  const [{ n }] = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM "client_accounts"`);
  console.log(`${n} accès ; index : ${index.map((i) => i.indexname).join(", ")}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
