import "server-only";

import * as webpush from "web-push";

import { prisma } from "@/lib/db";

/**
 * Web Push (notifications navigateur/PWA). Clés VAPID dans l'env :
 *  - NEXT_PUBLIC_VAPID_PUBLIC_KEY (exposée au client pour l'abonnement)
 *  - VAPID_PRIVATE_KEY (secrète, serveur)
 *  - VAPID_SUBJECT (mailto: ou URL, défaut contact@makeyourcom.ch)
 */
const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY ?? "";
const SUBJECT = process.env.VAPID_SUBJECT ?? "mailto:contact@makeyourcom.ch";

let configured = false;
function ensureConfigured(): boolean {
  if (configured) return true;
  if (!PUBLIC_KEY || !PRIVATE_KEY) return false;
  webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
  configured = true;
  return true;
}

export function pushConfigured(): boolean {
  return !!(PUBLIC_KEY && PRIVATE_KEY);
}

export interface PushPayload {
  title: string;
  body: string;
  /** URL ouverte au clic sur la notification. */
  url?: string;
  /** Regroupe/écrase les notifications d'un même fil. */
  tag?: string;
  /** Email concerné (actions rapides Supprimer / Spam depuis la notif). */
  emailId?: string;
  /** Fil concerné (action Spam : déplace + bloque l'expéditeur). */
  threadId?: string;
}

/**
 * Envoie une notification push à TOUS les appareils d'un utilisateur.
 * Best-effort : n'échoue jamais l'appelant. Les abonnements morts
 * (410 Gone / 404) sont supprimés automatiquement.
 */
export async function sendPushToUser(
  userId: string,
  payload: PushPayload,
): Promise<{ sent: number; removed: number }> {
  if (!ensureConfigured()) return { sent: 0, removed: 0 };

  const subs = await prisma.pushSubscription.findMany({
    where: { userId },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  if (subs.length === 0) return { sent: 0, removed: 0 };

  const data = JSON.stringify(payload);
  let sent = 0;
  const dead: string[] = [];

  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          data,
          { TTL: 3600, urgency: "high" },
        );
        sent++;
      } catch (err: unknown) {
        const status = (err as { statusCode?: number } | null)?.statusCode;
        if (status === 404 || status === 410) dead.push(s.id);
        else console.warn("[push] envoi échoué", status ?? err);
      }
    }),
  );

  if (dead.length > 0) {
    await prisma.pushSubscription
      .deleteMany({ where: { id: { in: dead } } })
      .catch(() => {});
  }
  if (sent > 0) {
    await prisma.pushSubscription
      .updateMany({ where: { userId }, data: { lastOkAt: new Date() } })
      .catch(() => {});
  }
  return { sent, removed: dead.length };
}
