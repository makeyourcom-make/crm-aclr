/**
 * Autorisation Google (OAuth 2, application web) — contrat, section 15.
 *
 * Google refuse la connexion dans une fenêtre pilotée : YouTube passe donc par
 * la connexion officielle. La personne donne elle-même son accord sur l'écran
 * de Google ; le Planner ne voit jamais son mot de passe et ne garde qu'un
 * jeton de renouvellement, chiffré (lib/chiffrement.ts).
 *
 * Variables : GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET, saisies par le
 * propriétaire dans `.env.local`. Aucune valeur secrète n'apparaît dans un
 * message d'erreur ni dans le journal.
 *
 * Tous les appels passent par un `requeteur` remplaçable : les tests
 * n'appellent jamais Google.
 */
import { urlApplication } from "@planner/lib/config";

const AUTORISATION = "https://accounts.google.com/o/oauth2/v2/auth";
const JETONS = "https://oauth2.googleapis.com/token";
const REVOCATION = "https://oauth2.googleapis.com/revoke";
const DELAI_MS = 15_000;

/** Sans elles, rien ne peut être publié : envoyer des vidéos, lire la chaîne et l'état de ses vidéos. */
export const PORTEES_YOUTUBE_OBLIGATOIRES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
] as const;

/** Répondre aux commentaires de la chaîne (contrat, section 52). Un confort : sans elle, la chaîne publie. */
export const PORTEE_YOUTUBE_COMMENTAIRES = "https://www.googleapis.com/auth/youtube.force-ssl";

/** Ce que l'écran d'accord demande pour une chaîne YouTube. */
export const PORTEES_YOUTUBE = [...PORTEES_YOUTUBE_OBLIGATOIRES, PORTEE_YOUTUBE_COMMENTAIRES] as const;

/**
 * Lire les chiffres de recherche Google d'un site (Search Console), en lecture
 * seule. Rien d'autre : aucun réglage du site ne peut être touché (contrat, section 23).
 */
export const PORTEES_RECHERCHE = ["https://www.googleapis.com/auth/webmasters.readonly"] as const;

/**
 * Lire les comptes Google Ads (contrat, section 32). Google n'a pas de portée
 * « lecture seule » pour ce service : c'est le Planner qui ne fait que lire
 * (lib/google-ads/api.ts n'envoie que des demandes `search`).
 */
export const PORTEES_ADS = ["https://www.googleapis.com/auth/adwords"] as const;

/** Lire Google Analytics, en lecture seule (contrat, section 88). */
export const PORTEES_ANALYTICS = ["https://www.googleapis.com/auth/analytics.readonly"] as const;

export type Requeteur = typeof fetch;

export interface ConfigGoogle {
  clientId: string;
  clientSecret: string;
  /** Adresse de retour, à déclarer telle quelle dans Google Cloud. */
  retour: string;
}

export type CodeErreurGoogle = "AUTORISATION_PERDUE" | "REFUS" | "PASSAGER";

/** Échec d'un appel à Google. `detail` ne contient jamais de jeton. */
export class ErreurGoogle extends Error {
  readonly code: CodeErreurGoogle;
  readonly detail: string | null;

  constructor(code: CodeErreurGoogle, message: string, detail?: string | null) {
    super(message);
    this.name = "ErreurGoogle";
    this.code = code;
    this.detail = detail ?? null;
  }
}

/** Adresse de retour de l'autorisation, pour cette installation. */
export function adresseRetourGoogle(): string {
  return `${urlApplication()}/api/google/retour`;
}

/** La configuration Google, ou null tant que les deux variables ne sont pas renseignées. */
export function configGoogle(): ConfigGoogle | null {
  const clientId = process.env.PLANNER_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.PLANNER_GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, retour: adresseRetourGoogle() };
}

/**
 * Adresse de l'écran d'accord de Google. `etat` revient tel quel au retour.
 * `portees` : ce qui est demandé, et rien d'autre (YouTube par défaut).
 */
export function adresseAutorisation(
  config: ConfigGoogle,
  etat: string,
  portees: readonly string[] = PORTEES_YOUTUBE,
): string {
  const adresse = new URL(AUTORISATION);
  adresse.searchParams.set("client_id", config.clientId);
  adresse.searchParams.set("redirect_uri", config.retour);
  adresse.searchParams.set("response_type", "code");
  adresse.searchParams.set("scope", portees.join(" "));
  // « offline » + « consent » : Google rend un jeton de renouvellement à chaque accord.
  adresse.searchParams.set("access_type", "offline");
  // « select_account » : la personne choisit le compte, puis la chaîne.
  adresse.searchParams.set("prompt", "consent select_account");
  adresse.searchParams.set("include_granted_scopes", "false");
  adresse.searchParams.set("state", etat);
  return adresse.toString();
}

async function appelerJetons(
  corps: Record<string, string>,
  requeteur: Requeteur,
): Promise<{ statut: number; json: Record<string, unknown> }> {
  let reponse: Response;
  try {
    reponse = await requeteur(JETONS, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(corps).toString(),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new ErreurGoogle("PASSAGER", "Google ne répond pas pour l'instant.");
  }
  const json = (await reponse.json().catch(() => ({}))) as Record<string, unknown>;
  return { statut: reponse.status, json };
}

function codeErreur(json: Record<string, unknown>): string {
  return typeof json.error === "string" ? json.error : "";
}

export interface JetonsObtenus {
  jetonAcces: string;
  /** Absent si Google n'en a pas rendu (accord déjà donné sans « consent »). */
  jetonRenouvellement: string | null;
  portees: string[];
}

/** Échange le code rendu par l'écran d'accord contre les jetons. */
export async function echangerCode(
  config: ConfigGoogle,
  code: string,
  requeteur: Requeteur = fetch,
): Promise<JetonsObtenus> {
  const { statut, json } = await appelerJetons(
    {
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.retour,
      grant_type: "authorization_code",
    },
    requeteur,
  );
  if (statut >= 500) throw new ErreurGoogle("PASSAGER", "Google ne répond pas pour l'instant.", `HTTP ${statut}`);
  if (statut !== 200 || typeof json.access_token !== "string") {
    throw new ErreurGoogle("REFUS", "Google a refusé l'autorisation.", codeErreur(json) || `HTTP ${statut}`);
  }
  return {
    jetonAcces: json.access_token,
    jetonRenouvellement: typeof json.refresh_token === "string" ? json.refresh_token : null,
    portees: typeof json.scope === "string" ? json.scope.split(/\s+/).filter(Boolean) : [],
  };
}

/**
 * Demande un jeton d'accès (valable une heure) avec le jeton de renouvellement.
 * `AUTORISATION_PERDUE` : l'accord a été retiré ou a expiré, il faut le redonner.
 */
export async function renouvelerAcces(
  config: ConfigGoogle,
  jetonRenouvellement: string,
  requeteur: Requeteur = fetch,
): Promise<{ jetonAcces: string; dureeSecondes: number }> {
  const { statut, json } = await appelerJetons(
    {
      refresh_token: jetonRenouvellement,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: "refresh_token",
    },
    requeteur,
  );
  if (statut === 200 && typeof json.access_token === "string") {
    return { jetonAcces: json.access_token, dureeSecondes: typeof json.expires_in === "number" ? json.expires_in : 3600 };
  }
  const code = codeErreur(json);
  if (code === "invalid_grant") {
    throw new ErreurGoogle("AUTORISATION_PERDUE", "L'autorisation Google n'est plus valable.", code);
  }
  if (statut >= 500 || statut === 429) {
    throw new ErreurGoogle("PASSAGER", "Google ne répond pas pour l'instant.", `HTTP ${statut}`);
  }
  // Identifiant ou secret de l'application refusé : c'est un réglage, pas l'accord de la personne.
  throw new ErreurGoogle("REFUS", "Google a refusé les identifiants de l'application.", code || `HTTP ${statut}`);
}

/** Retire l'accord chez Google. Ne lève jamais : une révocation manquée ne bloque rien. */
export async function revoquer(jeton: string, requeteur: Requeteur = fetch): Promise<boolean> {
  try {
    const reponse = await requeteur(REVOCATION, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: jeton }).toString(),
      signal: AbortSignal.timeout(DELAI_MS),
    });
    return reponse.ok;
  } catch {
    return false;
  }
}
