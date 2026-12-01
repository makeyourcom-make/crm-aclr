/**
 * Actions rapides depuis une notification push d'email (Android) :
 *  - "trash" : met le mail à la corbeille (soft-delete, restaurable).
 *  - "spam"  : classe le fil en spam (déplace + bloque l'expéditeur).
 *
 * Le service worker appelle cette route avec le cookie de session (même
 * origine), donc l'action est authentifiée comme l'utilisateur. On réutilise
 * les server actions existantes : elles font elles-mêmes le contrôle d'accès
 * (propriétaire du mail uniquement).
 */
import { NextResponse } from "next/server";

import {
  deleteEmail,
  markEmailRead,
  markThreadsAsSpam,
} from "@/app/(app)/emails/actions";
import { requireUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  await requireUser(); // 401 si non connecté
  let body: { emailId?: string; threadId?: string; action?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON invalide" }, { status: 400 });
  }
  const { emailId, threadId, action } = body;

  if (action === "trash") {
    if (!emailId) {
      return NextResponse.json({ ok: false, error: "emailId manquant" }, { status: 400 });
    }
    const res = await deleteEmail(emailId);
    // Supprimer depuis la notif = déjà lu : on le passe aussi en lu.
    if (res.ok) await markEmailRead(emailId).catch(() => {});
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (action === "spam") {
    if (!threadId) {
      return NextResponse.json({ ok: false, error: "threadId manquant" }, { status: 400 });
    }
    const res = await markThreadsAsSpam([threadId]);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  return NextResponse.json({ ok: false, error: "action inconnue" }, { status: 400 });
}
