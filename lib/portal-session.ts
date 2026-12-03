/**
 * Session de l'ESPACE CLIENT (portail) — totalement séparée de l'auth interne
 * (NextAuth, staff ADMIN/COMMERCIAL). Un client ne partage RIEN avec les users
 * du CRM : table `client_accounts` distincte, cookie distinct, clé de signature
 * distincte.
 *
 * Mécanique : cookie `portal_session` httpOnly signé en HMAC-SHA256
 * (`clientAccountId.expiry.mac`). Vérifié à chaque requête, + relecture DB pour
 * confirmer que le compte existe toujours et est actif.
 *
 * APERÇU ADMIN : un admin du CRM peut « voir en tant que » un client via un
 * cookie `portal_preview` signé. Il n'est honoré QUE si la requête porte AUSSI
 * une session staff ADMIN valide (double contrôle) → lecture seule, les
 * mutations (ex. demande de résiliation) sont bloquées côté action.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";

const COOKIE = "portal_session";
const PREVIEW_COOKIE = "portal_preview";
const TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
const PREVIEW_TTL_MS = 60 * 60 * 1000; // 1 heure

function keyFor(domain: string): Buffer {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET manquant.");
  return createHash("sha256").update(`${s}:${domain}`).digest();
}

function sign(domain: string, payload: string): string {
  return createHmac("sha256", keyFor(domain)).update(payload).digest("base64url");
}

function verifySigned(domain: string, token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [id, expStr, mac] = parts;
  const expected = sign(domain, `${id}.${expStr}`);
  const a = Buffer.from(mac!);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;
  return id!;
}

function makeToken(domain: string, id: string, ttlMs: number): string {
  const exp = Date.now() + ttlMs;
  const payload = `${id}.${exp}`;
  return `${payload}.${sign(domain, payload)}`;
}

export interface PortalClient {
  id: string;
  email: string;
  prospectId: string;
  raisonSociale: string;
  /** true = aperçu admin (lecture seule). */
  preview: boolean;
}

// ── Session client normale ────────────────────────────────────────────────

export async function createPortalSession(clientAccountId: string): Promise<void> {
  (await cookies()).set(COOKIE, makeToken("portal-session", clientAccountId, TTL_MS), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(TTL_MS / 1000),
  });
}

export async function destroyPortalSession(): Promise<void> {
  (await cookies()).set(COOKIE, "", { path: "/", maxAge: 0 });
}

// ── Aperçu admin ──────────────────────────────────────────────────────────

export async function createPortalPreview(clientAccountId: string): Promise<void> {
  (await cookies()).set(
    PREVIEW_COOKIE,
    makeToken("portal-preview", clientAccountId, PREVIEW_TTL_MS),
    {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(PREVIEW_TTL_MS / 1000),
    },
  );
}

export async function clearPortalPreview(): Promise<void> {
  (await cookies()).set(PREVIEW_COOKIE, "", { path: "/", maxAge: 0 });
}

// ── Résolution ─────────────────────────────────────────────────────────────

async function loadClient(id: string, preview: boolean): Promise<PortalClient | null> {
  const acc = await prisma.clientAccount.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      isActive: true,
      prospect: { select: { id: true, raisonSociale: true } },
    },
  });
  // En aperçu admin, on autorise même un compte non encore activé/désactivé
  // (l'admin veut justement pouvoir regarder). En session cliente, compte actif.
  if (!acc) return null;
  if (!preview && !acc.isActive) return null;
  return {
    id: acc.id,
    email: acc.email,
    prospectId: acc.prospect.id,
    raisonSociale: acc.prospect.raisonSociale,
    preview,
  };
}

export async function getPortalClient(): Promise<PortalClient | null> {
  const store = await cookies();

  // 1. Session cliente normale.
  const id = verifySigned("portal-session", store.get(COOKIE)?.value);
  if (id) return loadClient(id, false);

  // 2. Aperçu admin : cookie preview valide ET session staff ADMIN réelle.
  const previewId = verifySigned("portal-preview", store.get(PREVIEW_COOKIE)?.value);
  if (previewId) {
    const staff = await getRealSessionUser();
    if (staff && staff.role === "ADMIN") {
      return loadClient(previewId, true);
    }
  }
  return null;
}

export async function requirePortalClient(): Promise<PortalClient> {
  const c = await getPortalClient();
  if (!c) redirect("/espace-client/login");
  return c;
}
