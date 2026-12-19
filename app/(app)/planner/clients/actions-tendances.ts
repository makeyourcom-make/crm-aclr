"use server";

/** Vidéos virales d'un client (contrat, section 45) : hashtags cherchés, tri. */
import { revalidatePath } from "next/cache";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import type { Acteur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";
import { reglerHashtags, trierTendances } from "@planner/lib/tendances";

async function agir(marqueId: string, geste: (acteur: Acteur) => Promise<unknown>): Promise<ResultatAction<object>> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    await geste(acteur);
    revalidatePath(`/planner/clients/${marqueId}`);
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[tendances]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function enregistrerHashtags(saisie: { marqueId: string; hashtags: string }): Promise<ResultatAction<object>> {
  return agir(String(saisie?.marqueId), (acteur) => reglerHashtags(acteur, saisie));
}

export async function trierVideo(saisie: { marqueId: string; videoIds: string[]; ecartee: boolean }): Promise<ResultatAction<object>> {
  return agir(String(saisie?.marqueId), (acteur) => trierTendances(acteur, saisie));
}
