/**
 * Lien de retour d'une publication : on revient à l'écran d'où on l'a ouverte
 * (calendrier d'un client à la même semaine, calendrier général, liste
 * filtrée…), porté par `?retour=<chemin>` dans l'adresse de la publication.
 *
 * L'application installée n'a pas de bouton « Précédent » : ce lien est le
 * seul moyen de revenir. Sans origine connue (notification, lien direct), il
 * mène au calendrier du client, à la semaine de la publication.
 */
import { cheminInterne } from "@planner/lib/comptes/suite";

/** Adresse d'une publication, avec l'écran où revenir. */
export function lienPublication(id: string, retour?: string | null): string {
  const base = `/planner/publications/${encodeURIComponent(id)}`;
  return retour ? `${base}?retour=${encodeURIComponent(retour)}` : base;
}

export interface RetourPublication {
  href: string;
  libelle: string;
}

/** Lit `?retour=` (il vient du navigateur : seul un chemin interne est accepté). */
export function retourDePublication(
  valeur: string | string[] | undefined,
  marque: { id: string; nom: string },
  /** Jour prévu de la publication (AAAA-MM-JJ), dans le fuseau du client. */
  jour?: string | null,
): RetourPublication {
  const fiche = `/planner/clients/${marque.id}`;
  const calendrierClient = {
    href: jour ? `${fiche}?semaine=${jour}` : fiche,
    libelle: `Calendrier ${marque.nom}`,
  };
  const chemin = cheminInterne(valeur);
  if (!chemin) return calendrierClient;
  const page = chemin.split(/[?#]/)[0];
  if (page === fiche) return { ...calendrierClient, href: chemin };
  if (page === "/planner/calendrier") return { href: chemin, libelle: "Calendrier" };
  if (page === "/planner/publications") return { href: chemin, libelle: "Publications" };
  return calendrierClient;
}
