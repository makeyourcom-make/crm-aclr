/**
 * Connecteur Claude : point d'entrée unique (contrat, section 20).
 *
 * Adresse à donner à Claude comme connecteur personnalisé : `<site>/api/mcp`,
 * avec la clé créée dans Réglages → Claude, envoyée en
 * `Authorization: Bearer myc_…`. Hors du proxy (pas de session) : la clé est
 * la seule protection, vérifiée à chaque requête par lib/connecteur.
 *
 * `maxDuration` : l'import d'une vidéo par lien peut prendre plusieurs minutes.
 */
import { repondreAuConnecteur } from "@planner/lib/connecteur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(requete: Request) {
  return repondreAuConnecteur(requete);
}

export async function GET(requete: Request) {
  return repondreAuConnecteur(requete);
}

export async function DELETE(requete: Request) {
  return repondreAuConnecteur(requete);
}
