/**
 * Espace client (portail) — tables client_accounts + resiliation_requests.
 * DDL 100% additif (CREATE TYPE/TABLE/INDEX/CONSTRAINT IF NOT EXISTS). Jamais de drop.
 * Pattern identique aux autres ddl-*.ts. Ne PAS utiliser `prisma db push`.
 */
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  // Enum statut de demande de résiliation
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "ResiliationRequestStatut" AS ENUM ('EN_ATTENTE','TRAITEE','REFUSEE');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `);

  // ── client_accounts : 1 compte par entreprise (prospect) ───────────────
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "client_accounts" (
      "id"               TEXT PRIMARY KEY,
      "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "prospectId"       TEXT NOT NULL,
      "email"            TEXT NOT NULL,
      "passwordHash"     TEXT,
      "isActive"         BOOLEAN NOT NULL DEFAULT true,
      "emailVerified"    BOOLEAN NOT NULL DEFAULT false,
      "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
      "lockedUntil"      TIMESTAMP(3),
      "lastFailedAt"     TIMESTAMP(3),
      "inviteTokenHash"  TEXT,
      "inviteExpiresAt"  TIMESTAMP(3),
      "resetTokenHash"   TEXT,
      "resetExpiresAt"   TIMESTAMP(3),
      "lastLoginAt"      TIMESTAMP(3),
      "invitedById"      TEXT
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "client_accounts_prospectId_key" ON "client_accounts" ("prospectId")`);
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "client_accounts_email_key" ON "client_accounts" ("email")`);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_prospectId_fkey"
        FOREIGN KEY ("prospectId") REFERENCES "prospects"("id") ON DELETE CASCADE;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `);
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_invitedById_fkey"
        FOREIGN KEY ("invitedById") REFERENCES "users"("id") ON DELETE SET NULL;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `);

  // 2FA (TOTP) optionnelle pour le client (ajout 03.12.2026).
  await prisma.$executeRawUnsafe(`ALTER TABLE "client_accounts" ADD COLUMN IF NOT EXISTS "totpSecretEnc" TEXT`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "client_accounts" ADD COLUMN IF NOT EXISTS "totpEnabled" BOOLEAN NOT NULL DEFAULT false`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "client_accounts" ADD COLUMN IF NOT EXISTS "totpRecoveryCodes" TEXT[] NOT NULL DEFAULT '{}'`);

  // ── resiliation_requests : demandes de résiliation du client ───────────
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "resiliation_requests" (
      "id"              TEXT PRIMARY KEY,
      "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "contractId"      TEXT NOT NULL,
      "clientAccountId" TEXT NOT NULL,
      "prospectId"      TEXT NOT NULL,
      "statut"          "ResiliationRequestStatut" NOT NULL DEFAULT 'EN_ATTENTE',
      "messageClient"   TEXT,
      "traiteeParId"    TEXT,
      "traiteeLe"       TIMESTAMP(3),
      "noteInterne"     TEXT
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "resiliation_requests_statut_idx" ON "resiliation_requests" ("statut")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "resiliation_requests_prospectId_idx" ON "resiliation_requests" ("prospectId")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "resiliation_requests_contractId_idx" ON "resiliation_requests" ("contractId")`);
  for (const [name, col, ref, onDel] of [
    ["resiliation_requests_contractId_fkey", "contractId", 'contracts', "CASCADE"],
    ["resiliation_requests_clientAccountId_fkey", "clientAccountId", 'client_accounts', "CASCADE"],
    ["resiliation_requests_prospectId_fkey", "prospectId", 'prospects', "CASCADE"],
    ["resiliation_requests_traiteeParId_fkey", "traiteeParId", 'users', "SET NULL"],
  ] as const) {
    await prisma.$executeRawUnsafe(`
      DO $$ BEGIN
        ALTER TABLE "resiliation_requests" ADD CONSTRAINT "${name}"
          FOREIGN KEY ("${col}") REFERENCES "${ref}"("id") ON DELETE ${onDel};
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);
  }

  // ── client_messages : « J'ai une question » du client vers son commercial ──
  await prisma.$executeRawUnsafe(`
    DO $$ BEGIN
      CREATE TYPE "ClientMessageStatut" AS ENUM ('EN_ATTENTE','TRAITE');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "client_messages" (
      "id"              TEXT PRIMARY KEY,
      "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "clientAccountId" TEXT NOT NULL,
      "prospectId"      TEXT NOT NULL,
      "contractId"      TEXT,
      "message"         TEXT NOT NULL,
      "statut"          "ClientMessageStatut" NOT NULL DEFAULT 'EN_ATTENTE',
      "traiteeParId"    TEXT,
      "traiteeLe"       TIMESTAMP(3)
    )
  `);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "client_messages_statut_idx" ON "client_messages" ("statut")`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "client_messages_prospectId_idx" ON "client_messages" ("prospectId")`);
  for (const [name, col, ref, onDel] of [
    ["client_messages_clientAccountId_fkey", "clientAccountId", 'client_accounts', "CASCADE"],
    ["client_messages_prospectId_fkey", "prospectId", 'prospects', "CASCADE"],
    ["client_messages_contractId_fkey", "contractId", 'contracts', "SET NULL"],
    ["client_messages_traiteeParId_fkey", "traiteeParId", 'users', "SET NULL"],
  ] as const) {
    await prisma.$executeRawUnsafe(`
      DO $$ BEGIN
        ALTER TABLE "client_messages" ADD CONSTRAINT "${name}"
          FOREIGN KEY ("${col}") REFERENCES "${ref}"("id") ON DELETE ${onDel};
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);
  }

  const t1 = await prisma.$queryRawUnsafe<{ column_name: string }[]>(`SELECT column_name FROM information_schema.columns WHERE table_name='client_accounts' ORDER BY ordinal_position`);
  const t2 = await prisma.$queryRawUnsafe<{ column_name: string }[]>(`SELECT column_name FROM information_schema.columns WHERE table_name='resiliation_requests' ORDER BY ordinal_position`);
  console.log("client_accounts ✓", t1.map((c) => c.column_name).join(", "));
  console.log("resiliation_requests ✓", t2.map((c) => c.column_name).join(", "));
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
