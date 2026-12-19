/**
 * Appels au service officiel de Google Ads (contrat, section 32).
 *
 * Lecture seule : la liste des comptes publicitaires, et leurs chiffres (clics,
 * impressions, conversions par jour, annonce la plus cliquée, recherches tapées).
 * Aucune campagne, aucun budget n'est jamais touché : seules des demandes
 * `search` partent d'ici. Fichier sans accès à la base.
 *
 * D'après la documentation de Google relue le 16 décembre 2026 (version v26) :
 *   - portée `adwords` ; plus de « developer token » depuis le 9 septembre 2026,
 *     le droit d'accès est celui du projet Google Cloud ;
 *   - le niveau « Test » ne lit que des comptes d'essai ; « Explorer » lit les
 *     vrais comptes, 2 880 opérations par 24 heures ;
 *   - `login-customer-id` : le compte administrateur par lequel on passe ;
 *   - `campaign_search_term_view` couvre aussi Performance Max.
 *
 * Tous les appels passent par un `requeteur` remplaçable : les tests
 * n'appellent jamais Google.
 */
import type { Requeteur } from "@planner/lib/google/oauth";
import type { Periode } from "@planner/lib/statistiques/criteres";

const API = "https://googleads.googleapis.com/v26";
const DELAI_MS = 20_000;

export type CodeErreurAds =
  /** Panne passagère : réessayer plus tard. */
  | "PASSAGER"
  /** Le jeton d'accès n'est plus accepté : en redemander un. */
  | "ACCES_REFUSE"
  /** Le compte Google relié ne voit pas (ou plus) ce compte publicitaire, ou il est fermé. */
  | "SANS_DROIT"
  /** « Google Ads API » n'est pas activée dans le projet Google. */
  | "NON_ACTIVEE"
  /** Le projet est au niveau « Test » : il ne lit pas les vrais comptes. */
  | "NIVEAU_TEST"
  | "QUOTA"
  | "REFUS";

export class ErreurAds extends Error {
  readonly code: CodeErreurAds;
  /** Motif donné par Google. Jamais de jeton. */
  readonly motif: string | null;

  constructor(code: CodeErreurAds, message: string, motif?: string | null) {
    super(message);
    this.name = "ErreurAds";
    this.code = code;
    this.motif = motif ?? null;
  }
}

type Objet = Record<string, unknown>;

function objet(valeur: unknown): Objet {
  return valeur !== null && typeof valeur === "object" && !Array.isArray(valeur) ? (valeur as Objet) : {};
}

function liste(valeur: unknown): unknown[] {
  return Array.isArray(valeur) ? valeur : [];
}

function texte(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() ? valeur.trim() : null;
}

/** Google rend ses grands entiers en texte (« "240" ») et ses conversions en nombre à virgule. */
function nombre(valeur: unknown): number {
  const n = typeof valeur === "string" ? Number(valeur) : valeur;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
}

/** Les motifs d'un refus : codes propres à Google Ads, raisons, puis statut général. */
function motifsDe(json: unknown): string[] {
  const erreur = objet(objet(json).error);
  const motifs: string[] = [];
  for (const detail of liste(erreur.details).map(objet)) {
    for (const une of liste(detail.errors).map(objet)) {
      for (const code of Object.values(objet(une.errorCode))) if (typeof code === "string") motifs.push(code);
    }
    const raison = texte(detail.reason);
    if (raison) motifs.push(raison);
  }
  const statut = texte(erreur.status);
  if (statut) motifs.push(statut);
  return motifs;
}

async function appeler(
  requeteur: Requeteur,
  jeton: string,
  chemin: string,
  options: { administrateurId?: string | null; corps?: unknown } = {},
): Promise<Objet> {
  let reponse: Response;
  try {
    reponse = await requeteur(`${API}/${chemin}`, {
      method: options.corps === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${jeton}`,
        ...(options.administrateurId ? { "login-customer-id": options.administrateurId } : {}),
        ...(options.corps === undefined ? {} : { "content-type": "application/json" }),
      },
      body: options.corps === undefined ? undefined : JSON.stringify(options.corps),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new ErreurAds("PASSAGER", "Google Ads ne répond pas pour l'instant.");
  }
  const json: unknown = await reponse.json().catch(() => null);
  if (reponse.ok) return objet(json);

  const motifs = motifsDe(json);
  const motif = motifs[0] ?? `HTTP ${reponse.status}`;
  const un = (...codes: string[]) => motifs.some((m) => codes.includes(m));
  if (reponse.status === 401) throw new ErreurAds("ACCES_REFUSE", "Google n'accepte plus cet accès.", motif);
  if (reponse.status === 429 || un("RESOURCE_EXHAUSTED", "RESOURCE_TEMPORARILY_EXHAUSTED")) {
    throw new ErreurAds("QUOTA", "Google Ads a reçu trop de demandes.", motif);
  }
  if (un("SERVICE_DISABLED")) throw new ErreurAds("NON_ACTIVEE", "Google Ads API n'est pas activée.", motif);
  if (un("DEVELOPER_TOKEN_NOT_APPROVED")) throw new ErreurAds("NIVEAU_TEST", "Le projet Google n'a que l'accès Test.", motif);
  if (un("USER_PERMISSION_DENIED", "CUSTOMER_NOT_ENABLED", "CUSTOMER_NOT_FOUND") || reponse.status === 404) {
    throw new ErreurAds("SANS_DROIT", "Le compte Google relié ne peut pas lire ce compte Google Ads.", motif);
  }
  if (reponse.status >= 500) throw new ErreurAds("PASSAGER", "Google Ads ne répond pas pour l'instant.", motif);
  throw new ErreurAds("REFUS", "Google Ads a refusé la demande.", motif);
}

/** Par où lire un compte : son numéro, et le compte administrateur par lequel on passe (s'il y en a un). */
export interface AccesCompte {
  compteId: string;
  administrateurId: string | null;
}

async function demander(jeton: string, acces: AccesCompte, requete: string, requeteur: Requeteur): Promise<Objet[]> {
  const json = await appeler(requeteur, jeton, `customers/${acces.compteId}/googleAds:search`, {
    administrateurId: acces.administrateurId,
    corps: { query: requete },
  });
  return liste(json.results).map(objet);
}

// ───────────────────────── Comptes publicitaires ─────────────────────────

export interface CompteAds extends AccesCompte {
  nom: string;
}

/** « 1234567890 » → « 123-456-7890 », comme Google Ads l'écrit. */
export function numeroLisible(compteId: string): string {
  return compteId.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");
}

function numero(valeur: unknown): string | null {
  const brut = typeof valeur === "number" ? String(valeur) : valeur;
  return typeof brut === "string" && /^\d{3,20}$/.test(brut) ? brut : null;
}

/**
 * Tous les comptes publicitaires que le compte Google peut lire : les siens et,
 * pour un compte administrateur, ceux de ses clients. Les comptes administrateurs
 * eux-mêmes (qui n'ont pas de campagne) ne sont pas rendus. Un accès en panne
 * n'empêche pas de lire les autres ; si tous échouent, la première erreur remonte.
 */
export async function comptesAds(jeton: string, requeteur: Requeteur = fetch): Promise<CompteAds[]> {
  const json = await appeler(requeteur, jeton, "customers:listAccessibleCustomers");
  const acces = liste(json.resourceNames).flatMap((nom) => {
    const id = typeof nom === "string" ? numero(nom.replace(/^customers\//, "")) : null;
    return id ? [id] : [];
  });

  const parId = new Map<string, CompteAds>();
  const echecs: unknown[] = [];
  const garder = (compte: CompteAds) => {
    // Le même compte peut être atteint en direct et par l'administrateur : le premier trouvé suffit.
    if (!parId.has(compte.compteId)) parId.set(compte.compteId, compte);
  };
  for (const id of acces) {
    const parLuiMeme = { compteId: id, administrateurId: id };
    try {
      const [ligne] = await demander(
        jeton,
        parLuiMeme,
        "SELECT customer.id, customer.descriptive_name, customer.manager FROM customer LIMIT 1",
        requeteur,
      );
      const client = objet(ligne?.customer);
      if (client.manager !== true) {
        garder({ compteId: id, administrateurId: null, nom: texte(client.descriptiveName) ?? numeroLisible(id) });
        continue;
      }
      const lignes = await demander(
        jeton,
        parLuiMeme,
        "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager FROM customer_client WHERE customer_client.status = 'ENABLED'",
        requeteur,
      );
      for (const brute of lignes) {
        const enfant = objet(brute.customerClient);
        const enfantId = numero(enfant.id);
        if (!enfantId || enfant.manager === true) continue;
        garder({ compteId: enfantId, administrateurId: id, nom: texte(enfant.descriptiveName) ?? numeroLisible(enfantId) });
      }
    } catch (erreur) {
      echecs.push(erreur);
    }
  }
  if (parId.size === 0 && echecs.length > 0) throw echecs[0];
  return [...parId.values()].sort((a, b) => a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }));
}

// ───────────────────────── Chiffres ─────────────────────────

export interface ChiffresAds {
  clics: number;
  impressions: number;
  /** À virgule : Google partage parfois une conversion entre plusieurs annonces. */
  conversions: number;
}

export interface JourAds extends ChiffresAds {
  jour: string;
}

export interface AnnonceAds extends ChiffresAds {
  /** Les titres de l'annonce, ou son nom. */
  titre: string;
  description: string | null;
  campagne: string | null;
}

export interface RechercheAds extends ChiffresAds {
  /** Ce que la personne a tapé dans Google. */
  terme: string;
}

function chiffres(ligne: Objet): ChiffresAds {
  const m = objet(ligne.metrics);
  return {
    clics: Math.round(nombre(m.clicks)),
    impressions: Math.round(nombre(m.impressions)),
    conversions: Math.round(nombre(m.conversions) * 100) / 100,
  };
}

/** Les dates viennent de nos critères, déjà contrôlés ; leur forme est revérifiée avant d'entrer dans la demande. */
function pendant({ debut, fin }: Pick<Periode, "debut" | "fin">): string {
  if (![debut, fin].every((j) => /^\d{4}-\d{2}-\d{2}$/.test(j))) throw new ErreurAds("REFUS", "Période illisible.");
  return `segments.date BETWEEN '${debut}' AND '${fin}'`;
}

const MESURES = "metrics.clicks, metrics.impressions, metrics.conversions";

/** Les chiffres du compte, jour par jour. Un jour sans diffusion n'est pas rendu. */
export async function joursAds(jeton: string, acces: AccesCompte, periode: Periode, requeteur: Requeteur = fetch): Promise<JourAds[]> {
  const lignes = await demander(jeton, acces, `SELECT segments.date, ${MESURES} FROM customer WHERE ${pendant(periode)}`, requeteur);
  return lignes
    .flatMap((ligne) => {
      const jour = texte(objet(ligne.segments).date);
      return jour && /^\d{4}-\d{2}-\d{2}$/.test(jour) ? [{ jour, ...chiffres(ligne) }] : [];
    })
    .sort((a, b) => a.jour.localeCompare(b.jour));
}

/**
 * L'annonce qui a reçu le plus de clics. Null sans annonce cliquée : c'est aussi
 * le cas d'un compte qui n'a que du Performance Max, où Google compose
 * lui-même les annonces.
 */
export async function meilleureAnnonce(
  jeton: string,
  acces: AccesCompte,
  periode: Periode,
  requeteur: Requeteur = fetch,
): Promise<AnnonceAds | null> {
  const [ligne] = await demander(
    jeton,
    acces,
    "SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, " +
      `ad_group_ad.ad.responsive_search_ad.descriptions, campaign.name, ${MESURES} FROM ad_group_ad ` +
      `WHERE ${pendant(periode)} AND metrics.clicks > 0 ORDER BY metrics.clicks DESC LIMIT 1`,
    requeteur,
  );
  if (!ligne) return null;
  const annonce = objet(objet(ligne.adGroupAd).ad);
  const recherche = objet(annonce.responsiveSearchAd);
  const textes = (valeur: unknown, combien: number) =>
    liste(valeur)
      .flatMap((t) => texte(objet(t).text) ?? [])
      .slice(0, combien);
  const titres = textes(recherche.headlines, 3).join(" | ");
  return {
    titre: titres || texte(annonce.name) || texte(liste(annonce.finalUrls)[0]) || "Annonce sans titre",
    description: textes(recherche.descriptions, 1)[0] ?? null,
    campagne: texte(objet(ligne.campaign).name),
    ...chiffres(ligne),
  };
}

/** On en lit assez pour qu'une même recherche, présente dans plusieurs campagnes, soit bien additionnée. */
const RECHERCHES_LUES = 500;

/** Les recherches tapées qui ont amené le plus de clics, toutes campagnes réunies. */
export async function recherchesAds(
  jeton: string,
  acces: AccesCompte,
  periode: Periode,
  limite: number,
  requeteur: Requeteur = fetch,
): Promise<RechercheAds[]> {
  const lignes = await demander(
    jeton,
    acces,
    `SELECT campaign_search_term_view.search_term, ${MESURES} FROM campaign_search_term_view ` +
      `WHERE ${pendant(periode)} ORDER BY metrics.clicks DESC LIMIT ${RECHERCHES_LUES}`,
    requeteur,
  );
  const parTerme = new Map<string, RechercheAds>();
  for (const ligne of lignes) {
    const terme = texte(objet(ligne.campaignSearchTermView).searchTerm);
    if (!terme) continue;
    const lu = chiffres(ligne);
    const deja = parTerme.get(terme);
    if (deja) {
      deja.clics += lu.clics;
      deja.impressions += lu.impressions;
      deja.conversions = Math.round((deja.conversions + lu.conversions) * 100) / 100;
    } else parTerme.set(terme, { terme, ...lu });
  }
  return [...parTerme.values()].sort((a, b) => b.clics - a.clics || b.impressions - a.impressions).slice(0, limite);
}
