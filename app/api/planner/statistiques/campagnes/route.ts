/**
 * Chiffres Google Ads d'un client pour sa fiche, à une adresse sans « ads » : un
 * bloqueur de publicité vide la réponse de `/api/planner/statistiques/ads` (constaté le
 * 16.12.2026). L'ancienne adresse reste pour les pages déjà ouvertes.
 */
export { GET } from "../ads/route";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
