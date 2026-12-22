"use server";

/** Travail mensuel du référencement (contrat, section 82). */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import type { Acteur } from "@planner/lib/permissions";
import { analyserSite, annulerAmelioration, deciderAmelioration, marquerAmeliorationFaite, reglerReferencement } from "@planner/lib/referencement";
import type { StatutAmelioration } from "@planner/lib/referencement/regles";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const Id = z.string().trim().min(1).max(80);
const Base = z.object({ marqueId: Id, canalId: Id });
const AvecModif = Base.extend({ id: Id });
type SaisieModif = z.infer<typeof AvecModif>;

async function agir<T extends object>(marqueId: string, geste: (acteur: Acteur) => Promise<T>): Promise<ResultatAction<T>> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const rendu = await geste(acteur);
    revalidatePath(`/planner/clients/${marqueId}`);
    return { ok: true, ...rendu };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[référencement]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

const ILLISIBLE = { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." } as const;

export async function reglerTravailMensuel(saisie: { marqueId: string; canalId: string; actif: boolean; mode: "validation" | "auto" }): Promise<ResultatAction<object>> {
  const lu = Base.extend({ actif: z.boolean(), mode: z.enum(["validation", "auto"]) }).safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, async (acteur) => {
    await reglerReferencement(acteur, lu.data.canalId, { actif: lu.data.actif, mode: lu.data.mode });
    return {};
  });
}

export async function analyserLeSite(saisie: { marqueId: string; canalId: string }): Promise<ResultatAction<{ pages: number }>> {
  const lu = Base.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, async (acteur) => ({ pages: (await analyserSite(acteur, lu.data.canalId)).pages.length }));
}

export async function deciderAmeliorationSite(saisie: SaisieModif & { decision: "valider" | "refuser"; correction?: unknown }): Promise<ResultatAction<{ statut: StatutAmelioration; message: string | null }>> {
  const lu = AvecModif.extend({ decision: z.enum(["valider", "refuser"]) }).safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, async (acteur) => {
    const m = await deciderAmelioration(acteur, lu.data.canalId, lu.data.id, lu.data.decision, saisie.correction);
    return { statut: m.statut, message: m.message };
  });
}

export async function marquerFaiteSite(saisie: SaisieModif): Promise<ResultatAction<object>> {
  const lu = AvecModif.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, async (acteur) => {
    await marquerAmeliorationFaite(acteur, lu.data.canalId, lu.data.id);
    return {};
  });
}

export async function remettreAncienTexte(saisie: SaisieModif): Promise<ResultatAction<object>> {
  const lu = AvecModif.safeParse(saisie);
  if (!lu.success) return ILLISIBLE;
  return agir(lu.data.marqueId, async (acteur) => {
    await annulerAmelioration(acteur, lu.data.canalId, lu.data.id);
    return {};
  });
}
