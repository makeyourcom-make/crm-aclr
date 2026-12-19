"use server";

/** Calendrier marketing (contrat, section 66) : dates ajoutées par l'équipe. */
import { revalidatePath } from "next/cache";

import { ajouterDateMarketing, retirerDateMarketing } from "@planner/lib/calendrier-marketing";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

async function agir(geste: (acteur: NonNullable<Awaited<ReturnType<typeof acteurCourant>>>) => Promise<unknown>): Promise<ResultatAction<object>> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    await geste(acteur);
    revalidatePath("/planner/calendrier-marketing");
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[calendrier marketing]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function ajouterDate(saisie: unknown): Promise<ResultatAction<object>> {
  return agir((acteur) => ajouterDateMarketing(acteur, saisie));
}

export async function retirerDate(ajoutId: string): Promise<ResultatAction<object>> {
  return agir((acteur) => retirerDateMarketing(acteur, String(ajoutId).slice(0, 40)));
}
