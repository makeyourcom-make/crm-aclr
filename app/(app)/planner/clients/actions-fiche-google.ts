"use server";

/** Fiche Google « parfaite et à jour » (contrat, section 67). */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { deciderModification, demanderLectureFiche, marquerFaiteALaMain, proposerModifications, relancerModification } from "@planner/lib/fiches-google/profil";
import type { Acteur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const Id = z.string().trim().min(1).max(80);
const Base = z.object({ marqueId: Id, canalId: Id });
const AvecModif = Base.extend({ id: Id });

async function agir(marqueId: string, geste: (acteur: Acteur) => Promise<unknown>): Promise<ResultatAction<object>> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    await geste(acteur);
    revalidatePath(`/planner/clients/${marqueId}`);
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[fiche Google]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

const ILLISIBLE: ResultatAction<object> = { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." };

export async function relireFicheGoogle(saisie: { marqueId: string; canalId: string }): Promise<ResultatAction<object>> {
  const lu = Base.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, (acteur) => demanderLectureFiche(acteur, lu.data.canalId));
}

export async function ajouterModificationFiche(saisie: { marqueId: string; canalId: string; changement: unknown; pourquoi?: string }): Promise<ResultatAction<object>> {
  const lu = Base.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, (acteur) => proposerModifications(acteur, lu.data.canalId, [{ changement: saisie.changement, pourquoi: saisie.pourquoi }]));
}

export async function deciderModificationFiche(saisie: {
  marqueId: string;
  canalId: string;
  id: string;
  decision: "valider" | "refuser";
  correction?: unknown;
}): Promise<ResultatAction<object>> {
  const lu = AvecModif.extend({ decision: z.enum(["valider", "refuser"]) }).safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, (acteur) => deciderModification(acteur, lu.data.canalId, lu.data.id, lu.data.decision, saisie.correction));
}

export async function marquerModificationFaite(saisie: { marqueId: string; canalId: string; id: string }): Promise<ResultatAction<object>> {
  const lu = AvecModif.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, (acteur) => marquerFaiteALaMain(acteur, lu.data.canalId, lu.data.id));
}

export async function relancerModificationFiche(saisie: { marqueId: string; canalId: string; id: string }): Promise<ResultatAction<object>> {
  const lu = AvecModif.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, (acteur) => relancerModification(acteur, lu.data.canalId, lu.data.id));
}
