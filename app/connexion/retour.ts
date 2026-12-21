/**
 * Page à rouvrir après la connexion, lue dans l'adresse de `/connexion`
 * (`?callbackUrl=…`) ou de `/connexion/lien` (`&suite=…`).
 *
 * Seul un chemin interne en sort ; tout le reste vaut « pas de suite ».
 */
import { headers } from "next/headers";

import { cheminDepuisRetour, cheminInterne } from "@planner/lib/comptes";
import { urlApplication } from "@planner/lib/config";

type Parametre = string | string[] | undefined;

/** Adresses sous lesquelles ce site répond (pour reconnaître une adresse complète). */
async function originesDuSite(): Promise<string[]> {
  const origines = new Set<string>();
  try {
    origines.add(new URL(urlApplication()).origin);
  } catch {
    // Adresse de l'application illisible : on se contente de l'hôte de la requête.
  }
  const entetes = await headers();
  const hote = entetes.get("x-forwarded-host") ?? entetes.get("host");
  if (hote && /^[a-z0-9.-]+(:\d+)?$/i.test(hote)) {
    origines.add(`http://${hote}`);
    origines.add(`https://${hote}`);
  }
  return [...origines];
}

/** `?callbackUrl=` de `/connexion` : chemin interne, ou adresse complète de ce site. */
export async function lireRetour(callbackUrl: Parametre): Promise<string | null> {
  if (typeof callbackUrl !== "string") return null;
  return cheminDepuisRetour(callbackUrl, await originesDuSite());
}

/** `&suite=` de `/connexion/lien` : chemin interne uniquement. */
export function lireSuite(suite: Parametre): string | null {
  return typeof suite === "string" ? cheminInterne(suite) : null;
}
