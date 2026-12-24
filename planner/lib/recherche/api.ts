/**
 * Appels au service officiel de Google Search Console (contrat, section 23).
 *
 * Lecture seule : la liste des propriétés du compte Google, et les chiffres de
 * recherche d'une propriété (clics, impressions, position moyenne), par jour,
 * par requête ou par page. Fichier sans accès à la base.
 *
 * Ce que ces chiffres sont : les passages du site dans les résultats de la
 * recherche Google. Un clic est un clic sur un résultat de Google ; ce ne sont
 * pas toutes les visites du site (les visites venues d'ailleurs ne sont pas ici).
 *
 * D'après la documentation de Google relue le 10 décembre 2026 :
 *   - portée `webmasters.readonly` ;
 *   - 1 200 appels par minute par site et par personne ;
 *   - les chiffres d'un jour arrivent deux à trois jours plus tard, et les jours
 *     sont ceux de l'heure du Pacifique ;
 *   - sans `dataState`, seuls les chiffres définitifs sont rendus.
 *
 * Tous les appels passent par un `requeteur` remplaçable : les tests
 * n'appellent jamais Google.
 */
import type { Requeteur } from "@planner/lib/google/oauth";
import { avecSecondEssai } from "@planner/lib/google/second-essai";

const API = "https://www.googleapis.com/webmasters/v3";
const DELAI_MS = 20_000;

export type CodeErreurRecherche =
  /** Panne passagère : réessayer plus tard. */
  | "PASSAGER"
  /** Le jeton d'accès n'est plus accepté : en redemander un. */
  | "ACCES_REFUSE"
  /** Le compte Google n'a pas (ou plus) le droit de lire cette propriété. */
  | "SANS_DROIT"
  /** Trop d'appels : attendre un quart d'heure. */
  | "QUOTA"
  /** Google refuse cette demande telle quelle (service non activé, demande mal formée). */
  | "REFUS";

export class ErreurRecherche extends Error {
  readonly code: CodeErreurRecherche;
  /** Motif donné par Google (ex. `accessNotConfigured`). Jamais de jeton. */
  readonly motif: string | null;

  constructor(code: CodeErreurRecherche, message: string, motif?: string | null) {
    super(message);
    this.name = "ErreurRecherche";
    this.code = code;
    this.motif = motif ?? null;
  }
}

function motifDe(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const erreur = (json as { error?: unknown }).error;
  if (!erreur || typeof erreur !== "object") return null;
  const liste = (erreur as { errors?: unknown }).errors;
  if (Array.isArray(liste) && liste[0] && typeof liste[0] === "object") {
    const raison = (liste[0] as { reason?: unknown }).reason;
    if (typeof raison === "string") return raison;
  }
  const statut = (erreur as { status?: unknown }).status;
  return typeof statut === "string" ? statut : null;
}

async function appeler(requeteur: Requeteur, jeton: string, adresse: string, corps?: unknown): Promise<unknown> {
  let reponse: Response;
  try {
    // Que des lectures ici : une demande coincée chez Google peut repartir sans risque.
    reponse = await avecSecondEssai(requeteur)(adresse, {
      method: corps === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${jeton}`,
        ...(corps === undefined ? {} : { "content-type": "application/json" }),
      },
      body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new ErreurRecherche("PASSAGER", "Google ne répond pas pour l'instant.");
  }
  const json: unknown = await reponse.json().catch(() => null);
  if (reponse.ok) {
    // Une réponse coupée en route n'est pas « aucun chiffre ».
    if (json === null) throw new ErreurRecherche("PASSAGER", "Google ne répond pas pour l'instant.");
    return json;
  }

  const motif = motifDe(json);
  if (reponse.status === 401) throw new ErreurRecherche("ACCES_REFUSE", "Google n'accepte plus cet accès.", motif);
  if (reponse.status === 429 || motif === "quotaExceeded" || motif === "rateLimitExceeded" || motif === "dailyLimitExceeded") {
    throw new ErreurRecherche("QUOTA", "Google a reçu trop de demandes : il faut attendre un quart d'heure.", motif);
  }
  if (reponse.status === 403 && (motif === "forbidden" || motif === "insufficientPermissions" || motif === "PERMISSION_DENIED")) {
    throw new ErreurRecherche("SANS_DROIT", "Le compte Google relié n'a pas le droit de lire ce site dans Search Console.", motif);
  }
  if (reponse.status === 404) {
    throw new ErreurRecherche("SANS_DROIT", "Ce site n'existe pas (ou plus) dans le Search Console du compte Google relié.", motif);
  }
  if (reponse.status >= 500) throw new ErreurRecherche("PASSAGER", "Google ne répond pas pour l'instant.", `HTTP ${reponse.status}`);
  throw new ErreurRecherche("REFUS", "Google a refusé la demande.", motif ?? `HTTP ${reponse.status}`);
}

// ───────────────────────── Propriétés du compte ─────────────────────────

export interface Propriete {
  /** Nom de la propriété chez Google : `sc-domain:exemple.ch` ou `https://www.exemple.ch/`. */
  adresse: string;
  /** Vrai si le compte peut lire les chiffres (propriétaire ou utilisateur, vérifié). */
  lisible: boolean;
}

/** Les propriétés Search Console du compte Google qui a donné son accord. */
export async function proprietes(jeton: string, requeteur: Requeteur = fetch): Promise<Propriete[]> {
  const json = (await appeler(requeteur, jeton, `${API}/sites`)) as { siteEntry?: unknown } | null;
  const liste = Array.isArray(json?.siteEntry) ? json.siteEntry : [];
  const lues: Propriete[] = [];
  for (const entree of liste) {
    if (!entree || typeof entree !== "object") continue;
    const { siteUrl, permissionLevel } = entree as { siteUrl?: unknown; permissionLevel?: unknown };
    if (typeof siteUrl !== "string" || !siteUrl) continue;
    lues.push({ adresse: siteUrl, lisible: typeof permissionLevel === "string" && permissionLevel !== "siteUnverifiedUser" });
  }
  return lues;
}

/** Le nom de domaine d'une adresse de site ou d'une propriété, sans « www. » ; null si illisible. */
export function domaineDe(adresse: string | null | undefined): string | null {
  if (!adresse) return null;
  let valeur = adresse.trim().toLowerCase();
  if (!valeur) return null;
  if (valeur.startsWith("sc-domain:")) valeur = valeur.slice("sc-domain:".length);
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(valeur)) valeur = `https://${valeur}`;
  try {
    const hote = new URL(valeur).hostname.replace(/^www\./, "");
    return hote.includes(".") ? hote : null;
  } catch {
    return null;
  }
}

/**
 * La propriété qui correspond à un site, parmi celles du compte : même nom de
 * domaine, lisible. La propriété « domaine » (tout le site, toutes ses adresses)
 * passe avant une propriété « adresse » ; entre deux adresses, la plus courte
 * (la racine). Jamais « la seule proposée » : sans domaine identique, rien.
 */
export function proprieteDuSite(liste: readonly Propriete[], site: string | null | undefined): Propriete | null {
  const domaine = domaineDe(site);
  if (!domaine) return null;
  const candidates = liste.filter((p) => p.lisible && domaineDe(p.adresse) === domaine);
  if (candidates.length === 0) return null;
  const rang = (p: Propriete) => (p.adresse.startsWith("sc-domain:") ? 0 : 1);
  return [...candidates].sort((a, b) => rang(a) - rang(b) || a.adresse.length - b.adresse.length)[0] ?? null;
}

// ───────────────────────── Chiffres ─────────────────────────

export interface ChiffresRecherche {
  clics: number;
  impressions: number;
  /** Position moyenne dans les résultats (1 = tout en haut) ; null sans impression. */
  position: number | null;
}

export interface JourRecherche extends ChiffresRecherche {
  /** Jour au format 2026-12-07, tel que Google le compte (heure du Pacifique). */
  jour: string;
}

export interface LigneClassement extends ChiffresRecherche {
  /** La requête tapée dans Google, ou l'adresse de la page. */
  cle: string;
}

interface LigneBrute {
  keys?: unknown;
  clicks?: unknown;
  impressions?: unknown;
  position?: unknown;
}

function nombre(valeur: unknown): number {
  return typeof valeur === "number" && Number.isFinite(valeur) && valeur > 0 ? valeur : 0;
}

function chiffres(ligne: LigneBrute): ChiffresRecherche {
  const impressions = Math.round(nombre(ligne.impressions));
  const position = nombre(ligne.position);
  return {
    clics: Math.round(nombre(ligne.clicks)),
    impressions,
    position: impressions > 0 && position > 0 ? Math.round(position * 100) / 100 : null,
  };
}

function adresseRequete(propriete: string): string {
  return `${API}/sites/${encodeURIComponent(propriete)}/searchAnalytics/query`;
}

async function lignes(jeton: string, propriete: string, corps: Record<string, unknown>, requeteur: Requeteur): Promise<LigneBrute[]> {
  const json = (await appeler(requeteur, jeton, adresseRequete(propriete), corps)) as { rows?: unknown } | null;
  return Array.isArray(json?.rows) ? (json.rows as LigneBrute[]) : [];
}

function cle(ligne: LigneBrute): string | null {
  const cles = ligne.keys;
  return Array.isArray(cles) && typeof cles[0] === "string" ? cles[0] : null;
}

/** Filtre « cette page exactement » ou « les pages dont l'adresse contient ceci ». */
export interface FiltrePage {
  page: string;
  mode: "egale" | "contient";
}

function filtres(filtre: FiltrePage | undefined): Record<string, unknown> {
  if (!filtre) return {};
  return {
    dimensionFilterGroups: [
      {
        groupType: "and",
        filters: [{ dimension: "page", operator: filtre.mode === "egale" ? "equals" : "contains", expression: filtre.page }],
      },
    ],
  };
}

/**
 * Les chiffres du site jour par jour, du plus ancien au plus récent. Un jour
 * sans aucun passage dans Google n'est pas rendu. Seuls les chiffres définitifs
 * sont demandés : les deux ou trois derniers jours manquent toujours.
 */
export async function chiffresParJour(
  jeton: string,
  propriete: string,
  du: string,
  au: string,
  requeteur: Requeteur = fetch,
  filtre?: FiltrePage,
): Promise<JourRecherche[]> {
  const brutes = await lignes(
    jeton,
    propriete,
    { startDate: du, endDate: au, dimensions: ["date"], type: "web", rowLimit: 1000, ...filtres(filtre) },
    requeteur,
  );
  const jours: JourRecherche[] = [];
  for (const ligne of brutes) {
    const jour = cle(ligne);
    if (!jour || !/^\d{4}-\d{2}-\d{2}$/.test(jour)) continue;
    jours.push({ jour, ...chiffres(ligne) });
  }
  return jours.sort((a, b) => a.jour.localeCompare(b.jour));
}

/**
 * Les requêtes (mots-clés) ou les pages qui ressortent le plus sur une période,
 * triées par clics. Google ne rend pas les requêtes trop rares (il les garde
 * anonymes) : leur somme est donc plus petite que le total du site.
 */
export async function classement(
  jeton: string,
  propriete: string,
  dimension: "query" | "page",
  du: string,
  au: string,
  limite: number,
  requeteur: Requeteur = fetch,
  filtre?: FiltrePage,
): Promise<LigneClassement[]> {
  const brutes = await lignes(
    jeton,
    propriete,
    {
      startDate: du,
      endDate: au,
      dimensions: [dimension],
      type: "web",
      rowLimit: Math.max(1, Math.min(1000, Math.round(limite))),
      ...filtres(filtre),
    },
    requeteur,
  );
  const lues: LigneClassement[] = [];
  for (const ligne of brutes) {
    const valeur = cle(ligne);
    if (!valeur) continue;
    lues.push({ cle: valeur, ...chiffres(ligne) });
  }
  return lues;
}

export interface LigneRequetePage extends ChiffresRecherche {
  requete: string;
  page: string;
}

/** Ce que Google sait d'une page : le même contrôle que « Inspection de l'URL » dans Search Console. Lecture seule. */
export interface InspectionPage {
  verdict: string | null;
  /** La raison, dans les mots de Google. */
  couverture: string | null;
  robots: string | null;
  indexation: string | null;
  recuperation: string | null;
  exploreLe: string | null;
  canoniqueGoogle: string | null;
  plans: number;
}

export async function inspecterPage(jeton: string, propriete: string, adresse: string, requeteur: Requeteur = fetch): Promise<InspectionPage> {
  const json = (await appeler(requeteur, jeton, "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", { inspectionUrl: adresse, siteUrl: propriete, languageCode: "fr" })) as {
    inspectionResult?: { indexStatusResult?: Record<string, unknown> };
  } | null;
  const r = json?.inspectionResult?.indexStatusResult;
  // Une réponse sans résultat n'est pas « page inconnue » : ne rien en conclure.
  if (!r || typeof r !== "object") throw new ErreurRecherche("PASSAGER", "Google n'a pas rendu l'état de cette page.");
  const texte = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    verdict: texte(r.verdict),
    couverture: texte(r.coverageState),
    robots: texte(r.robotsTxtState),
    indexation: texte(r.indexingState),
    recuperation: texte(r.pageFetchState),
    exploreLe: texte(r.lastCrawlTime),
    canoniqueGoogle: texte(r.googleCanonical),
    plans: Array.isArray(r.sitemap) ? r.sitemap.length : 0,
  };
}

/** Les recherches, chacune avec la page du site que Google a montrée (contrat, section 82). */
export async function requetesParPage(jeton: string, propriete: string, du: string, au: string, requeteur: Requeteur = fetch): Promise<LigneRequetePage[]> {
  const brutes = await lignes(jeton, propriete, { startDate: du, endDate: au, dimensions: ["query", "page"], type: "web", rowLimit: 5000 }, requeteur);
  return brutes.flatMap((ligne) => {
    const [requete, page] = Array.isArray(ligne.keys) ? ligne.keys : [];
    return typeof requete === "string" && typeof page === "string" ? [{ requete, page, ...chiffres(ligne) }] : [];
  });
}
