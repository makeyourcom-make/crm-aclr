/**
 * Registre des fournisseurs de publication (contrat, section 6).
 *
 *   fournisseurPour(canal, mode)   fournisseur à utiliser pour ENVOYER sur un canal
 *   fournisseurParId(id)           fournisseur déjà utilisé pour une cible (suivi, retrait)
 *
 * Garde-fou global : en mode « simulation », `fournisseurPour` renvoie
 * SIMULATION pour TOUS les canaux, quel que soit le fournisseur réglé sur le
 * canal. Rien ne sort.
 */
import type { Fournisseur } from "@myc/planner-prisma";

import { modePublication } from "@planner/lib/config";
import { fournisseurManuel } from "@planner/lib/fournisseurs/manuel";
import { fournisseurMeta } from "@planner/lib/fournisseurs/meta";
import { fournisseurMetricool } from "@planner/lib/fournisseurs/metricool";
import { fournisseurNavigateur } from "@planner/lib/fournisseurs/navigateur";
import { fournisseurSimulation } from "@planner/lib/fournisseurs/simulation";
import { fournisseurSite } from "@planner/lib/fournisseurs/site";
import { fournisseurYoutube } from "@planner/lib/fournisseurs/youtube";
import type { FournisseurPublication } from "@planner/lib/fournisseurs/types";
import type { ModePublication } from "@planner/lib/mode";

export {
  CODE_A_VERIFIER,
  ErreurFournisseur,
  type ContexteCible,
  type DonneesErreurFournisseur,
  type EtatDuFournisseur,
  type FournisseurPublication,
  type MediaCible,
  type ResultatPublication,
  type ResultatVerification,
} from "@planner/lib/fournisseurs/types";

const FOURNISSEURS: Record<Fournisseur, FournisseurPublication> = {
  MANUEL: fournisseurManuel,
  SIMULATION: fournisseurSimulation,
  METRICOOL: fournisseurMetricool,
  NAVIGATEUR: fournisseurNavigateur,
  YOUTUBE: fournisseurYoutube,
  META: fournisseurMeta,
  SITE: fournisseurSite,
};

/**
 * Les fournisseurs proposés, dans l'ordre d'affichage des réglages. Metricool
 * n'en fait plus partie (décision du propriétaire, section 14 du contrat) : son
 * code reste pour suivre d'anciens envois, il n'est plus proposé nulle part.
 */
export function tousLesFournisseurs(): FournisseurPublication[] {
  return [FOURNISSEURS.NAVIGATEUR, FOURNISSEURS.YOUTUBE, FOURNISSEURS.META, FOURNISSEURS.SITE, FOURNISSEURS.MANUEL, FOURNISSEURS.SIMULATION];
}

/** Le fournisseur qui porte cet identifiant, sans garde-fou : pour suivre ou retirer un envoi déjà fait. */
export function fournisseurParId(id: Fournisseur): FournisseurPublication {
  return FOURNISSEURS[id];
}

/**
 * Le fournisseur à utiliser pour envoyer sur ce canal. En mode « simulation »,
 * c'est toujours SIMULATION.
 */
export function fournisseurPour(
  canal: { fournisseur: Fournisseur },
  mode: ModePublication = modePublication(),
): FournisseurPublication {
  if (mode === "simulation") return FOURNISSEURS.SIMULATION;
  return FOURNISSEURS[canal.fournisseur];
}
