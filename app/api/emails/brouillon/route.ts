/**
 * Enregistrement automatique d'un mail en cours d'écriture (toutes les fenêtres
 * de rédaction, via components/emails/use-brouillon-auto.ts).
 *
 * Une route plutôt qu'une action serveur : le navigateur peut terminer l'envoi
 * pendant que la page se ferme (`keepalive`), et les enregistrements ne passent
 * pas dans la file des actions, où ils feraient attendre les clics.
 */
import { NextResponse } from "next/server";

import { saveEmailDraft } from "@/app/(app)/emails/actions";
import { getSessionUser } from "@/lib/session";

export async function POST(request: Request): Promise<NextResponse> {
  if (!(await getSessionUser())) {
    return NextResponse.json({ ok: false, error: "Session expirée." }, { status: 401 });
  }
  let corps: unknown;
  try {
    corps = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Requête invalide." }, { status: 400 });
  }
  if (!corps || typeof corps !== "object") {
    return NextResponse.json({ ok: false, error: "Requête invalide." }, { status: 400 });
  }
  const res = await saveEmailDraft({ ...corps, auto: true });
  return NextResponse.json(res, { status: res.ok ? 200 : 422 });
}
