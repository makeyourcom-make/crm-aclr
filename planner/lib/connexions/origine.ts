/**
 * D'où part une connexion officielle (Meta, Google), pour y revenir ensuite :
 * l'écran « Connexions », la fiche d'un client (bouton « Synchroniser »), ou
 * l'espace d'un client (bouton « Connecter ma chaîne YouTube »).
 *
 * L'origine voyage dans un cookie posé au départ, à côté du témoin. Elle ne sert
 * qu'à choisir la page de retour : elle n'ouvre aucun droit (la fiche revérifie
 * l'accès), et l'adresse de retour est toujours construite ici, jamais reprise
 * telle quelle de ce que le navigateur envoie.
 *
 * Fichier pur : lisible par les routes comme par les pages.
 */

/** Cookies de l'origine (10 minutes, même chemin que le témoin de chaque service). */
export const COOKIE_ORIGINE_META = "planner_meta_origine";
export const COOKIE_ORIGINE_GOOGLE = "planner_google_origine";

/** Identifiant de client reçu du navigateur : gardé seulement s'il en a la forme. */
export function lireOrigineClient(valeur: string | null | undefined): string | null {
  return valeur && /^[a-z0-9]{8,40}$/.test(valeur) ? valeur : null;
}

/** D'où la connexion est partie : la fiche d'un client (équipe) ou l'espace d'un client. */
export interface Origine {
  lieu: "fiche" | "espace";
  /** Identifiant du client (de la marque). */
  id: string;
}

const PREFIXE_ESPACE = "espace.";

/** Valeur à ranger dans le cookie d'origine ; chaîne vide s'il n'y en a pas. */
export function ecrireOrigine(origine: Origine | null): string {
  if (!origine) return "";
  return origine.lieu === "espace" ? `${PREFIXE_ESPACE}${origine.id}` : origine.id;
}

/** Origine relue du cookie : gardée seulement si l'identifiant en a la forme. */
export function lireOrigine(valeur: string | null | undefined): Origine | null {
  if (!valeur) return null;
  const espace = valeur.startsWith(PREFIXE_ESPACE);
  const id = lireOrigineClient(espace ? valeur.slice(PREFIXE_ESPACE.length) : valeur);
  return id ? { lieu: espace ? "espace" : "fiche", id } : null;
}

export interface DestinationRetour {
  /** Page vers laquelle renvoyer après l'écran d'accord. */
  chemin: string;
  /** Chemin du cookie qui porte le message de retour : seule cette page le lit. */
  cheminCookie: string;
}

/**
 * Page de retour : la fiche ou l'espace du client d'où l'on vient. Sans origine :
 * « Connexions » pour l'équipe, l'accueil de l'espace pour un contact du client
 * (`pourClient`), qui n'a pas accès aux écrans de l'équipe.
 */
export function destinationRetour(
  origine: Origine | string | null,
  ancre: "meta" | "youtube",
  pourClient = false,
): DestinationRetour {
  const lue = typeof origine === "string" ? { lieu: "fiche" as const, id: origine } : origine;
  if (lue?.lieu === "espace") return { chemin: `/planner/espace/${lue.id}`, cheminCookie: `/planner/espace/${lue.id}` };
  if (pourClient) return { chemin: "/planner/espace", cheminCookie: "/planner/espace" };
  if (lue) return { chemin: `/planner/clients/${lue.id}?onglet=canaux`, cheminCookie: `/planner/clients/${lue.id}` };
  return { chemin: `/planner/connexions#${ancre}`, cheminCookie: "/planner/connexions" };
}
