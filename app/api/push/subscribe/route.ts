/**
 * Enregistre l'abonnement Web Push de l'appareil courant pour l'utilisateur
 * connecté. Idempotent par endpoint (ré-abonnement → mise à jour des clés).
 */
import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await requireUser();
  let body: {
    subscription?: { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    userAgent?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }
  const sub = body.subscription;
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    return NextResponse.json({ ok: false, error: "Abonnement invalide." }, { status: 400 });
  }

  await prisma.pushSubscription.upsert({
    where: { endpoint },
    create: {
      userId: user.id,
      endpoint,
      p256dh,
      auth,
      userAgent: body.userAgent?.slice(0, 300) ?? null,
    },
    // Ré-abonnement (clés tournées) OU appareil repris par un autre user.
    update: {
      userId: user.id,
      p256dh,
      auth,
      userAgent: body.userAgent?.slice(0, 300) ?? null,
    },
  });

  return NextResponse.json({ ok: true });
}
