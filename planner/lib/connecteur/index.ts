/**
 * Connecteur Claude : la porte par laquelle Claude entre dans le Planner
 * (contrat, section 20).
 *
 *   repondreAuConnecteur(requete)   une requête du connecteur → sa réponse
 *
 * Protocole : MCP sur HTTP (« Streamable HTTP »), sans session : chaque
 * requête se suffit. La bibliothèque officielle sert la révision 2026-07-28 et
 * les clients d'avant (poignée de main `initialize`) depuis le même point
 * d'entrée. Une réponse est un simple objet JSON pour un client d'aujourd'hui,
 * un court flux (un seul message) pour un client d'avant.
 *
 * Avant toute chose, dans l'ordre :
 *   1. l'origine : une requête venue d'une page web d'un autre site est refusée (403) ;
 *   2. la clé (`Authorization: Bearer myc_…`) : sans clé valide, 401 et rien d'autre.
 * La bibliothèque ne vérifie ni l'un ni l'autre : c'est fait ici, devant elle.
 */
import { createMcpHandler } from "@modelcontextprotocol/server";

import { urlApplication } from "@planner/lib/config";
import { acteurDepuisCle, cleDepuisEnTete } from "@planner/lib/connecteur/cle";
import { creerServeurConnecteur } from "@planner/lib/connecteur/outils";
import type { ActeurUtilisateur } from "@planner/lib/permissions";

/** Sites dont une page web peut appeler le connecteur (en plus du Planner lui-même). */
const ORIGINES_DE_CLAUDE = ["https://claude.ai", "https://claude.com"];

/**
 * Vrai si l'en-tête `Origin` est absent (appel de serveur à serveur, le cas
 * normal) ou désigne le Planner ou Claude. Un navigateur pose toujours cet
 * en-tête sur une requête venue d'un autre site : c'est ce qui est refusé.
 */
export function origineAcceptee(origine: string | null | undefined): boolean {
  if (!origine) return true;
  let lue: string;
  try {
    lue = new URL(origine).origin;
  } catch {
    return false;
  }
  let planner: string | null = null;
  try {
    planner = new URL(urlApplication()).origin;
  } catch {
    planner = null;
  }
  return lue === planner || ORIGINES_DE_CLAUDE.includes(lue);
}

/**
 * Un seul gestionnaire pour toute l'application ; il construit un serveur neuf
 * à chaque requête, pour la personne reconnue devant lui (transmise dans
 * `authInfo.extra`) : rien n'est gardé entre deux appels.
 */
const gestionnaire = createMcpHandler(({ authInfo }) => {
  const acteur = authInfo?.extra?.acteur;
  if (!estActeurUtilisateur(acteur)) throw new Error("Connecteur appelé sans personne reconnue.");
  return creerServeurConnecteur(acteur);
});

function estActeurUtilisateur(valeur: unknown): valeur is ActeurUtilisateur {
  return (
    typeof valeur === "object" &&
    valeur !== null &&
    (valeur as { type?: unknown }).type === "utilisateur" &&
    typeof (valeur as { id?: unknown }).id === "string"
  );
}

function refus(statut: number, message: string, enTetes: Record<string, string> = {}): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32001, message }, id: null },
    { status: statut, headers: { "Cache-Control": "no-store", ...enTetes } },
  );
}

/** Sert une requête du connecteur. Ne lève jamais d'erreur. */
export async function repondreAuConnecteur(requete: Request): Promise<Response> {
  if (!origineAcceptee(requete.headers.get("origin"))) {
    return refus(403, "Origine refusée.");
  }

  try {
    const acteur = await acteurDepuisCle(cleDepuisEnTete(requete.headers.get("authorization")));
    if (!acteur) {
      return refus(401, "Clé du connecteur absente ou invalide. Crée une clé dans les Réglages du Planner, section « Claude ».", {
        "WWW-Authenticate": 'Bearer realm="MYC Planner"',
      });
    }
    // La clé elle-même n'est pas transmise plus loin : seule la personne l'est.
    const reponse = await gestionnaire.fetch(requete, {
      authInfo: { token: "cle-du-connecteur", clientId: acteur.id, scopes: [], extra: { acteur } },
    });
    reponse.headers.set("Cache-Control", "no-store");
    return reponse;
  } catch (erreur) {
    console.error("[connecteur] requête impossible à servir", erreur);
    return refus(500, "Le Planner n'a pas pu répondre. Réessaie dans un instant.");
  }
}
