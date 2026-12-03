/**
 * Migration : re-chiffre les secrets au repos avec la clé DÉDIÉE `ENCRYPTION_KEY`.
 *
 * Champs concernés (table users) : totpSecretEnc, caldavPasswordEnc,
 * googleRefreshTokenEnc. `decryptPassword` lit l'ancien chiffré (clé AUTH_SECRET
 * en repli) ; `encryptPassword` ré-écrit avec la clé d'écriture courante
 * (ENCRYPTION_KEY si définie, sinon AUTH_SECRET). Voir lib/caldav.ts.
 *
 * Prérequis : lancer avec `ENCRYPTION_KEY` ET `AUTH_SECRET` présents dans l'env
 * du script (sur la BASE DE PROD). Sans ENCRYPTION_KEY, c'est un no-op (ré-écrit
 * avec la même clé). Idempotent : ré-exécutable sans risque.
 *
 * Usage : npx tsx scripts/reencrypt-secrets.ts   (ajouter --dry pour simuler)
 *
 * NB : ce script n'affiche JAMAIS les valeurs en clair.
 */
import { PrismaClient } from "@prisma/client";
import { decryptPassword, encryptPassword } from "@/lib/caldav";

const prisma = new PrismaClient();
const DRY = process.argv.includes("--dry");
const FIELDS = ["totpSecretEnc", "caldavPasswordEnc", "googleRefreshTokenEnc"] as const;

async function main() {
  if (!process.env.ENCRYPTION_KEY) {
    console.warn(
      "⚠️  ENCRYPTION_KEY absente → le re-chiffrement utiliserait la même clé (AUTH_SECRET). " +
        "Définis ENCRYPTION_KEY avant de lancer la vraie migration.",
    );
  }
  const users = await prisma.user.findMany({
    select: {
      id: true,
      name: true,
      totpSecretEnc: true,
      caldavPasswordEnc: true,
      googleRefreshTokenEnc: true,
    },
  });

  let migrated = 0;
  let skipped = 0;
  for (const u of users) {
    const data: Record<string, string> = {};
    for (const f of FIELDS) {
      const current = u[f];
      if (!current) continue;
      try {
        const plain = decryptPassword(current); // lit via ENCRYPTION_KEY puis AUTH_SECRET
        const reenc = encryptPassword(plain); // ré-écrit avec la clé d'écriture courante
        data[f] = reenc;
      } catch {
        console.warn(`  ⚠️  ${u.name}: champ ${f} indéchiffrable (ignoré).`);
        skipped++;
      }
    }
    if (Object.keys(data).length === 0) continue;
    console.log(
      `  ${DRY ? "[dry] " : ""}${u.name}: re-chiffre ${Object.keys(data).join(", ")}`,
    );
    if (!DRY) {
      await prisma.user.update({ where: { id: u.id }, data });
    }
    migrated++;
  }

  // Comptes de l'ESPACE CLIENT : secret 2FA (totpSecretEnc).
  const clients = await prisma.clientAccount.findMany({
    select: { id: true, email: true, totpSecretEnc: true },
  });
  let clientsMigrated = 0;
  for (const c of clients) {
    if (!c.totpSecretEnc) continue;
    try {
      const reenc = encryptPassword(decryptPassword(c.totpSecretEnc));
      console.log(`  ${DRY ? "[dry] " : ""}client ${c.email}: re-chiffre totpSecretEnc`);
      if (!DRY) {
        await prisma.clientAccount.update({
          where: { id: c.id },
          data: { totpSecretEnc: reenc },
        });
      }
      clientsMigrated++;
    } catch {
      console.warn(`  ⚠️  client ${c.email}: totpSecretEnc indéchiffrable (ignoré).`);
      skipped++;
    }
  }

  console.log(
    `\n${DRY ? "[dry] " : ""}Terminé : ${migrated} utilisateur(s) + ${clientsMigrated} compte(s) client re-chiffré(s), ${skipped} champ(s) ignoré(s).`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
