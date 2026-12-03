/**
 * Push temps réel d'une activité vers Google Calendar (hooks internes).
 *
 * ⚠️ Module serveur ORDINAIRE (PAS `"use server"`) : ces fonctions sont des
 * helpers appelés UNIQUEMENT côté serveur par les actions create/update/delete
 * d'activité (qui ont déjà vérifié la session + l'ownership). En les sortant
 * d'un fichier `"use server"`, Next ne les enregistre PAS comme Server Actions
 * → elles ne sont pas appelables en POST par un client (plus d'IDOR possible
 * via un activityId/userId arbitraire).
 */
import { prisma } from "@/lib/db";
import {
  type ActivityForGoogle,
  appBaseUrl,
  decryptToken,
  deleteGoogleEvent,
  refreshAccessToken,
  upsertGoogleEvent,
} from "@/lib/google-calendar";

export const ACTIVITY_PUSH_SELECT = {
  id: true,
  type: true,
  sujet: true,
  contenu: true,
  adresseRdv: true,
  date: true,
  duree: true,
  statut: true,
  googleEventId: true,
  userId: true,
  prospect: { select: { id: true, raisonSociale: true } },
} as const;

/** Pousse (crée/maj) une activité vers Google. Best-effort, ne casse pas le flow. */
export async function pushActivityToGoogle(activityId: string): Promise<void> {
  const a = await prisma.activity.findUnique({
    where: { id: activityId },
    select: ACTIVITY_PUSH_SELECT,
  });
  if (!a) return;

  const owner = await prisma.user.findUnique({
    where: { id: a.userId },
    select: { googleRefreshTokenEnc: true, googleCalendarId: true },
  });
  if (!owner?.googleRefreshTokenEnc) return;

  try {
    const accessToken = await refreshAccessToken(
      decryptToken(owner.googleRefreshTokenEnc),
    );
    const eventId = await upsertGoogleEvent(
      accessToken,
      owner.googleCalendarId ?? "primary",
      a as ActivityForGoogle,
      appBaseUrl(),
    );
    if (eventId !== a.googleEventId) {
      await prisma.activity.update({
        where: { id: a.id },
        data: { googleEventId: eventId },
      });
    }
  } catch (err) {
    console.error(`[google] pushActivityToGoogle ${activityId} échoué`, err);
  }
}

/** Supprime l'event Google lié (metadata récupérée AVANT la suppression locale). */
export async function deleteActivityFromGoogle(payload: {
  userId: string;
  googleEventId: string | null;
}): Promise<void> {
  if (!payload.googleEventId) return;
  const owner = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { googleRefreshTokenEnc: true, googleCalendarId: true },
  });
  if (!owner?.googleRefreshTokenEnc) return;
  try {
    const accessToken = await refreshAccessToken(
      decryptToken(owner.googleRefreshTokenEnc),
    );
    await deleteGoogleEvent(
      accessToken,
      owner.googleCalendarId ?? "primary",
      payload.googleEventId,
    );
  } catch (err) {
    console.error("[google] deleteActivityFromGoogle échoué", err);
  }
}
