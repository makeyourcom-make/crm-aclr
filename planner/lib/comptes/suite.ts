/**
 * Où aller après la connexion. Fichier pur (ni base, ni session).
 *
 * Une « suite » est un chemin interne : il commence par une seule barre
 * oblique et reste sur le site. Tout le reste (adresse d'un autre site,
 * `//exemple.ch`, barre inversée, caractère de contrôle) est écarté, pour
 * qu'un lien trafiqué ne puisse jamais envoyer quelqu'un ailleurs après sa
 * connexion.
 */
import type { Role } from "@myc/planner-prisma";

import { cheminDansLeCrm } from "@/lib/adresses-planner";
import { accueilPourRole, roleAutorise } from "@planner/lib/routes";

const ORIGINE_FACTICE = "http://interne.invalid";
const LONGUEUR_MAX = 1000;

/** Chemins qui n'ont pas de sens comme page d'arrivée (boucle, déconnexion, API). */
function estExclu(chemin: string): boolean {
  return (
    chemin === "/connexion" ||
    chemin.startsWith("/connexion/") ||
    chemin === "/api" ||
    chemin.startsWith("/api/")
  );
}

/**
 * Renvoie le chemin interne sûr (avec ses paramètres), ou null.
 *
 *   cheminInterne("/planner/espace/abc?onglet=calendrier")  → le même chemin
 *   cheminInterne("//exemple.ch")                    → null
 *   cheminInterne("https://exemple.ch/espace")       → null
 */
export function cheminInterne(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  const v = valeur.trim();
  if (v.length === 0 || v.length > LONGUEUR_MAX) return null;
  if (!v.startsWith("/") || v.startsWith("//")) return null;
  // Barre inversée et caractères de contrôle : certains navigateurs les lisent
  // comme une barre oblique ou les ignorent, ce qui ferait sortir du site.
  if (/[\\\u0000-\u001f\u007f]/.test(v)) return null;

  let url: URL;
  try {
    url = new URL(v, ORIGINE_FACTICE);
  } catch {
    return null;
  }
  if (url.origin !== ORIGINE_FACTICE) return null;
  if (url.pathname.startsWith("//")) return null;
  if (estExclu(url.pathname)) return null;
  return `${cheminDansLeCrm(url.pathname)}${url.search}${url.hash}`;
}

/**
 * Lit le paramètre `callbackUrl` de `/connexion`.
 *
 * Le garde d'accès écrit l'adresse complète de la page demandée
 * (« http://localhost:3100/calendrier ») : elle est acceptée seulement si elle
 * pointe vers ce site (`origines`), et seul son chemin est gardé.
 */
export function cheminDepuisRetour(valeur: unknown, origines: readonly string[]): string | null {
  const direct = cheminInterne(valeur);
  if (direct) return direct;
  if (typeof valeur !== "string") return null;
  const v = valeur.trim();
  if (v.length === 0 || v.length > LONGUEUR_MAX || !/^https?:\/\//i.test(v)) return null;
  try {
    const url = new URL(v);
    if (!origines.includes(url.origin)) return null;
    return cheminInterne(`${url.pathname}${url.search}${url.hash}`);
  } catch {
    return null;
  }
}

/**
 * Page d'arrivée après la connexion : la suite demandée si elle est sûre et si
 * ce rôle peut l'ouvrir, sinon l'accueil du rôle (équipe : « / », client :
 * « /espace »).
 */
export function cheminApresConnexion(role: Role, suite: unknown): string {
  const chemin = cheminInterne(suite);
  if (chemin) {
    const sansParametres = chemin.split(/[?#]/)[0];
    if (roleAutorise(sansParametres, role)) return chemin;
  }
  return accueilPourRole(role);
}

/** Ajoute la suite (si elle est sûre) à un lien de connexion déjà formé. */
export function ajouterSuite(lien: string, suite: unknown): string {
  const chemin = cheminInterne(suite);
  if (!chemin) return lien;
  return `${lien}${lien.includes("?") ? "&" : "?"}suite=${encodeURIComponent(chemin)}`;
}
