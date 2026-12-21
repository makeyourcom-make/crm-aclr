/**
 * Session « Production seule » : une personne qui a un compte de production
 * (collaborateur ou contact client de l'ex-Planner) mais PAS de compte CRM.
 *
 * Cookie à part, chiffré avec AUTH_SECRET : ce n'est pas une session du CRM.
 * `getSessionUser()` et `requireUser()` l'ignorent, donc aucune page ni action
 * du CRM ne s'ouvre avec elle ; le proxy la limite en plus à la rubrique
 * Production. Le compte est relu en base à chaque requête (planner/lib/session).
 *
 * Fichier sans base ni bcrypt : lu aussi par le proxy.
 */
import { decode, encode } from "next-auth/jwt";

export type RoleProduction = "ADMIN" | "COLLABORATEUR" | "CLIENT";

const SECURISE = process.env.NODE_ENV === "production";
export const COOKIE_PRODUCTION = SECURISE ? "__Host-myc_production" : "myc_production";
/** En-tête posé par le proxy quand il a lui-même reconnu cette session. */
export const ENTETE_PRODUCTION = "x-myc-production";
/** Cookies de la session du CRM (Auth.js), en ligne et en local. */
export const COOKIES_CRM = ["__Secure-authjs.session-token", "authjs.session-token"] as const;

/** 30 jours, renouvelés à l'usage, comme la session du CRM. */
const DUREE = 60 * 60 * 24 * 30;
const RENOUVELLEMENT = 60 * 60 * 24;

export const OPTIONS_COOKIE_PRODUCTION = {
  httpOnly: true,
  sameSite: "lax",
  secure: SECURISE,
  path: "/",
  maxAge: DUREE,
} as const;

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET manquant.");
  return s;
}

export function fabriquerJetonProduction(id: string, role: RoleProduction): Promise<string> {
  return encode({ token: { id, roleProduction: role }, secret: secret(), salt: COOKIE_PRODUCTION, maxAge: DUREE });
}

export async function lireJetonProduction(
  jeton: string | undefined,
): Promise<{ id: string; role: RoleProduction; aRenouveler: boolean } | null> {
  if (!jeton) return null;
  try {
    const lu = await decode({ token: jeton, secret: secret(), salt: COOKIE_PRODUCTION });
    const role = lu?.roleProduction;
    if (typeof lu?.id !== "string" || (role !== "ADMIN" && role !== "COLLABORATEUR" && role !== "CLIENT")) return null;
    return { id: lu.id, role, aRenouveler: Date.now() / 1000 - (lu.iat ?? 0) > RENOUVELLEMENT };
  } catch {
    // Jeton expiré ou abîmé : personne.
    return null;
  }
}

/** Chemins ouverts à une session « Production seule ». Tout le reste du CRM lui est fermé. */
export function cheminProductionPermis(chemin: string, role: RoleProduction): boolean {
  // Compte de production désactivé : cette page renvoie vers la connexion.
  if (chemin === "/planner-acces") return true;
  const accordClient = chemin === "/api/google/connexion" || chemin === "/api/google/retour";
  if (role === "CLIENT") {
    return chemin === "/planner/espace" || chemin.startsWith("/planner/espace/") || accordClient;
  }
  return (
    chemin === "/planner" ||
    chemin.startsWith("/planner/") ||
    chemin.startsWith("/api/planner/") ||
    accordClient ||
    chemin === "/api/meta/connexion" ||
    chemin === "/api/meta/retour"
  );
}

export const accueilProduction = (role: RoleProduction) => (role === "CLIENT" ? "/planner/espace" : "/planner");
