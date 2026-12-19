"use server";

/** Référencement et plan du blog d'un client (contrat, section 64). */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { enregistrerPlanSite, planAvecEtats, type PlanVue } from "@planner/lib/plan-site";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const Saisie = z.object({ marqueId: z.string().trim().min(1).max(80), donnees: z.record(z.string(), z.unknown()) });

export async function enregistrerPlan(saisie: unknown): Promise<ResultatAction<{ vue: PlanVue }>> {
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." };
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    await enregistrerPlanSite(acteur, lu.data.marqueId, lu.data.donnees);
    revalidatePath(`/planner/clients/${lu.data.marqueId}`);
    return { ok: true, vue: await planAvecEtats(acteur, lu.data.marqueId) };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[plan du site]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}
