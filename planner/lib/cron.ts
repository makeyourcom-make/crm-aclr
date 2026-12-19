/**
 * Protection du point d'entrée du moteur (`GET /api/cron/tick`).
 *
 * L'appelant doit envoyer `Authorization: Bearer ${CRON_SECRET}`. Si la
 * variable manque côté serveur, tout est refusé : un moteur ouvert à tous
 * serait pire qu'un moteur à l'arrêt.
 */
import { createHash, timingSafeEqual } from "node:crypto";

function empreinte(valeur: string): Buffer {
  return createHash("sha256").update(valeur, "utf8").digest();
}

/**
 * Vrai si l'en-tête Authorization porte le bon secret.
 * Comparaison à temps constant (sur des empreintes de même longueur).
 */
export function secretCronValide(
  enTeteAuthorization: string | null | undefined,
  secret: string | undefined = process.env.PLANNER_CRON_SECRET,
): boolean {
  if (!secret || !enTeteAuthorization) return false;
  const attendu = `Bearer ${secret}`;
  return timingSafeEqual(empreinte(enTeteAuthorization), empreinte(attendu));
}
