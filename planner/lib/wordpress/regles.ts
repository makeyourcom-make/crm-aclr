/**
 * Connexion à un site WordPress (contrat, section 81). Fichier pur, lisible
 * dans le navigateur : ce que montre l'écran, et la forme de la clé.
 */
import type { Hebergement } from "@planner/lib/hebergement/regles";

/** Ce que devient un article à l'heure prévue. */
export const ARRIVEES = [
  { cle: "brouillon", libelle: "Brouillon dans WordPress", aide: "L'article arrive prêt dans WordPress, invisible pour les visiteurs. Quelqu'un de l'équipe le relit et le publie." },
  { cle: "publie", libelle: "En ligne directement", aide: "L'article programmé ici paraît sur le site à l'heure prévue, sans autre geste." },
] as const;
export type Arrivee = (typeof ARRIVEES)[number]["cle"];

/** État de la connexion, sans aucun secret. */
export interface EtatWordpress {
  etat: "RELIE" | "A_REFAIRE" | "NON_RELIE";
  origine: string | null;
  utilisateur: string | null;
  compte: string | null;
  arrivee: Arrivee;
  /** Dernier test réussi, ISO 8601. */
  verifieLe: string | null;
}
export const WORDPRESS_NON_RELIE: EtatWordpress = { etat: "NON_RELIE", origine: null, utilisateur: null, compte: null, arrivee: "brouillon", verifieLe: null };

/** Un mot de passe d'application fait 24 lettres et chiffres, montrés par groupes de quatre. Null si ce n'en est pas un. */
export function cleApplication(saisie: string): string | null {
  const propre = saisie.replace(/\s+/g, "");
  return /^[A-Za-z0-9]{24}$/.test(propre) ? propre : null;
}

/** Page de WordPress où créer la clé, avec son nom déjà rempli. Null si l'adresse du site n'est pas lisible. */
export function pageDeLaCle(site: string | null): string | null {
  try {
    const u = new URL(site ?? "");
    return u.protocol === "https:" ? `${u.origin}/wp-admin/authorize-application.php?app_name=Make%20Your%20Com` : null;
  } catch {
    return null;
  }
}

/**
 * L'hébergement tel qu'il est vraiment : sur un WordPress ou un Netlify, « accès
 * automatique » n'est vrai que si la connexion a été testée. Sans elle, le
 * site est « sans accès », quoi qu'une personne ait coché.
 */
export function hebergementReel(h: Hebergement | null, relie: boolean): Hebergement | null {
  if (!h || (h.plateforme !== "wordpress" && h.plateforme !== "netlify")) return h;
  if (relie) return { ...h, acces: "automatique" };
  return h.acces === "automatique" ? { ...h, acces: "aucun" } : h;
}
