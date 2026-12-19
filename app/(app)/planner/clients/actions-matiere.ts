"use server";

/** « Matière du jour » du compte de l'agence (contrat, section 65). */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { ajouterMatiere, deciderMatiere, modifierMatiere, retirerMatiere } from "@planner/lib/matiere";
import type { Acteur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const Id = z.string().trim().min(1).max(80);
const SaisieLigne = z.object({ marqueId: Id, ligneId: Id });

async function agir(marqueId: string, geste: (acteur: Acteur) => Promise<unknown>): Promise<ResultatAction<object>> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    await geste(acteur);
    revalidatePath(`/planner/clients/${marqueId}`);
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[matière du jour]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

const ILLISIBLE: ResultatAction<object> = { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." };

export async function ajouterLigneMatiere(saisie: { marqueId: string; ligne: unknown }): Promise<ResultatAction<object>> {
  const lu = Id.safeParse(saisie?.marqueId);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data, (acteur) => ajouterMatiere(acteur, lu.data, saisie.ligne));
}

export async function modifierLigneMatiere(saisie: { marqueId: string; ligneId: string; ligne: unknown }): Promise<ResultatAction<object>> {
  const lu = SaisieLigne.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, (acteur) => modifierMatiere(acteur, lu.data.marqueId, lu.data.ligneId, saisie.ligne));
}

export async function deciderLigneMatiere(saisie: { marqueId: string; ligneId: string; decision: "validee" | "ecartee" }): Promise<ResultatAction<object>> {
  const lu = SaisieLigne.extend({ decision: z.enum(["validee", "ecartee"]) }).safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, (acteur) => deciderMatiere(acteur, lu.data.marqueId, lu.data.ligneId, lu.data.decision));
}

export async function retirerLigneMatiere(saisie: { marqueId: string; ligneId: string }): Promise<ResultatAction<object>> {
  const lu = SaisieLigne.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, (acteur) => retirerMatiere(acteur, lu.data.marqueId, lu.data.ligneId));
}
