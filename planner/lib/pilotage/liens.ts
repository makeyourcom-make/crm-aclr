/**
 * Adresses vers les autres écrans, fabriquées à un seul endroit.
 *
 * La liste des publications lit ses filtres dans l'adresse. Elle range les
 * publications par onglet (`onglet=a-valider`, `echecs`, `programmees`…) et
 * filtre par `client` et `reseau`. Les liens portent donc l'onglet qui
 * contient les états demandés, et aussi les paramètres convenus entre modules
 * (`etat`, répété pour plusieurs états combinés de lib/publications/etat.ts,
 * et `marque`), que la liste peut lire pour un filtre plus fin.
 *
 *   /publications?onglet=echecs&etat=echec&etat=partielle&client=<id>&marque=<id>&reseau=<réseau>
 *
 * Fichier pur.
 */
import type { Reseau } from "@myc/planner-prisma";

import type { EtatCombine } from "@planner/lib/publications/etat";

export const LIEN_NOUVELLE_PUBLICATION = "/planner/publications/nouvelle";
export const LIEN_CALENDRIER = "/planner/calendrier";
export const LIEN_CLIENTS = "/planner/clients";
export const LIEN_REGLAGES = "/planner/reglages";

/** Onglet de la liste des publications qui contient chaque état combiné. */
const ONGLET_DE_L_ETAT: Record<EtatCombine, string | null> = {
  brouillon: "brouillons",
  a_envoyer: "a-valider",
  en_attente: "a-valider",
  modifs_demandees: "a-valider",
  validation_en_retard: "a-valider",
  approuvee: "programmees",
  programmee: "programmees",
  deposee: "programmees",
  en_cours: "programmees",
  publiee: "publiees",
  partielle: "echecs",
  echec: "echecs",
  annulee: null,
};

export interface FiltresLienPublications {
  etats?: readonly EtatCombine[];
  marqueId?: string;
  reseau?: Reseau;
}

/** Adresse de la liste des publications, filtrée. */
export function lienPublications(filtres: FiltresLienPublications = {}): string {
  const parametres = new URLSearchParams();
  const etats = filtres.etats ?? [];
  // Un seul onglet à la fois : on ne le pose que si tous les états y tiennent.
  const onglets = new Set(etats.map((etat) => ONGLET_DE_L_ETAT[etat]));
  const [onglet] = [...onglets];
  if (onglets.size === 1 && onglet) parametres.set("onglet", onglet);
  for (const etat of etats) parametres.append("etat", etat);
  if (filtres.marqueId) {
    parametres.set("client", filtres.marqueId);
    parametres.set("marque", filtres.marqueId);
  }
  if (filtres.reseau) parametres.set("reseau", filtres.reseau);
  const requete = parametres.toString();
  return requete ? `/planner/publications?${requete}` : "/planner/publications";
}

export function lienPublication(id: string): string {
  return `/planner/publications/${encodeURIComponent(id)}`;
}

export function lienClient(id: string): string {
  return `/planner/clients/${encodeURIComponent(id)}`;
}

// ───────────────────────── Réglages ─────────────────────────

export const SECTIONS_REGLAGES = ["publication", "emails", "connecteur", "systeme", "activite", "donnees"] as const;
export type SectionReglages = (typeof SECTIONS_REGLAGES)[number];

export const LIBELLES_SECTION: Record<SectionReglages, string> = {
  publication: "Publication",
  emails: "E-mails",
  connecteur: "Claude",
  systeme: "Système",
  activite: "Activité",
  donnees: "Données",
};

/** Section demandée dans l'adresse ; « publication » par défaut. */
export function lireSection(valeur: string | string[] | undefined): SectionReglages {
  const v = Array.isArray(valeur) ? valeur[0] : valeur;
  return (SECTIONS_REGLAGES as readonly string[]).includes(v ?? "")
    ? (v as SectionReglages)
    : "publication";
}

/** Adresse d'une section des réglages, avec ses paramètres (les vides sont omis). */
export function lienReglages(
  section: SectionReglages,
  parametres: Record<string, string | number | null | undefined> = {},
): string {
  const requete = new URLSearchParams();
  if (section !== "publication") requete.set("section", section);
  for (const [cle, valeur] of Object.entries(parametres)) {
    if (valeur === null || valeur === undefined || valeur === "") continue;
    requete.set(cle, String(valeur));
  }
  const texte = requete.toString();
  return texte ? `/planner/reglages?${texte}` : "/planner/reglages";
}

/** Premier exemplaire d'un paramètre d'adresse, rogné ; null s'il est vide ou trop long. */
export function lireParametre(valeur: string | string[] | undefined, longueurMax = 120): string | null {
  const v = (Array.isArray(valeur) ? valeur[0] : valeur)?.trim() ?? "";
  if (!v || v.length > longueurMax) return null;
  return v;
}

/** Numéro de page lu dans l'adresse : entier à partir de 1. */
export function lirePage(valeur: string | string[] | undefined): number {
  const n = Number.parseInt(lireParametre(valeur, 6) ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}
