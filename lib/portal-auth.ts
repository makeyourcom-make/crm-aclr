/**
 * Logique d'authentification de l'ESPACE CLIENT : tokens d'invitation /
 * réinitialisation (hashés), hachage des mots de passe (bcrypt), et connexion
 * avec anti-brute-force (même politique que le staff : verrou 5 essais / 15 min).
 */
import { createHash, randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";

import { decryptPassword } from "@/lib/caldav";
import { prisma } from "@/lib/db";
import { verifyTotp } from "@/lib/totp";

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
export const RESET_TTL_MS = 60 * 60 * 1000; // 1 heure
const BCRYPT_ROUNDS = 12;

/** Token brut (envoyé par e-mail) : 256 bits. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** On ne stocke JAMAIS le token brut : seulement son hash SHA-256. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

/** Politique de mot de passe minimale (longueur 10, pas que des espaces). */
export function passwordIssue(plain: string): string | null {
  if (plain.trim().length < 10) {
    return "Le mot de passe doit faire au moins 10 caractères.";
  }
  return null;
}

export type LoginResult =
  | { ok: true; id: string }
  | {
      ok: false;
      reason: "invalid" | "locked" | "unverified" | "totp_required" | "totp_invalid";
    };

/**
 * Tente la connexion : lookup, verrou anti-brute-force, bcrypt, e-mail vérifié,
 * puis 2FA (TOTP) si activée. Ne révèle jamais si l'e-mail existe.
 */
export async function attemptPortalLogin(
  emailRaw: string,
  password: string,
  totp?: string,
): Promise<LoginResult> {
  const email = emailRaw.toLowerCase().trim();
  const acc = await prisma.clientAccount.findUnique({ where: { email } });
  if (!acc || !acc.isActive || !acc.passwordHash) {
    return { ok: false, reason: "invalid" };
  }

  const now = new Date();
  if (acc.lockedUntil && acc.lockedUntil > now) {
    return { ok: false, reason: "locked" };
  }

  const ok = await bcrypt.compare(password, acc.passwordHash);
  if (!ok) {
    const WINDOW_MS = 15 * 60_000;
    const MAX = 5;
    const LOCK_MS = 15 * 60_000;
    const within =
      acc.lastFailedAt != null &&
      now.getTime() - acc.lastFailedAt.getTime() < WINDOW_MS;
    const count = (within ? acc.failedLoginCount : 0) + 1;
    await prisma.clientAccount.update({
      where: { id: acc.id },
      data: {
        failedLoginCount: count >= MAX ? 0 : count,
        lastFailedAt: now,
        lockedUntil: count >= MAX ? new Date(now.getTime() + LOCK_MS) : null,
      },
    });
    return { ok: false, reason: count >= MAX ? "locked" : "invalid" };
  }

  if (!acc.emailVerified) {
    return { ok: false, reason: "unverified" };
  }

  // 2FA (TOTP) si activée : code de l'app OU code de secours (usage unique).
  if (acc.totpEnabled && acc.totpSecretEnc) {
    const code = (totp ?? "").trim();
    if (!code) return { ok: false, reason: "totp_required" };
    let ok2fa = false;
    try {
      ok2fa = verifyTotp(decryptPassword(acc.totpSecretEnc), code);
    } catch {
      ok2fa = false;
    }
    if (!ok2fa && acc.totpRecoveryCodes.length > 0) {
      for (const hash of acc.totpRecoveryCodes) {
        if (await bcrypt.compare(code, hash)) {
          ok2fa = true;
          await prisma.clientAccount.update({
            where: { id: acc.id },
            data: {
              totpRecoveryCodes: acc.totpRecoveryCodes.filter((h) => h !== hash),
            },
          });
          break;
        }
      }
    }
    if (!ok2fa) return { ok: false, reason: "totp_invalid" };
  }

  if (acc.failedLoginCount > 0 || acc.lockedUntil) {
    await prisma.clientAccount.update({
      where: { id: acc.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastFailedAt: null },
    });
  }
  await prisma.clientAccount.update({
    where: { id: acc.id },
    data: { lastLoginAt: now },
  });
  return { ok: true, id: acc.id };
}
