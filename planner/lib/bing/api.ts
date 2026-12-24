/**
 * Appels au service officiel de Bing Webmaster Tools (contrat, section 28).
 *
 * Lecture, et envoi des adresses changées (section 88), par une clé API (générée dans Bing Webmaster Tools → Réglages →
 * Accès API). Une seule clé donne accès à tous les sites vérifiés du compte Bing.
 * Fichier sans accès à la base.
 *
 * Ce que ces chiffres sont : les passages du site dans la recherche Bing (qui
 * alimente aussi Copilot et une partie de ChatGPT). Un clic est un clic sur un
 * résultat de Bing ; ce ne sont pas toutes les visites du site.
 *
 * D'après la documentation de Microsoft relue le 15 décembre 2026 :
 *   - clé passée dans l'URL avec `apikey=…` ;
 *   - GetUserSites : les sites vérifiés du compte ;
 *   - GetRankAndTrafficStats : clics et impressions, jour par jour, sur ~6 mois,
 *     sans paramètre de dates (Bing rend ce qu'il garde) ;
 *   - GetQueryStats : les requêtes (mots-clés), par jour, avec clics, impressions
 *     et position moyenne (× 10 dans la réponse) ;
 *   - les dates sont au format `/Date(ms-0700)/` : l'instant est à minuit à
 *     l'heure du Pacifique, comme Search Console.
 *
 * Tous les appels passent par un `requeteur` remplaçable : les tests n'appellent
 * jamais Bing.
 */
export type Requeteur = typeof fetch;

const BASE = "https://ssl.bing.com/webmaster/api.svc/json";
const DELAI_MS = 20_000;

export type CodeErreurBing =
  /** Panne passagère : réessayer plus tard. */
  | "PASSAGER"
  /** La clé API n'est pas acceptée : la vérifier dans Bing Webmaster Tools. */
  | "CLE_REFUSEE"
  /** Trop d'appels : attendre. */
  | "QUOTA"
  /** Bing refuse cette demande telle quelle (demande mal formée, site inconnu). */
  | "REFUS";

export class ErreurBing extends Error {
  readonly code: CodeErreurBing;
  /** Motif donné par Bing, jamais la clé. */
  readonly motif: string | null;

  constructor(code: CodeErreurBing, message: string, motif?: string | null) {
    super(message);
    this.name = "ErreurBing";
    this.code = code;
    this.motif = motif ?? null;
  }
}

function messageDe(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const m = (json as { Message?: unknown }).Message;
  return typeof m === "string" && m ? m : null;
}

/**
 * Appelle une méthode du service et rend le contenu du nœud `d`. La clé n'est
 * jamais mise dans le message d'une erreur.
 */
async function appeler(cle: string, methode: string, params: Record<string, string>, requeteur: Requeteur, corps?: unknown): Promise<unknown> {
  const query = new URLSearchParams({ apikey: cle, ...params });
  const adresse = `${BASE}/${methode}?${query.toString()}`;
  let reponse: Response;
  try {
    reponse = await requeteur(adresse, {
      ...(corps === undefined ? { method: "GET" } : { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(corps) }),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new ErreurBing("PASSAGER", "Bing ne répond pas pour l'instant.");
  }
  const json: unknown = await reponse.json().catch(() => null);

  if (!reponse.ok) {
    const motif = messageDe(json);
    if (reponse.status === 401 || reponse.status === 403) {
      throw new ErreurBing("CLE_REFUSEE", "Bing n'accepte pas la clé API du Planner.", motif);
    }
    if (reponse.status === 429) throw new ErreurBing("QUOTA", "Bing a reçu trop de demandes : il faut attendre.", motif);
    if (reponse.status >= 500) throw new ErreurBing("PASSAGER", "Bing ne répond pas pour l'instant.", `HTTP ${reponse.status}`);
    throw new ErreurBing("REFUS", "Bing a refusé la demande.", motif ?? `HTTP ${reponse.status}`);
  }
  // Le service rend `{ "d": … }` quand tout va bien, sinon une enveloppe d'erreur.
  if (json && typeof json === "object" && "d" in json) return (json as { d: unknown }).d;
  const motif = messageDe(json);
  if (motif && /api\s*key|clé|unauthorized|not authorized/i.test(motif)) {
    throw new ErreurBing("CLE_REFUSEE", "Bing n'accepte pas la clé API du Planner.", motif);
  }
  throw new ErreurBing("REFUS", "Bing a refusé la demande.", motif);
}

/** Le jour (2026-12-07) d'une date Bing `/Date(ms-0700)/` : minuit à l'heure donnée. */
export function jourDeDateBing(valeur: unknown): string | null {
  if (typeof valeur !== "string") return null;
  const trouve = /\/Date\((-?\d+)(?:([+-])(\d{2})(\d{2}))?\)\//.exec(valeur);
  if (!trouve) return null;
  const ms = Number(trouve[1]);
  if (!Number.isFinite(ms)) return null;
  const signe = trouve[2] === "-" ? -1 : 1;
  const decalageMin = trouve[3] ? signe * (Number(trouve[3]) * 60 + Number(trouve[4])) : 0;
  const local = new Date(ms + decalageMin * 60_000);
  const jour = local.toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(jour) ? jour : null;
}

function entier(valeur: unknown): number {
  return typeof valeur === "number" && Number.isFinite(valeur) && valeur > 0 ? Math.round(valeur) : 0;
}

// ───────────────────────── Sites vérifiés du compte ─────────────────────────

export interface SiteBing {
  /** Adresse exacte vérifiée dans Bing, telle qu'il la rend : « http://www.exemple.ch/ ». */
  url: string;
  verifie: boolean;
}

/** Les sites vérifiés dans le compte Bing Webmaster de la clé. */
export async function sitesVerifies(cle: string, requeteur: Requeteur = fetch): Promise<SiteBing[]> {
  const d = await appeler(cle, "GetUserSites", {}, requeteur);
  const liste = Array.isArray(d) ? d : [];
  const sites: SiteBing[] = [];
  for (const entree of liste) {
    if (!entree || typeof entree !== "object") continue;
    const { Url, IsVerified } = entree as { Url?: unknown; IsVerified?: unknown };
    if (typeof Url !== "string" || !Url) continue;
    sites.push({ url: Url, verifie: IsVerified !== false });
  }
  return sites;
}

/** Prévient Bing que des pages ont changé. `siteUrl` : l'adresse exacte vérifiée chez Bing. */
export async function envoyerAdresses(cle: string, siteUrl: string, adresses: readonly string[], requeteur: Requeteur = fetch): Promise<void> {
  if (adresses.length) await appeler(cle, "SubmitUrlbatch", {}, requeteur, { siteUrl, urlList: adresses.slice(0, 50) });
}

// ───────────────────────── Chiffres par jour ─────────────────────────

export interface JourBing {
  /** Jour 2026-12-07, tel que Bing le compte (heure du Pacifique). */
  jour: string;
  clics: number;
  impressions: number;
}

/** Les clics et impressions du site jour par jour (Bing en garde environ six mois). */
export async function chiffresParJourBing(cle: string, siteUrl: string, requeteur: Requeteur = fetch): Promise<JourBing[]> {
  const d = await appeler(cle, "GetRankAndTrafficStats", { siteUrl }, requeteur);
  const liste = Array.isArray(d) ? d : [];
  const parJour = new Map<string, JourBing>();
  for (const entree of liste) {
    if (!entree || typeof entree !== "object") continue;
    const e = entree as { Date?: unknown; Clicks?: unknown; Impressions?: unknown };
    const jour = jourDeDateBing(e.Date);
    if (!jour) continue;
    const deja = parJour.get(jour);
    const clics = entier(e.Clicks) + (deja?.clics ?? 0);
    const impressions = entier(e.Impressions) + (deja?.impressions ?? 0);
    parJour.set(jour, { jour, clics, impressions });
  }
  return [...parJour.values()].sort((a, b) => a.jour.localeCompare(b.jour));
}

// ───────────────────────── Mots-clés ─────────────────────────

export interface MotCleBing {
  /** La requête tapée dans Bing. */
  mot: string;
  clics: number;
  impressions: number;
  /** Position moyenne dans les résultats (1 = tout en haut) ; null sans impression. */
  position: number | null;
}

/**
 * Les requêtes qui ressortent le plus, triées par clics puis impressions. Bing
 * rend des lignes par requête et par jour : on les additionne par requête, et la
 * position moyenne est pondérée par les impressions.
 */
export async function motsClesBing(cle: string, siteUrl: string, limite: number, requeteur: Requeteur = fetch): Promise<MotCleBing[]> {
  const d = await appeler(cle, "GetQueryStats", { siteUrl }, requeteur);
  const liste = Array.isArray(d) ? d : [];
  const cumul = new Map<string, { clics: number; impressions: number; sommePos: number }>();
  for (const entree of liste) {
    if (!entree || typeof entree !== "object") continue;
    const e = entree as { Query?: unknown; Clicks?: unknown; Impressions?: unknown; AvgImpressionPosition?: unknown };
    const mot = typeof e.Query === "string" ? e.Query.trim() : "";
    if (!mot) continue;
    const impressions = entier(e.Impressions);
    // La position arrive multipliée par dix dans la réponse de Bing.
    const position = typeof e.AvgImpressionPosition === "number" ? e.AvgImpressionPosition / 10 : 0;
    const acc = cumul.get(mot) ?? { clics: 0, impressions: 0, sommePos: 0 };
    acc.clics += entier(e.Clicks);
    acc.impressions += impressions;
    acc.sommePos += position > 0 ? position * impressions : 0;
    cumul.set(mot, acc);
  }
  const mots: MotCleBing[] = [...cumul.entries()].map(([mot, a]) => ({
    mot,
    clics: a.clics,
    impressions: a.impressions,
    position: a.impressions > 0 && a.sommePos > 0 ? Math.round((a.sommePos / a.impressions) * 10) / 10 : null,
  }));
  mots.sort((a, b) => b.clics - a.clics || b.impressions - a.impressions || a.mot.localeCompare(b.mot));
  return mots.slice(0, Math.max(1, Math.round(limite)));
}
