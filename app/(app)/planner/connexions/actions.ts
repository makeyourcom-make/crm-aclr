"use server";

/**
 * Actions de l'écran « Connexions » (fenêtres connectées, contrat section 14 ;
 * connexion officielle YouTube, section 15).
 * Fines enveloppes : forme de la saisie, session, appel à `lib/poste`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { deconnecterMeta } from "@planner/lib/meta/connexion";
import { estEquipe } from "@planner/lib/permissions";
import { creerSession, demanderOrdre, rattacherCanal, supprimerSession } from "@planner/lib/poste";
import { acteurCourant, messageSansSession } from "@planner/lib/session";
import { deconnecterYoutube } from "@planner/lib/youtube/connexion";

const ILLISIBLE = "Les informations envoyées ne sont pas lisibles. Recharge la page et réessaie.";
const Identifiant = z.string().trim().min(1).max(80);

async function avecEquipe<T extends object>(
  nom: string,
  travail: (acteur: NonNullable<Awaited<ReturnType<typeof acteurCourant>>>) => Promise<T>,
): Promise<ResultatAction<T>> {
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    const resultat = await travail(acteur);
    revalidatePath("/planner/connexions");
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[connexions.${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function creerFenetre(saisie: unknown): Promise<ResultatAction<{ id: string }>> {
  const lu = z.object({ reseau: z.string().max(40), libelle: z.string().max(200) }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return avecEquipe("creerFenetre", (acteur) => creerSession(acteur, lu.data));
}

export async function supprimerFenetre(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ sessionId: Identifiant }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return avecEquipe("supprimerFenetre", async (acteur) => {
    await supprimerSession(acteur, lu.data.sessionId);
    return {};
  });
}

export async function ordonner(saisie: unknown): Promise<ResultatAction> {
  const lu = z
    .object({
      sessionId: Identifiant,
      ordre: z.enum(["OUVRIR_FENETRE", "VERIFIER_SESSION", "FERMER_FENETRE"]),
    })
    .safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return avecEquipe("ordonner", async (acteur) => {
    await demanderOrdre(acteur, lu.data.sessionId, lu.data.ordre);
    return {};
  });
}

export async function rattacher(saisie: unknown): Promise<ResultatAction> {
  const lu = z
    .object({ canalId: Identifiant, sessionId: Identifiant.nullable(), complement: z.boolean().optional() })
    .safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return avecEquipe("rattacher", async (acteur) => {
    await rattacherCanal(acteur, lu.data.canalId, lu.data.sessionId, lu.data.complement ?? false);
    revalidatePath("/planner/clients");
    return {};
  });
}

/** Retire l'accord Google d'une chaîne YouTube : le canal repasse en publication à la main. */
export async function deconnecterChaine(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ canalId: Identifiant }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return avecEquipe("deconnecterChaine", async (acteur) => {
    await deconnecterYoutube(acteur, lu.data.canalId);
    revalidatePath("/planner/clients");
    return {};
  });
}

/** Retire l'accord Meta d'une page Facebook : le canal repasse en publication à la main. */
export async function deconnecterPage(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ canalId: Identifiant }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return avecEquipe("deconnecterPage", async (acteur) => {
    await deconnecterMeta(acteur, lu.data.canalId);
    revalidatePath("/planner/clients");
    return {};
  });
}
