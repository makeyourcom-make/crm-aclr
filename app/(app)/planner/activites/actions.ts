"use server";

/**
 * Actions de l'écran « Activité » (contrat, section 25) : régler le suivi d'un
 * compte, demander une lecture, poser un geste sur une activité.
 * Fines enveloppes : forme de la saisie, session, appel à `lib/activites`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { demanderGeste, demanderPassage, reglerSuivi, SchemaGeste } from "@planner/lib/activites";
import type { ActiviteVue, SuiviActivite } from "@planner/lib/activites/regles";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { estEquipe } from "@planner/lib/permissions";
import { acteurPourEcriture, messageSansSession } from "@planner/lib/session";

const ILLISIBLE = "Les informations envoyées ne sont pas lisibles. Recharge la page et réessaie.";
const Identifiant = z.string().trim().min(1).max(80);

/** Allume, éteint ou règle le suivi des activités d'un compte. */
export async function reglerSuiviCompte(saisie: unknown): Promise<ResultatAction<{ suivi: SuiviActivite }>> {
  const lu = z.object({ canalId: Identifiant, suivi: z.unknown() }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  const acteur = await acteurPourEcriture();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    const suivi = await reglerSuivi(acteur, lu.data.canalId, lu.data.suivi);
    revalidatePath("/planner/activites");
    return { ok: true, suivi };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[activites.reglerSuiviCompte]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** Demande une lecture des commentaires et des abonnés tout de suite. */
export async function releverActivites(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ canalId: Identifiant }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  const acteur = await acteurPourEcriture();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    await demanderPassage(acteur, lu.data.canalId);
    revalidatePath("/planner/activites");
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[activites.releverActivites]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** Pose un geste sur une activité (aimer, répondre, s'abonner en retour, ranger). */
export async function gesteActivite(saisie: unknown): Promise<ResultatAction<{ activite: ActiviteVue }>> {
  const lu = z.object({ activiteId: Identifiant, geste: SchemaGeste }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  const acteur = await acteurPourEcriture();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    const activite = await demanderGeste(acteur, lu.data.activiteId, lu.data.geste);
    revalidatePath("/planner/activites");
    return { ok: true, activite };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[activites.gesteActivite]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}
