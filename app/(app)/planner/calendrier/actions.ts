"use server";

/**
 * Actions du calendrier : changer la date d'une publication. Fines enveloppes
 * autour du workflow (lib/publications/workflow.ts), qui vérifie la permission,
 * le verrou et l'heure, et écrit l'historique.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { estEquipe } from "@planner/lib/permissions";
import { SchemaHeureLocale } from "@planner/lib/publications/schemas";
import { modifierPublication, replanifier } from "@planner/lib/publications/workflow";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const Saisie = z.object({
  id: z.string().trim().min(1).max(80),
  heureLocale: SchemaHeureLocale,
});

type ResultatDate = ResultatAction<{ id: string; heureLocale: string | null }>;

const SAISIE_INVALIDE = "Cette date n'a pas pu être lue. Recharge la page, puis réessaie.";

function rafraichir(id: string, marqueId: string) {
  revalidatePath("/planner/calendrier");
  revalidatePath("/planner/publications");
  revalidatePath(`/planner/publications/${id}`);
  revalidatePath(`/planner/clients/${marqueId}`);
  revalidatePath("/planner");
}

/**
 * Déplace une publication datée : nouvelle heure murale, dans le fuseau de sa
 * marque. La validation du client n'est pas remise en cause.
 */
export async function replanifierPublication(saisie: unknown): Promise<ResultatDate> {
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_INVALIDE };

  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };

  try {
    const publication = await replanifier(acteur, lu.data.id, lu.data.heureLocale);
    rafraichir(publication.id, publication.marqueId);
    return { ok: true, id: publication.id, heureLocale: publication.heureLocale };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[replanifierPublication]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** Donne une date à un brouillon qui n'en avait pas. */
export async function daterPublication(saisie: unknown): Promise<ResultatDate> {
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_INVALIDE };

  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };

  try {
    const publication = await modifierPublication(acteur, lu.data.id, {
      heureLocale: lu.data.heureLocale,
    });
    rafraichir(publication.id, publication.marqueId);
    return { ok: true, id: publication.id, heureLocale: publication.heureLocale };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[daterPublication]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}
