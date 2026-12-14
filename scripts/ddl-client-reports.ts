/**
 * Espace client - table client_reports (rapports publiés aux clients).
 * DDL 100% additif (CREATE ... IF NOT EXISTS). Jamais de drop. Ne PAS utiliser `prisma db push`.
 */
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "client_reports" (
      "id"              TEXT PRIMARY KEY,
      "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "prospectId"      TEXT NOT NULL REFERENCES "prospects"("id") ON DELETE CASCADE,
      "service"         TEXT NOT NULL,
      "periode"         TIMESTAMP(3) NOT NULL,
      "titre"           TEXT NOT NULL,
      "resume"          TEXT,
      "fileUrl"         TEXT,
      "fileName"        TEXT,
      "fileSize"        INTEGER,
      "publieParId"     TEXT NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT,
      "planningTacheId" TEXT REFERENCES "planning_taches"("id") ON DELETE SET NULL,
      "notifieLe"       TIMESTAMP(3)
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "client_reports_prospectId_service_periode_idx" ON "client_reports" ("prospectId","service","periode")`);
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "client_reports_planningTacheId_key" ON "client_reports" ("planningTacheId")`);
  const r = await prisma.$queryRawUnsafe(`select count(*)::int n from client_reports`);
  console.log("client_reports OK", r);
}
main().finally(() => prisma.$disconnect());
