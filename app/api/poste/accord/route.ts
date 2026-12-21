/**
 * Poste de publication : dernière question avant de cliquer sur « Programmer » chez LinkedIn
 * (contrat, section 37). Protégé par POSTE_SECRET.
 */
import { z } from "zod";

import { secretCronValide } from "@planner/lib/cron";
import { accorderProgrammation } from "@planner/lib/poste/avance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Schema = z.object({ travailId: z.string().trim().min(1).max(80) });

export async function POST(requete: Request) {
  if (!secretCronValide(requete.headers.get("authorization"), process.env.PLANNER_POSTE_SECRET)) {
    return Response.json({ ok: false, erreur: "Accès refusé." }, { status: 403 });
  }
  const lu = Schema.safeParse(await requete.json().catch(() => null));
  if (!lu.success) return Response.json({ ok: false, erreur: "Demande illisible." }, { status: 400 });
  try {
    return Response.json({ ok: true, accorde: await accorderProgrammation(lu.data.travailId) });
  } catch (erreur) {
    console.error("[poste] accord impossible", erreur);
    return Response.json({ ok: false, erreur: "L'accord n'a pas pu être donné." }, { status: 500 });
  }
}
