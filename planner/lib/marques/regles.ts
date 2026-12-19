/**
 * Règles pures des clients (marques), de leurs canaux et de leurs liens de
 * partage. Aucun accès à la base : ce fichier s'importe aussi bien dans le
 * navigateur (formulaires) que dans lib/marques/index.ts, et il se teste seul.
 */
import type { DroitClient, Fournisseur, Reseau } from "@myc/planner-prisma";

import { contraste, couleurSure } from "@planner/lib/couleurs";

// ───────────────────────── Couleurs ─────────────────────────

/**
 * Couleurs proposées pour un client (calendrier, avatar). Toutes restent
 * visibles sur une carte blanche (contraste d'au moins 3:1) et portent un
 * texte lisible (voir `texteLisibleSur`).
 */
export const PALETTE_MARQUES = [
  "#3B6FF6",
  "#12A150",
  "#7C5CFC",
  "#E5484D",
  "#2F4470",
  "#D6409F",
  "#0B7A75",
  "#B4540A",
  "#8E4EC6",
  "#0E7490",
  "#5C7C2F",
  "#C4314B",
  "#8A6D1B",
  "#3E63DD",
] as const;

/** Nom de chaque couleur de la palette, pour les lecteurs d'écran et les infobulles. */
export const NOMS_COULEURS: Record<(typeof PALETTE_MARQUES)[number], string> = {
  "#3B6FF6": "Bleu",
  "#12A150": "Vert",
  "#7C5CFC": "Violet",
  "#E5484D": "Rouge",
  "#2F4470": "Bleu nuit",
  "#D6409F": "Rose",
  "#0B7A75": "Vert sapin",
  "#B4540A": "Brun orangé",
  "#8E4EC6": "Mauve",
  "#0E7490": "Bleu pétrole",
  "#5C7C2F": "Olive",
  "#C4314B": "Framboise",
  "#8A6D1B": "Ocre",
  "#3E63DD": "Indigo",
};

/** Nom d'une couleur de la palette ; « Couleur actuelle » pour une couleur choisie ailleurs. */
export function nomCouleur(couleur: string): string {
  return (NOMS_COULEURS as Record<string, string>)[couleurSure(couleur, "")] ?? "Couleur actuelle";
}

/** Contraste minimal d'une couleur de la palette sur fond blanc. */
export const CONTRASTE_MIN_PALETTE = 3;

/**
 * Couleur par défaut d'un nouveau client : la couleur de la palette la moins
 * utilisée par les clients existants (à égalité, la première de la palette),
 * pour que deux clients voisins du calendrier ne se confondent pas.
 */
export function couleurParDefaut(couleursUtilisees: readonly (string | null | undefined)[]): string {
  const usages = new Map<string, number>(PALETTE_MARQUES.map((c) => [c, 0]));
  for (const couleur of couleursUtilisees) {
    const normale = couleurSure(couleur, "");
    if (usages.has(normale)) usages.set(normale, (usages.get(normale) ?? 0) + 1);
  }
  let choix: string = PALETTE_MARQUES[0];
  let minimum = Number.POSITIVE_INFINITY;
  for (const couleur of PALETTE_MARQUES) {
    const n = usages.get(couleur) ?? 0;
    if (n < minimum) {
      minimum = n;
      choix = couleur;
    }
  }
  return choix;
}

/** Vrai si la couleur reste visible sur une carte blanche. */
export function couleurVisibleSurBlanc(couleur: string): boolean {
  return contraste(couleurSure(couleur), "#FFFFFF") >= CONTRASTE_MIN_PALETTE;
}

// ───────────────────────── Identifiant d'adresse ─────────────────────────

/**
 * Premier identifiant libre à partir d'une base : « atelier », puis
 * « atelier-2 », « atelier-3 »…
 */
export function slugLibre(base: string, pris: ReadonlySet<string> | readonly string[]): string {
  const occupes = pris instanceof Set ? pris : new Set(pris as readonly string[]);
  if (!occupes.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidat = `${base}-${n}`;
    if (!occupes.has(candidat)) return candidat;
  }
}

// ───────────────────────── Fuseaux ─────────────────────────

/** Fuseaux proposés dans les listes (le fuseau actuel d'un client s'y ajoute s'il n'y est pas). */
export const FUSEAUX_PROPOSES = [
  "Europe/Zurich",
  "Europe/Paris",
  "Europe/Brussels",
  "Europe/Luxembourg",
  "Europe/Berlin",
  "Europe/Rome",
  "Europe/Madrid",
  "Europe/Lisbon",
  "Europe/London",
  "America/Montreal",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Dubai",
  "Asia/Singapore",
  "Australia/Sydney",
] as const;

// ───────────────────────── Canaux ─────────────────────────

export const FOURNISSEURS_CANAL = ["MANUEL", "SIMULATION", "METRICOOL"] as const satisfies readonly Fournisseur[];

/**
 * Ce que l'écran propose. Metricool n'est plus proposé (contrat, section 14) ;
 * la fenêtre connectée se règle depuis l'écran « Connexions », pas ici.
 */
export const FOURNISSEURS_PROPOSES = ["MANUEL", "SIMULATION"] as const satisfies readonly Fournisseur[];

/** Les trois façons de publier un canal, expliquées sans jargon. */
export const EXPLICATIONS_FOURNISSEUR: Record<Fournisseur, { titre: string; detail: string }> = {
  MANUEL: {
    titre: "À la main, avec un rappel",
    detail:
      "À l'heure prévue, tu reçois un e-mail avec le texte et les médias. Tu publies toi-même, puis tu coches « publiée ».",
  },
  SIMULATION: {
    titre: "Simulation, pour les essais",
    detail:
      "Rien ne sort vraiment : le Planner fait comme si la publication était partie. Idéal pour tester ou former quelqu'un.",
  },
  METRICOOL: {
    titre: "Par le compte Metricool (ancien réglage)",
    detail:
      "Ancien réglage : le Planner ne publie plus par Metricool. Choisis une autre façon de publier.",
  },
  NAVIGATEUR: {
    titre: "Par une fenêtre connectée",
    detail:
      "Le Planner publie lui-même, dans une fenêtre du navigateur connectée au compte. Le rattachement se fait depuis la fiche du client, bouton « Synchroniser ».",
  },
  YOUTUBE: {
    titre: "Par la connexion officielle YouTube",
    detail:
      "Le Planner envoie lui-même la vidéo à YouTube, avec l'accord donné sur l'écran de Google. La connexion se fait depuis la fiche du client, bouton « Synchroniser ».",
  },
  META: {
    titre: "Par la connexion officielle Meta",
    detail:
      "Le Planner publie lui-même sur la page Facebook ou le compte Instagram, par le service officiel de Meta, avec l'accord donné sur l'écran de Meta. La connexion se fait depuis la fiche du client, bouton « Synchroniser ».",
  },
  SITE: {
    titre: "Par le blog du site",
    detail:
      "Le Planner met lui-même l'article en ligne à l'heure prévue : il garde l'article et fabrique sa page, le site la montre sous sa propre adresse. Cela se règle depuis la fiche du client, bouton « Régler le blog ».",
  },
};

export const SOUS_TYPES_LINKEDIN = ["PAGE", "PROFIL"] as const;
export type SousTypeLinkedin = (typeof SOUS_TYPES_LINKEDIN)[number];

export const LIBELLES_SOUS_TYPE: Record<SousTypeLinkedin, string> = {
  PAGE: "Page d'entreprise",
  PROFIL: "Profil personnel",
};

/** Sur Facebook, on dit « Page » tout court. */
const LIBELLES_SOUS_TYPE_FACEBOOK: Record<SousTypeLinkedin, string> = {
  PAGE: "Page",
  PROFIL: "Profil personnel",
};

/** Réseaux où un canal est soit une page, soit le profil personnel de quelqu'un. */
export function aPageOuProfil(reseau: Reseau): boolean {
  return reseau === "LINKEDIN" || reseau === "FACEBOOK";
}

/** Les deux types de compte d'un réseau « page ou profil », avec leurs mots à lui. */
export function libellesSousType(reseau: Reseau): Record<SousTypeLinkedin, string> {
  return reseau === "FACEBOOK" ? LIBELLES_SOUS_TYPE_FACEBOOK : LIBELLES_SOUS_TYPE;
}

/** Libellé du sous-type d'un canal, ou null s'il n'y en a pas à afficher. */
export function libelleSousType(reseau: Reseau, sousType: string | null | undefined): string | null {
  if (!aPageOuProfil(reseau) || !sousType) return null;
  return (libellesSousType(reseau) as Record<string, string>)[sousType] ?? null;
}

/** Moteurs qu'on peut choisir pour un réseau. Un site se publie à la main ; il passe « par le blog » en réglant son blog, pas ici. */
export function fournisseursPermis(reseau: Reseau): readonly Fournisseur[] {
  return reseau === "SITE_WEB" ? ["MANUEL"] : FOURNISSEURS_PROPOSES;
}

/**
 * Moteur proposé d'office pour un nouveau canal : à la main pour un site ;
 * par Metricool si le client y a déjà une marque (son numéro est connu) ;
 * à la main sinon, la seule façon qui ne demande rien de plus.
 */
export function fournisseurParDefaut(
  reseau: Reseau,
  numeroMetricoolConnu?: string | null,
): Fournisseur {
  if (reseau === "SITE_WEB") return "MANUEL";
  return numeroMetricoolConnu ? "METRICOOL" : "MANUEL";
}

/** Exemple de libellé à montrer dans le champ, selon le réseau. */
export const EXEMPLES_LIBELLE_CANAL: Record<Reseau, string> = {
  INSTAGRAM: "@nomducompte",
  FACEBOOK: "Nom de la page",
  LINKEDIN: "Nom de la page ou de la personne",
  TIKTOK: "@nomducompte",
  YOUTUBE: "Nom de la chaîne",
  GBP: "Nom de l'établissement, ville",
  SITE_WEB: "monsite.ch",
};

// ───────────────────────── Adresses web ─────────────────────────

/**
 * Adresse web saisie à la main : « monsite.ch » devient « https://monsite.ch ».
 * Renvoie null si la saisie est vide, et `undefined` si ce n'est pas une
 * adresse web valable.
 */
export function normaliserAdresseWeb(valeur: string | null | undefined): string | null | undefined {
  const brut = (valeur ?? "").trim();
  if (brut === "") return null;
  if (/\s/.test(brut)) return undefined;
  const avecProtocole = /^[a-z][a-z0-9+.-]*:\/\//i.test(brut) ? brut : `https://${brut}`;
  try {
    const url = new URL(avecProtocole);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    if (!url.hostname.includes(".") || url.hostname.endsWith(".")) return undefined;
    if (url.username || url.password) return undefined;
    return url.toString().replace(/\/$/, "");
  } catch {
    return undefined;
  }
}

/** Adresse sans « https:// » ni barre finale, pour l'affichage. */
export function adresseCourte(adresse: string): string {
  return adresse.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}

// ───────────────────────── Liens de partage ─────────────────────────

export type EtatLienPartage = "actif" | "expire" | "revoque";

export const LIBELLES_ETAT_LIEN: Record<EtatLienPartage, string> = {
  actif: "Actif",
  expire: "Expiré",
  revoque: "Révoqué",
};

/** État d'un lien de partage à un instant donné (révoqué l'emporte sur expiré). */
export function etatLienPartage(
  lien: { revoqueLe: Date | string | null; expireLe: Date | string | null },
  maintenant: Date = new Date(),
): EtatLienPartage {
  if (lien.revoqueLe) return "revoque";
  if (lien.expireLe && new Date(lien.expireLe).getTime() <= maintenant.getTime()) return "expire";
  return "actif";
}

/** Durées de validité proposées à la création d'un lien (jours ; null = sans limite). */
export const DUREES_LIEN: readonly { jours: number | null; libelle: string }[] = [
  { jours: 30, libelle: "30 jours" },
  { jours: 7, libelle: "7 jours" },
  { jours: 90, libelle: "3 mois" },
  { jours: 365, libelle: "1 an" },
  { jours: null, libelle: "Sans limite" },
];

export const DUREE_LIEN_MAX_JOURS = 730;

/** Ce que permet un lien ou un contact, dit simplement. */
export const LIBELLES_DROIT_COURT: Record<DroitClient, string> = {
  VALIDATION: "Peut valider",
  LECTURE: "Lecture seule",
};

// ───────────────────────── Liste des clients ─────────────────────────

/** Texte ramené à des minuscules sans accent, pour chercher sans se soucier de la casse. */
export function normaliserRecherche(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface ClientFiltrable {
  nom: string;
  groupe: string | null;
  archive: boolean;
}

/**
 * Clients à montrer : sans les archives sauf demande, et dont le nom ou le
 * groupe contient chaque mot de la recherche.
 */
export function filtrerClients<T extends ClientFiltrable>(
  clients: readonly T[],
  recherche: string,
  avecArchives: boolean,
): T[] {
  const mots = normaliserRecherche(recherche).split(" ").filter(Boolean);
  return clients.filter((client) => {
    if (client.archive && !avecArchives) return false;
    if (mots.length === 0) return true;
    const texte = normaliserRecherche(`${client.nom} ${client.groupe ?? ""}`);
    return mots.every((mot) => texte.includes(mot));
  });
}

export interface GroupeClients<T> {
  /** Nom du groupe ; null pour les clients sans groupe. */
  groupe: string | null;
  clients: T[];
}

/**
 * Regroupe les clients : les groupes d'abord, par ordre alphabétique, puis les
 * clients sans groupe. Dans chaque groupe, l'ordre reçu est gardé. Les noms de
 * groupe qui ne diffèrent que par la casse ou les accents sont réunis.
 */
export function grouperClients<T extends ClientFiltrable>(clients: readonly T[]): GroupeClients<T>[] {
  const groupes = new Map<string, GroupeClients<T>>();
  const sansGroupe: T[] = [];
  for (const client of clients) {
    const nom = client.groupe?.trim();
    if (!nom) {
      sansGroupe.push(client);
      continue;
    }
    const cle = normaliserRecherche(nom);
    const existant = groupes.get(cle);
    if (existant) existant.clients.push(client);
    else groupes.set(cle, { groupe: nom, clients: [client] });
  }
  const resultat = [...groupes.values()].sort((a, b) =>
    (a.groupe ?? "").localeCompare(b.groupe ?? "", "fr", { sensitivity: "base" }),
  );
  if (sansGroupe.length > 0) resultat.push({ groupe: null, clients: sansGroupe });
  return resultat;
}
