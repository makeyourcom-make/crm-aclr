/**
 * Travail régulier du référencement, tous les 15 jours (contrat, section 82). Fichier pur : mots-clés
 * visés, rapprochement avec les recherches Google, constats sur les pages, et
 * formes des améliorations proposées.
 *
 * L'agent ne touche qu'aux titres et descriptions Google, aux phrases et aux
 * liens entre les pages, et crée des pages d'après un modèle du site (section 88).
 * Le design, une page existante en entier, une extension, un prix, un
 * formulaire ou le paiement restent « à faire à la main », par une personne.
 */
import { z } from "zod";

import { memeAdresse, serrer } from "@planner/lib/referencement/page";

export const TITRE_MIN = 15;
export const TITRE_MAX = 65;
export const DESCRIPTION_MIN = 70;
export const DESCRIPTION_MAX = 160;
export const MODIFS_PAR_ENVOI = 10;
export const MODIFS_MAX = 150;
/** Pages lues au plus par analyse. */
export const PAGES_MAX = 60;
/**
 * Un site est repris un mercredi sur deux. 13 et non 14 : le robot part chaque
 * mercredi à la même heure, et un passage noté quelques minutes après 9h
 * repousserait sinon le suivant d'une semaine entière.
 */
export const PASSAGE_JOURS = 13;
/** Le même titre, la même phrase : pas retouchés par l'agent avant ce délai, le temps que Google les lise. */
export const REPRISE_JOURS = 28;
/** Contrôles complets de l'agent (indexation, vitesse, fiche Google) : une fois par mois. 27 : le robot passe à jour fixe. */
export const MENSUEL_JOURS = 27;
/** Sans nouvelle de l'agent propre au client depuis ce délai, l'agent commun reprend ses sites. */
export const AGENT_ABSENT_JOURS = 10;
export const CARNET_MAX = 5000;
/** Pages de référencement créées au plus par mois, en plus de l'article (Arthur, 24.12.2026). */
export const PAGES_PAR_MOIS = 3;
/** Période des positions Google : assez longue pour un petit site. */
export const PERIODE_JOURS = 90;

// ───────────────────────── Mots-clés visés ─────────────────────────

const VIDES = new Set("a au aux avec d de des du en et l la le les pour sur un une the for of with and mit und fur der die das con di e per il".split(" "));

/** Les mots d'une recherche, sans accents, pluriels ni petits mots. */
export function racines(texte: string): string[] {
  return texte
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((m) => m && !VIDES.has(m))
    .map((m) => (m.length > 3 ? m.replace(/[sx]$/, "").replace(/e+$/, "") : m));
}

/** « 1. sucre personnalisé », « Allemand : a, b » : un mot-clé par ligne, virgule, point-virgule ou point médian, dans l'ordre écrit. */
export function motsClesVises(texte: string): string[] {
  const vus = new Set<string>();
  const mots: string[] = [];
  for (const ligne of texte.split(/\r?\n|[;·•]/)) {
    const propre = ligne.replace(/^\s*(?:\d+\s*[.)-]|[-•*])\s*/, "");
    const suite = /^[^:,]{2,40}:\s*(.+)$/.exec(propre)?.[1] ?? propre;
    for (const brut of suite.split(",")) {
      const mot = serrer(brut).replace(/[.]+$/, "");
      const cle = racines(mot).join(" ");
      if (!cle || mot.length > 90 || vus.has(cle)) continue;
      vus.add(cle);
      mots.push(mot);
    }
  }
  return mots.slice(0, 40);
}

/** Adresses écrites dans « Pages importantes » (celles du site seulement). */
export function pagesImportantes(texte: string, site: string): string[] {
  let hote = "";
  try {
    hote = new URL(site).hostname.replace(/^www\./, "");
  } catch {
    return [];
  }
  const vues = new Set<string>();
  return (texte.match(/https?:\/\/[^\s,;)«»"']+/g) ?? []).filter((a) => {
    const cle = memeAdresse(a);
    if (!cle.startsWith(hote) || vues.has(cle)) return false;
    vues.add(cle);
    return true;
  });
}

/** La recherche contient tous les mots du mot-clé visé. */
export function correspond(motCle: string, recherche: string): boolean {
  const vise = racines(motCle);
  if (vise.length === 0) return false;
  const mots = new Set(racines(recherche));
  return vise.every((m) => mots.has(m));
}

export interface LigneRecherche {
  requete: string;
  page: string;
  clics: number;
  impressions: number;
  position: number | null;
}

const SchemaMot = z.object({
  mot: z.string(),
  impressions: z.number(),
  clics: z.number(),
  /** Position moyenne ; null : le site n'est jamais sorti sur cette recherche. */
  position: z.number().nullable(),
  /** Page du site que Google montre le plus. */
  page: z.string().nullable(),
  /** Autres pages montrées pour la même recherche : elles se font concurrence. */
  autresPages: z.array(z.string()),
  avant: z.object({ impressions: z.number(), clics: z.number(), position: z.number().nullable() }).nullable(),
});
export type MotSuivi = z.infer<typeof SchemaMot>;

function additionner(lignes: readonly LigneRecherche[]) {
  const impressions = lignes.reduce((n, l) => n + l.impressions, 0);
  const pesees = lignes.filter((l) => l.position !== null && l.impressions > 0);
  const poids = pesees.reduce((n, l) => n + l.impressions, 0);
  return {
    impressions,
    clics: lignes.reduce((n, l) => n + l.clics, 0),
    position: poids ? Math.round((pesees.reduce((n, l) => n + (l.position ?? 0) * l.impressions, 0) / poids) * 10) / 10 : null,
  };
}

export function suivreMots(mots: readonly string[], lignes: readonly LigneRecherche[], avant: readonly LigneRecherche[] | null): MotSuivi[] {
  return mots.map((mot) => {
    const siennes = lignes.filter((l) => correspond(mot, l.requete));
    const total = additionner(siennes);
    const parPage = new Map<string, { page: string; impressions: number }>();
    for (const l of siennes) {
      const cle = memeAdresse(l.page);
      const p = parPage.get(cle) ?? { page: l.page, impressions: 0 };
      p.impressions += l.impressions;
      parPage.set(cle, p);
    }
    const pages = [...parPage.values()].sort((a, b) => b.impressions - a.impressions);
    return {
      mot,
      ...total,
      page: pages[0]?.page ?? null,
      autresPages: pages.slice(1).filter((p) => total.impressions >= 10 && p.impressions >= total.impressions * 0.25).slice(0, 4).map((p) => p.page),
      avant: avant ? additionner(avant.filter((l) => correspond(mot, l.requete))) : null,
    };
  });
}

// ───────────────────────── Pages et constats ─────────────────────────

const SchemaPageSuivie = z.object({
  adresse: z.string(),
  importante: z.boolean(),
  /** Code de réponse ; 0 : la page n'a pas répondu. */
  statut: z.number(),
  /** Adresse d'arrivée quand la page renvoie ailleurs. */
  renvoi: z.string().nullable(),
  titre: z.string(),
  description: z.string(),
  h1: z.array(z.string()),
  mots: z.number(),
  noindex: z.boolean(),
  canonique: z.string().nullable(),
  imagesSansTexte: z.number(),
  /** Nombre de pages lues qui font un lien vers elle dans leur contenu. */
  liensRecus: z.number(),
  type: z.enum(["pages", "posts", "product"]).nullable(),
  /** Numéro du contenu dans WordPress. */
  id: z.number().nullable(),
  clics: z.number().nullable(),
  impressions: z.number().nullable(),
  position: z.number().nullable(),
});
export type PageSuivie = z.infer<typeof SchemaPageSuivie>;

// ───────────────────────── Recherches à capter ─────────────────────────

const SchemaOpportunite = z.object({ recherche: z.string(), impressions: z.number(), clics: z.number(), position: z.number().nullable(), page: z.string().nullable() });
export type Opportunite = z.infer<typeof SchemaOpportunite>;

/**
 * Les vraies recherches où Google montre déjà le site et qu'aucun mot-clé visé
 * ne couvre : de quoi trouver une intention à capter. Le nom du client n'en est
 * pas une.
 */
export function recherchesACapter(lignes: readonly LigneRecherche[], vises: readonly string[], marque: string): Opportunite[] {
  const nom = racines(marque).filter((m) => m.length > 2 && !["sarl", "gmbh"].includes(m));
  const colle = nom.join("");
  const groupes = new Map<string, { recherche: string; lignes: LigneRecherche[] }>();
  for (const l of lignes) {
    const mots = racines(l.requete);
    if (mots.length === 0 || vises.some((v) => correspond(v, l.requete))) continue;
    if (nom.length && (nom.every((m) => mots.includes(m)) || mots.join("").includes(colle))) continue;
    const cle = [...mots].sort().join(" ");
    const g = groupes.get(cle) ?? { recherche: l.requete, lignes: [] };
    g.lignes.push(l);
    groupes.set(cle, g);
  }
  return [...groupes.values()]
    .map((g) => ({ recherche: g.recherche, ...additionner(g.lignes), page: [...g.lignes].sort((a, b) => b.impressions - a.impressions)[0]?.page ?? null }))
    .filter((o) => o.impressions >= 5)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 40);
}

const SchemaConstat = z.object({ gravite: z.enum(["important", "utile"]), texte: z.string(), pages: z.array(z.string()) });
export type Constat = z.infer<typeof SchemaConstat>;

/** Pages où rien ne se change : panier, paiement, compte, textes légaux. */
export function pageProtegee(adresse: string): boolean {
  let chemin = "";
  try {
    chemin = new URL(adresse).pathname.toLowerCase();
  } catch {
    return true;
  }
  return /(^|\/)(cart|checkout|my-account|panier|paiement|commande|mon-compte|wp-[a-z]+|mentions-legales|impressum|datenschutz)(\/|\.|$)|(privacy|confidentialite|conditions-generales|cgv|cgu|terms)/.test(chemin);
}

export function constater(pages: readonly PageSuivie[], mots: readonly MotSuivi[]): Constat[] {
  const constats: Constat[] = [];
  const dire = (gravite: Constat["gravite"], texte: string, concernees: readonly PageSuivie[]) => {
    if (concernees.length) constats.push({ gravite, texte, pages: concernees.map((p) => p.adresse).slice(0, 20) });
  };
  const lisibles = pages.filter((p) => p.statut === 200 && !p.renvoi && !pageProtegee(p.adresse));
  const visibles = lisibles.filter((p) => !p.noindex);
  const importantes = visibles.filter((p) => p.importante);

  dire("important", "Page importante qui ne s'ouvre pas", pages.filter((p) => p.importante && p.statut !== 200));
  dire("important", "Page importante cachée à Google (noindex)", lisibles.filter((p) => p.importante && p.noindex));
  dire("utile", "Page importante qui renvoie vers une autre adresse", pages.filter((p) => p.importante && p.renvoi));
  dire("important", "Google est renvoyé vers une autre page (adresse canonique)", visibles.filter((p) => p.canonique && memeAdresse(p.canonique) !== memeAdresse(p.adresse)));

  const doublons = (champ: "titre" | "description", libelle: string) => {
    const groupes = new Map<string, PageSuivie[]>();
    for (const p of visibles) if (p[champ]) groupes.set(p[champ], [...(groupes.get(p[champ]) ?? []), p]);
    for (const [valeur, g] of groupes) if (g.length > 1) dire("important", `${libelle} identique sur ${g.length} pages : « ${valeur.slice(0, 90)} »`, g);
  };
  dire("important", "Titre Google absent", visibles.filter((p) => !p.titre));
  doublons("titre", "Titre Google");
  dire("utile", `Titre Google trop long (plus de ${TITRE_MAX} caractères, coupé dans les résultats)`, visibles.filter((p) => p.titre.length > TITRE_MAX));
  dire("important", "Description Google absente, ou simple copie du titre", visibles.filter((p) => !p.description || p.description === p.titre));
  doublons("description", "Description Google");
  dire("utile", `Description Google trop courte (moins de ${DESCRIPTION_MIN} caractères)`, visibles.filter((p) => p.description && p.description !== p.titre && p.description.length < DESCRIPTION_MIN));
  dire("utile", "Aucun grand titre (H1) sur la page", visibles.filter((p) => p.h1.length === 0));
  dire("utile", "Plusieurs grands titres (H1) sur la page", visibles.filter((p) => p.h1.length > 1));
  dire("utile", "Page importante avec très peu de texte (moins de 150 mots)", importantes.filter((p) => p.mots < 150));
  dire("important", "Page importante sans aucun lien depuis le texte des autres pages", importantes.filter((p) => p.liensRecus === 0));

  for (const m of mots) {
    const page = m.page ? pages.filter((p) => memeAdresse(p.adresse) === memeAdresse(m.page!)) : [];
    const adresses = m.page ? [m.page] : [];
    if (m.position === null) {
      const existe = visibles.some((p) => correspond(m.mot, `${p.titre} ${p.h1.join(" ")}`));
      constats.push({ gravite: "important", texte: `« ${m.mot} » : le site ne sort pas encore dans Google${existe ? "" : ", et aucune page n'a ces mots dans son titre"}`, pages: [] });
    } else if (m.position > 3 && m.position <= 30 && m.impressions >= 10) {
      constats.push({ gravite: "important", texte: `« ${m.mot} » : position ${m.position}, ${m.impressions} apparitions, ${m.clics} clic${m.clics > 1 ? "s" : ""} : à portée de la première page`, pages: adresses });
    }
    if (page[0] && !correspond(m.mot, page[0].titre)) constats.push({ gravite: "utile", texte: `« ${m.mot} » : ces mots ne sont pas dans le titre Google de la page que Google montre`, pages: adresses });
    if (m.autresPages.length) constats.push({ gravite: "utile", texte: `« ${m.mot} » : plusieurs pages se font concurrence`, pages: [...adresses, ...m.autresPages] });
  }
  return constats.sort((a, b) => (a.gravite === b.gravite ? 0 : a.gravite === "important" ? -1 : 1)).slice(0, 80);
}

// ───────────────────────── Améliorations ─────────────────────────

const sansPiege = (t: string) => !/[<>]/.test(t);
const phrase = (min: number, max: number, quoi: string) =>
  z
    .string()
    .transform(serrer)
    .pipe(
      z
        .string()
        .min(min, `${quoi} : ${min} caractères au moins.`)
        .max(max, `${quoi} : ${max} caractères au plus.`)
        .refine(sansPiege, `${quoi} : du texte simple, sans code.`),
    );
const ecrit = (min: number, max: number, quoi: string) => phrase(min, max, quoi).refine((t) => !/[—–]/.test(t), `${quoi} : pas de grand tiret, seulement « - ».`);
const adresse = z.string().trim().url("L'adresse de la page n'est pas lisible.").max(500);

export const SchemaAmelioration = z.discriminatedUnion("type", [
  z.object({ type: z.literal("titre_google"), adresse, texte: ecrit(TITRE_MIN, TITRE_MAX, "Titre Google") }),
  z.object({ type: z.literal("description_google"), adresse, texte: ecrit(DESCRIPTION_MIN, DESCRIPTION_MAX, "Description Google") }),
  z.object({ type: z.literal("texte"), adresse, avant: phrase(15, 1200, "Texte actuel"), apres: ecrit(15, 1600, "Nouveau texte") }),
  z.object({ type: z.literal("lien_interne"), adresse, phrase: phrase(3, 120, "Mots à relier"), vers: adresse }),
  z.object({
    type: z.literal("nouvelle_page"),
    adresse,
    /** Page du site dont la mise en page est reprise. */
    modele: adresse,
    titre: ecrit(TITRE_MIN, TITRE_MAX, "Titre Google"),
    description: ecrit(DESCRIPTION_MIN, DESCRIPTION_MAX, "Description Google"),
    nom: ecrit(3, 80, "Nom de la page"),
    lienPied: ecrit(3, 45, "Lien du pied de page"),
    recherche: phrase(3, 120, "Recherche visée"),
    /** Pages du site d'où viennent les faits et les chiffres. */
    sources: z.array(adresse).max(5).default([]),
    /** Vidés une fois la page en ligne : le site les garde. */
    textes: z.array(z.object({ n: z.number().int().min(0), texte: ecrit(1, 1500, "Texte de la page") })).max(300),
  }),
  z.object({ type: z.literal("a_la_main"), adresse: adresse.nullable(), texte: phrase(10, 800, "Ce qu'il faut faire") }),
]);
export type Amelioration = z.infer<typeof SchemaAmelioration>;

export const STATUTS = ["a_valider", "validee", "appliquee", "a_verifier", "faite_main", "refusee", "echec", "annulee"] as const;
export type StatutAmelioration = (typeof STATUTS)[number];
export const LIBELLE_STATUT: Record<StatutAmelioration, string> = {
  a_valider: "À valider",
  validee: "Validée, à appliquer",
  appliquee: "En ligne",
  a_verifier: "Enregistrée, à vérifier",
  faite_main: "Faite à la main",
  refusee: "Refusée",
  echec: "Pas appliquée",
  annulee: "Annulée, ancien texte remis",
};

/** De quoi remettre l'ancien contenu : la valeur remplacée, à l'endroit exact. */
export const SchemaRetour = z.object({
  ou: z.enum(["titre", "description", "contenu", "elementor", "page"]),
  de: z.string(),
  a: z.string(),
  /** La même phrase dans les données écrites pour Google, changée en même temps (section 83). */
  jumeau: z.object({ de: z.string(), a: z.string() }).optional(),
});
export type Retour = z.infer<typeof SchemaRetour>;

const date = z.string().nullable();
const SchemaModifSite = z.object({
  id: z.string(),
  changement: SchemaAmelioration,
  /** Ce que la page montrait au moment de la proposition. */
  actuel: z.string().nullable(),
  motCle: z.string().nullable(),
  /** Chiffres du mot-clé au moment de la proposition, pour mesurer l'effet ensuite. */
  mesure: z.object({ position: z.number().nullable(), impressions: z.number(), clics: z.number() }).nullable(),
  pourquoi: z.string().nullable(),
  auteur: z.string(),
  statut: z.enum(STATUTS),
  creeLe: z.string(),
  decideLe: date,
  decidePar: z.string().nullable(),
  prisLe: date,
  appliqueLe: date,
  message: z.string().nullable(),
  retour: SchemaRetour.nullable(),
});
export type ModifSite = z.infer<typeof SchemaModifSite>;

const SchemaTotaux = z.object({ clics: z.number(), impressions: z.number(), position: z.number().nullable() });
const SchemaLigneVisites = z.object({ nom: z.string(), visites: z.number(), engagees: z.number(), gestes: z.number() });
const SchemaAnalyse = z.object({
  le: z.string(),
  pages: z.array(SchemaPageSuivie),
  mots: z.array(SchemaMot),
  totaux: SchemaTotaux.nullable(),
  avant: SchemaTotaux.nullable(),
  /** Pourquoi les chiffres Google manquent, en clair. */
  erreurRecherche: z.string().nullable(),
  constats: z.array(SchemaConstat),
  /** Vraies recherches que les mots-clés visés ne couvrent pas. */
  opportunites: z.array(SchemaOpportunite).default([]),
  /** Google Analytics : ce que font les visiteurs. `erreur` dit pourquoi il manque ; null : pas encore relié. */
  visites: z.object({ jours: z.number(), sources: z.array(SchemaLigneVisites), arrivees: z.array(SchemaLigneVisites), erreur: z.string().nullable() }).nullable().default(null),
  /** Titres et descriptions Google ouverts à la clé, par sorte de contenu ; null : pas un WordPress avec Yoast. */
  champs: z.object({ pages: z.boolean(), posts: z.boolean(), product: z.boolean().nullable() }).nullable(),
});
export type Analyse = z.infer<typeof SchemaAnalyse>;

const SchemaMois = z.object({ mois: z.string(), totaux: SchemaTotaux.nullable(), mots: z.array(z.object({ mot: z.string(), position: z.number().nullable(), impressions: z.number(), clics: z.number() })) });

// ───────────────────────── Indexation et vitesse ─────────────────────────

export const ETATS_INDEXATION = ["indexee", "cachee", "bloquee", "introuvable", "doublon", "non_indexee", "inconnue"] as const;
export type EtatIndexation = (typeof ETATS_INDEXATION)[number];
export const LIBELLE_INDEXATION: Record<EtatIndexation, string> = {
  indexee: "Dans Google",
  cachee: "Cachée à Google par le site (noindex)",
  bloquee: "Lecture interdite à Google (robots.txt ou accès)",
  introuvable: "Google n'a pas pu ouvrir la page",
  doublon: "Google préfère une autre adresse",
  non_indexee: "Lue par Google, pas gardée",
  inconnue: "Pas encore lue par Google",
};
const SchemaPageIndexee = z.object({
  adresse: z.string(),
  etat: z.enum(ETATS_INDEXATION),
  /** La raison donnée par Google, dans ses mots. */
  raison: z.string().nullable(),
  exploreLe: date,
  canonique: z.string().nullable(),
  /** Google connaît la page par le plan du site. */
  dansPlan: z.boolean(),
});
export type PageIndexee = z.infer<typeof SchemaPageIndexee>;
const SchemaIndexation = z.object({ le: z.string(), pages: z.array(SchemaPageIndexee) });
export type Indexation = z.infer<typeof SchemaIndexation>;

const note = z.number().nullable();
const SchemaMesureVitesse = z.object({
  adresse: z.string(),
  appareil: z.enum(["mobile", "ordinateur"]),
  performance: note,
  accessibilite: note,
  pratiques: note,
  seo: note,
  /** Ce que Google indique de corriger. */
  aCorriger: z.array(z.object({ code: z.string(), titre: z.string(), gain: z.string().nullable(), elements: z.array(z.string()) })),
  erreur: z.string().nullable(),
});
export type MesureVitesse = z.infer<typeof SchemaMesureVitesse>;
const SchemaVitesse = z.object({ le: z.string(), mesures: z.array(SchemaMesureVitesse) });
export type Vitesse = z.infer<typeof SchemaVitesse>;

export const SchemaEtatReferencement = z.object({
  /** Travail régulier allumé par une personne. */
  actif: z.boolean(),
  /** « validation » : une personne valide tout ; « auto » : titres, textes et liens partent seuls. */
  mode: z.enum(["validation", "auto"]),
  analyse: SchemaAnalyse.nullable(),
  /** Dernier passage complet de l'agent (améliorations proposées, ou rien à faire). */
  revueLe: date,
  historique: z.array(SchemaMois).max(36),
  modifs: z.array(SchemaModifSite),
  /** Dernier signe de l'agent propre à ce client. */
  agentLe: date.default(null),
  /** Carnet de l'agent : son objectif, ce qu'il a appris, la suite. D'un passage à l'autre, il repart de là. */
  carnet: z.object({ texte: z.string().max(CARNET_MAX), le: z.string() }).nullable().default(null),
  indexation: SchemaIndexation.nullable().default(null),
  vitesse: SchemaVitesse.nullable().default(null),
  /** Notes de l'accueil, mois après mois. */
  vitesses: z.array(z.object({ mois: z.string(), mobile: note, ordinateur: note })).max(36).default([]),
});
export type EtatReferencement = z.infer<typeof SchemaEtatReferencement>;
export const REFERENCEMENT_ETEINT: EtatReferencement = { actif: false, mode: "validation", analyse: null, revueLe: null, historique: [], modifs: [], agentLe: null, carnet: null, indexation: null, vitesse: null, vitesses: [] };

export const enAttente = (m: ModifSite) => ["a_valider", "validee", "a_verifier"].includes(m.statut);

export function memeAmelioration(a: Amelioration, b: Amelioration): boolean {
  if (a.type !== b.type) return false;
  if (a.type === "a_la_main" || b.type === "a_la_main") return a.type === "a_la_main" && b.type === "a_la_main" && a.texte === b.texte;
  if (memeAdresse(a.adresse) !== memeAdresse(b.adresse)) return false;
  if (a.type === "texte" && b.type === "texte") return a.avant === b.avant;
  if (a.type === "lien_interne" && b.type === "lien_interne") return memeAdresse(a.vers) === memeAdresse(b.vers);
  return true;
}

/**
 * Deux changements au même endroit de la page. Une phrase déjà changée se
 * reconnaît à ce qu'elle est devenue.
 */
export function memeEndroit(nouvelle: Amelioration, faite: Amelioration): boolean {
  if (memeAmelioration(nouvelle, faite)) return true;
  if (nouvelle.type !== "texte" || faite.type !== "texte" || memeAdresse(nouvelle.adresse) !== memeAdresse(faite.adresse)) return false;
  const [a, b] = [serrer(nouvelle.avant).toLowerCase(), serrer(faite.apres).toLowerCase()];
  return a.includes(b) || b.includes(a);
}

const chiffresDe = (t: string) => (t.match(/\d+(?:[.,]\d+)*/g) ?? []).sort().join(" ");
/** Prix, dimensions, quantités, téléphones : un texte corrigé garde exactement les mêmes nombres. */
export const memesChiffres = (avant: string, apres: string) => chiffresDe(avant) === chiffresDe(apres);

export function nomDeLaPage(adressePage: string | null, pages: readonly Pick<PageSuivie, "adresse" | "h1">[] = []): string {
  if (!adressePage) return "le site";
  const connue = pages.find((p) => memeAdresse(p.adresse) === memeAdresse(adressePage));
  if (connue?.h1[0]) return connue.h1[0].slice(0, 80);
  try {
    const bout = decodeURI(new URL(adressePage).pathname).split("/").filter(Boolean).at(-1);
    return bout ? bout.replace(/-/g, " ") : "Accueil";
  } catch {
    return "le site";
  }
}

export const LIBELLE_AMELIORATION: Record<Amelioration["type"], string> = {
  titre_google: "Titre Google",
  description_google: "Description Google",
  texte: "Texte de la page",
  lien_interne: "Lien vers une autre page",
  nouvelle_page: "Nouvelle page",
  a_la_main: "À faire par une personne",
};

/** La phrase de « Ce qui a été fait », lue par le client. */
export function phraseFaite(c: Amelioration, page: string): string {
  const texte = {
    titre_google: `Titre dans Google amélioré : ${page}`,
    description_google: `Présentation dans Google améliorée : ${page}`,
    texte: `Texte amélioré pour la recherche : ${page}`,
    lien_interne: `Lien ajouté entre deux pages du site : ${page}`,
    nouvelle_page: `Nouvelle page créée pour la recherche « ${c.type === "nouvelle_page" ? c.recherche : ""} » : ${page}`,
    a_la_main: `Référencement amélioré : ${page}`,
  }[c.type];
  return texte.slice(0, 290);
}

/** Le petit réglage qui ouvre à la clé les titres Google des pages et des produits (Yoast). Rien d'autre. */
export const REGLAGE_YOAST = `// Make Your Com : titres et descriptions Google (Yoast) des pages et des produits.
add_action( 'init', function () {
	foreach ( array( 'page', 'product' ) as $type ) {
		foreach ( array( '_yoast_wpseo_title', '_yoast_wpseo_metadesc' ) as $champ ) {
			register_post_meta( $type, $champ, array(
				'type'          => 'string',
				'single'        => true,
				'show_in_rest'  => true,
				'auth_callback' => function ( $permis, $cle, $id ) {
					return current_user_can( 'edit_post', $id );
				},
			) );
		}
	}
}, 20 );`;
