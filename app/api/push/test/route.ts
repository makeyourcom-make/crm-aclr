/** Envoie une notification de test à l'utilisateur connecté (bouton réglages). */
import { NextResponse } from "next/server";

import { sendPushToUser, pushConfigured } from "@/lib/push";
import { requireUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const user = await requireUser();
  if (!pushConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Push non configuré côté serveur (VAPID manquant)." },
      { status: 503 },
    );
  }
  const prenom = user.name?.split(" ")[0] ?? "toi";
  const res = await sendPushToUser(user.id, {
    title: "Make Your Com",
    body: `Test réussi, ${prenom} ! Déroule cette notif : tu dois voir les boutons Supprimer / Spam.`,
    url: "/emails",
    tag: "test",
    // Valeurs factices : font apparaître les boutons d'action pour le test.
    // Un clic ne trouvera pas l'email et ouvrira simplement l'app (sans effet).
    emailId: "test",
    threadId: "test",
  });
  return NextResponse.json({ ok: res.sent > 0, ...res });
}
