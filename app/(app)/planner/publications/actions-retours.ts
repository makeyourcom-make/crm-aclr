"use server";

/**
 * Actions de l'équipe sur les retours des clients (contrat, section 40) :
 * fines enveloppes de lib/retours-client, qui vérifie l'accès et les règles.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { estEquipe, type ActeurUtilisateur } from "@planner/lib/permissions";
import { accepterProposition, marquerTraite, poserQuestion, refuserProposition, repondreEtTraiter } from "@planner/lib/retours-client";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const SaisiePublication = z.object({ publicationId: z.string().trim().min(1).max(80) });

async function executer<T extends object>(
  nom: string,
  saisie: unknown,
  geste: (acteur: ActeurUtilisateur, publicationId: string) => Promise<T>,
): Promise<ResultatAction<T>> {
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  const lu = SaisiePublication.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Cette publication est introuvable. Recharge la page." };
  try {
    const resultat = await geste(acteur, lu.data.publicationId);
    revalidatePath("/planner");
    revalidatePath("/planner/publications");
    revalidatePath(`/planner/publications/${lu.data.publicationId}`);
    revalidatePath("/planner/calendrier");
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[retours.${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function accepterCorrection(saisie: unknown): Promise<ResultatAction<{ aRenvoyer: boolean }>> {
  return executer("accepter", saisie, (acteur) => accepterProposition(acteur, saisie));
}

export async function refuserCorrection(saisie: unknown): Promise<ResultatAction<object>> {
  return executer("refuser", saisie, async (acteur) => {
    await refuserProposition(acteur, saisie);
    return {};
  });
}

export async function envoyerQuestion(saisie: unknown): Promise<ResultatAction<object>> {
  return executer("question", saisie, async (acteur) => {
    await poserQuestion(acteur, saisie);
    return {};
  });
}

export async function repondreAuRetour(saisie: unknown): Promise<ResultatAction<object>> {
  return executer("repondre", saisie, async (acteur) => {
    await repondreEtTraiter(acteur, saisie);
    return {};
  });
}

export async function marquerRetourTraite(saisie: unknown): Promise<ResultatAction<object>> {
  return executer("traiter", saisie, async (acteur, publicationId) => {
    await marquerTraite(acteur, publicationId);
    return {};
  });
}
