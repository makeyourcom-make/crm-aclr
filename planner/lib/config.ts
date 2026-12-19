/**
 * Réglages d'exécution non secrets, lus dans l'environnement, typés et validés.
 *
 *   modePublication()  "simulation" | "brouillon" | "reel"   (défaut : simulation)
 *   modeEmail()        "essai" | "reel"                       (défaut : essai)
 *   urlApplication()   adresse publique, sans barre finale
 *
 * Règle commune : une valeur absente ou inconnue retombe sur le choix le plus
 * prudent (rien ne sort, rien n'est envoyé). Aucun secret ne passe par ici :
 * les clés (RESEND_API_KEY, CRON_SECRET…) se lisent là où elles servent.
 */
import { lireModePublication, type ModePublication } from "@planner/lib/mode";

export type { ModePublication } from "@planner/lib/mode";

export type ModeEmailActif = "essai" | "reel";

const URL_LOCALE = "http://localhost:3100";

/** Mode de publication actif (variable MODE_PUBLICATION). */
export function modePublication(): ModePublication {
  return lireModePublication(process.env.PLANNER_MODE_PUBLICATION);
}

/** Interprète une valeur de EMAIL_MODE ; tout ce qui n'est pas « reel » vaut « essai ». */
export function lireModeEmail(valeur: string | undefined | null): ModeEmailActif {
  const v = (valeur ?? "").trim().toLowerCase();
  return v === "reel" || v === "réel" ? "reel" : "essai";
}

/** Mode d'envoi des e-mails actif (variable EMAIL_MODE). */
export function modeEmail(): ModeEmailActif {
  return lireModeEmail(process.env.PLANNER_EMAIL_MODE);
}

/** Interprète une adresse d'application ; null si elle n'est pas une adresse http(s). */
export function lireUrlApplication(valeur: string | undefined | null): string | null {
  const v = (valeur ?? "").trim();
  if (!v) return null;
  try {
    const url = new URL(v);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const chemin = url.pathname.replace(/\/+$/, "");
    return `${url.origin}${chemin}`;
  } catch {
    return null;
  }
}

/**
 * Adresse publique de l'application, sans barre finale : sert à fabriquer les
 * liens des e-mails. Lue dans APP_URL, puis AUTH_URL, sinon l'adresse locale.
 */
export function urlApplication(): string {
  return (
    lireUrlApplication(process.env.PLANNER_APP_URL) ??
    lireUrlApplication(process.env.PLANNER_AUTH_URL) ??
    URL_LOCALE
  );
}

/** Expéditeur des e-mails (variable EMAIL_EXPEDITEUR), au format « Nom <adresse> ». */
export function expediteurEmail(): string {
  const v = (process.env.PLANNER_EMAIL_EXPEDITEUR ?? "").trim();
  return v || "MYC Planner <planner@example.test>";
}
