/**
 * Onglets de la fiche d'un client (`/planner/clients/[id]?onglet=…`). Fichier pur :
 * lu par la page (serveur) et par les onglets (navigateur).
 */
export const ONGLETS_FICHE = ["calendrier", "propositions", "tendances", "statistiques", "marque", "canaux", "engagement", "reglages"] as const;
export type OngletFiche = (typeof ONGLETS_FICHE)[number];

/** Onglet ouvert quand l'adresse n'en demande aucun : le calendrier du client. */
export const ONGLET_PAR_DEFAUT: OngletFiche = "calendrier";

/**
 * Anciens onglets fusionnés : « Contacts » et « Lien » dans « Accès » (section 30),
 * puis « Accès » dans « Réglages » (section 64). Les liens d'avant y mènent toujours.
 */
const ANCIENS: Record<string, OngletFiche> = { contacts: "reglages", lien: "reglages", acces: "reglages" };

/** Onglet demandé dans l'adresse ; « calendrier » pour toute valeur inconnue. */
export function lireOnglet(valeur: unknown): OngletFiche {
  if (typeof valeur === "string" && valeur in ANCIENS) return ANCIENS[valeur];
  return (ONGLETS_FICHE as readonly unknown[]).includes(valeur) ? (valeur as OngletFiche) : ONGLET_PAR_DEFAUT;
}
