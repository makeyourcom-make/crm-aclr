/**
 * Témoins des aperçus « Voir comme » du Planner, vus depuis le CRM. Mêmes noms
 * que planner/lib/session.ts et planner/lib/constants.ts (recopiés du Planner) :
 * lib/__tests__/planner-gardes.test.ts vérifie qu'ils restent identiques.
 */
import { cookies } from "next/headers";

export const APERCU_PLANNER = "myc_voir_comme";
export const APERCU_PLANNER_VISIBLE = "myc_voir_comme_vu";
export const APERCU_PLANNER_RETOUR = "myc_voir_comme_retour";

/** Ferme l'aperçu du Planner : à faire avant d'ouvrir une autre vue, pour ne jamais en mélanger deux. */
export async function effacerApercuPlanner(): Promise<void> {
  const temoins = await cookies();
  temoins.delete(APERCU_PLANNER);
  temoins.delete(APERCU_PLANNER_VISIBLE);
  temoins.delete(APERCU_PLANNER_RETOUR);
}
