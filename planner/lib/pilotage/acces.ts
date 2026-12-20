/**
 * Gardes du module « Pilotage ». Chaque lecture des réglages commence par
 * `exigerAdministrateur` : une page qui oublierait sa propre garde ne
 * suffirait pas à faire sortir le journal des e-mails (qui contient des liens
 * de connexion en mode essai) ni le journal d'activité.
 */
import { ErreurAcces } from "@planner/lib/erreurs";
import { estAdmin, estEquipe, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

const RESERVE_ADMIN = "Cette page est réservée à l'administrateur.";
const RESERVE_EQUIPE = "Cette page est réservée à l'équipe.";

/** Lève `ErreurAcces("interdit")` si l'acteur n'est pas l'administrateur. */
export function exigerAdministrateur(acteur: Acteur): asserts acteur is ActeurUtilisateur {
  if (!estAdmin(acteur)) throw new ErreurAcces("interdit", RESERVE_ADMIN);
}

/** Lève `ErreurAcces("interdit")` si l'acteur n'est pas de l'équipe. */
export function exigerMembreEquipe(acteur: Acteur): asserts acteur is ActeurUtilisateur {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", RESERVE_EQUIPE);
}
