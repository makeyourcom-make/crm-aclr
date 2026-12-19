"use server";

/** Fiche de marque d'un client (contrat, section 43). */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { enregistrerFicheMarque } from "@planner/lib/fiche-marque";
import type { FicheMarque } from "@planner/lib/fiche-marque/regles";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const Saisie = z.object({ marqueId: z.string().trim().min(1).max(80), donnees: z.record(z.string(), z.unknown()) });

export async function enregistrerFiche(saisie: unknown): Promise<ResultatAction<{ fiche: FicheMarque }>> {
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." };
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const fiche = await enregistrerFicheMarque(acteur, lu.data.marqueId, lu.data.donnees);
    revalidatePath(`/planner/clients/${lu.data.marqueId}`);
    return { ok: true, fiche };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[fiche de marque]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}
