"use server";

/** « Créer avec Claude » (contrat, section 94) : fines enveloppes, les règles sont dans lib/creation. */
import { revalidatePath } from "next/cache";

import { abandonnerCreation, aAccesCreation, corrigerCreation, demarrerCreation, relancerVisuels, terminerCreation } from "@planner/lib/creation";
import type { Souhait } from "@planner/lib/creation/regles";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { preparerExemple, type EnvoiExemple } from "@planner/lib/exemples";
import type { Acteur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

async function agir<T extends object>(geste: (acteur: Acteur) => Promise<T>): Promise<ResultatAction<T>> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const resultat = await geste(acteur);
    revalidatePath("/planner/publications/creer", "layout");
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[creation]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function demarrer(saisie: { marqueId: string; souhait: Souhait; demande: string; mediaIds: string[]; heureLocale: string | null }): Promise<ResultatAction<{ id: string; appele: boolean }>> {
  return agir((acteur) => demarrerCreation(acteur, saisie));
}

export async function corriger(saisie: { id: string; demande: string; mediaIds: string[]; version: number | null }): Promise<ResultatAction<{ appele: boolean }>> {
  return agir((acteur) => corrigerCreation(acteur, saisie));
}

export async function terminer(saisie: { id: string; version: number; canalIds: string[] }): Promise<ResultatAction<{ publicationId: string }>> {
  return agir((acteur) => terminerCreation(acteur, saisie));
}

export async function relancer(id: string): Promise<ResultatAction<object>> {
  return agir(async (acteur) => {
    await relancerVisuels(acteur, id);
    return {};
  });
}

export async function abandonner(id: string): Promise<ResultatAction<object>> {
  return agir(async (acteur) => {
    await abandonnerCreation(acteur, id);
    return {};
  });
}

export async function preparerInspiration(saisie: { marqueId: string; type: string; taille: number }): Promise<ResultatAction<EnvoiExemple>> {
  return agir(async (acteur) => {
    if (!(await aAccesCreation(acteur))) throw new ErreurMetier("Cet espace n'est pas ouvert pour ton compte.");
    return preparerExemple(acteur, saisie);
  });
}
