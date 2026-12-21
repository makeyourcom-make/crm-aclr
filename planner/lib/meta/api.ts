/**
 * Appels à Meta (Graph API) pour la connexion officielle des pages Facebook et des
 * comptes Instagram professionnels — contrat, section 17.
 *
 * La personne donne son accord sur l'écran de Meta ; le Planner ne voit jamais
 * son mot de passe. Il garde, chiffré, le jeton de la page (lib/meta/connexion.ts).
 *
 * Variables : META_APP_ID et META_APP_SECRET (application « MYC Planner » chez
 * Meta), et, facultative, META_CONFIG_ID (configuration « Facebook Login for
 * Business »). Aucun jeton ni secret n'apparaît dans un message d'erreur.
 *
 * Tous les appels passent par un `requeteur` remplaçable : les tests n'appellent
 * jamais Meta. Les jetons voyagent dans l'en-tête, jamais dans l'adresse (sauf
 * les deux échanges de jetons, tels que Meta les documente).
 */
import { urlApplication } from "@planner/lib/config";
import { enParallele } from "@planner/lib/parallele";

export const VERSION_META = "v27.0";
const GRAPH = `https://graph.facebook.com/${VERSION_META}`;
const GRAPH_VIDEO = `https://graph-video.facebook.com/${VERSION_META}`;
const DIALOGUE = `https://www.facebook.com/${VERSION_META}/dialog/oauth`;
const DELAI_MS = 20_000;

/**
 * Voir la liste des pages, lire leur contenu, y publier, y commenter au nom de
 * la page. `business_management` : sans elle, Meta ne montre pas les pages
 * rangées dans un portefeuille professionnel (constaté le 4 décembre 2026).
 */
export const PORTEES_META = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "pages_manage_engagement",
  // Meta l'exige avec `pages_manage_engagement` : sans elle dans l'application, son écran
  // d'accord s'arrête sur « Invalid Scopes » (constaté le 5 décembre 2026).
  "pages_read_user_content",
  "business_management",
  // Instagram (compte professionnel relié à une page) : voir le compte, y publier, y commenter.
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_comments",
  // Vues et portée (écran « Statistiques »). Ajoutées à l'application chez Meta le 16 décembre
  // 2026 : chaque accord les demande, il n'y a plus d'accord à donner à part.
  "read_insights",
  "instagram_manage_insights",
] as const;

/** Sans elles, rien ne peut être publié. Les autres sont un confort (premier commentaire). */
export const PORTEES_META_OBLIGATOIRES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
] as const;

/** Sans elles, rien ne peut être publié sur Instagram. */
export const PORTEES_INSTAGRAM_OBLIGATOIRES = [
  "pages_show_list",
  "pages_read_engagement",
  "instagram_basic",
  "instagram_content_publish",
] as const;

export type Requeteur = typeof fetch;

export interface ConfigMeta {
  appId: string;
  appSecret: string;
  /** Configuration « Facebook Login for Business », si elle est renseignée. */
  configId: string | null;
  /** Seconde configuration, qui porte en plus les autorisations de statistiques (META_CONFIG_STATS_ID). */
  configStatsId: string | null;
  /** Adresse de retour, à déclarer telle quelle dans l'application Meta. */
  retour: string;
}

/**
 *   AUTORISATION_PERDUE  le jeton n'est plus valable : l'accord est à redonner
 *   REFUS                Meta refuse la demande (droit manquant, contenu refusé, paramètre)
 *   LIMITE               trop d'appels : réessayer plus tard
 *   PASSAGER             panne passagère, rien n'a été fait
 *   INCERTAIN            une écriture est restée sans réponse : on ne sait pas si elle a abouti
 */
export type CodeErreurMeta =
  "AUTORISATION_PERDUE" | "REFUS" | "LIMITE" | "PASSAGER" | "INCERTAIN";

/** Échec d'un appel à Meta. `motif` est le message de Meta, sans jeton. */
export class ErreurMeta extends Error {
  readonly code: CodeErreurMeta;
  /** Code numérique de Meta (190, 200, 368…), s'il y en a un. */
  readonly codeMeta: number | null;
  readonly sousCode: number | null;
  readonly motif: string | null;

  constructor(
    code: CodeErreurMeta,
    message: string,
    plus: {
      codeMeta?: number | null;
      sousCode?: number | null;
      motif?: string | null;
    } = {},
  ) {
    super(message);
    this.name = "ErreurMeta";
    this.code = code;
    this.codeMeta = plus.codeMeta ?? null;
    this.sousCode = plus.sousCode ?? null;
    this.motif = plus.motif ?? null;
  }
}

/** Adresse de retour de l'accord, pour cette installation. */
export function adresseRetourMeta(): string {
  return `${urlApplication()}/api/meta/retour`;
}

/** La configuration Meta, ou null tant que l'identifiant et le secret ne sont pas renseignés. */
export function configMeta(): ConfigMeta | null {
  const appId = process.env.PLANNER_META_APP_ID?.trim();
  const appSecret = process.env.PLANNER_META_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  return {
    appId,
    appSecret,
    configId: process.env.PLANNER_META_CONFIG_ID?.trim() || null,
    configStatsId: process.env.PLANNER_META_CONFIG_STATS_ID?.trim() || null,
    retour: adresseRetourMeta(),
  };
}

/** L'accord étendu peut-il être demandé avec cette configuration ? */
export function accordStatistiquesPossible(config: ConfigMeta): boolean {
  return !config.configId || Boolean(config.configStatsId);
}

/**
 * Adresse de l'écran d'accord de Meta. `etat` revient tel quel au retour.
 * `statistiques` ne compte qu'avec « Facebook Login for Business » : il choisit la
 * configuration qui porte les vues et la portée. Sinon, elles sont toujours demandées.
 */
export function adresseAutorisation(
  config: ConfigMeta,
  etat: string,
  options: { statistiques?: boolean } = {},
): string {
  const adresse = new URL(DIALOGUE);
  adresse.searchParams.set("client_id", config.appId);
  adresse.searchParams.set("redirect_uri", config.retour);
  adresse.searchParams.set("response_type", "code");
  adresse.searchParams.set("state", etat);
  if (config.configId) {
    // Avec « Facebook Login for Business », les autorisations sont celles de la configuration.
    adresse.searchParams.set(
      "config_id",
      (options.statistiques && config.configStatsId) || config.configId,
    );
  } else {
    adresse.searchParams.set("scope", PORTEES_META.join(","));
    // Redemande ce qui aurait été décoché lors d'un accord précédent.
    adresse.searchParams.set("auth_type", "rerequest");
  }
  return adresse.toString();
}

// ───────────────────────── Appel générique ─────────────────────────

interface ErreurBrute {
  message?: unknown;
  code?: unknown;
  error_subcode?: unknown;
  type?: unknown;
}

/** Codes de Meta qui disent « réessaie plus tard ». */
const CODES_LIMITE = new Set([4, 17, 32, 80001, 613]);
const CODES_PASSAGERS = new Set([1, 2]);

function traduire(
  statut: number,
  brute: ErreurBrute | null,
  ecriture: boolean,
): ErreurMeta {
  const codeMeta = typeof brute?.code === "number" ? brute.code : null;
  const sousCode =
    typeof brute?.error_subcode === "number" ? brute.error_subcode : null;
  const motif =
    typeof brute?.message === "string"
      ? brute.message.slice(0, 400)
      : `HTTP ${statut}`;
  const plus = { codeMeta, sousCode, motif };
  if (codeMeta === 190 || (statut === 401 && codeMeta === null)) {
    return new ErreurMeta(
      "AUTORISATION_PERDUE",
      "L'accord Meta n'est plus valable.",
      plus,
    );
  }
  if (codeMeta !== null && CODES_LIMITE.has(codeMeta))
    return new ErreurMeta(
      "LIMITE",
      "Meta demande d'attendre avant un nouvel appel.",
      plus,
    );
  if (statut >= 500 || (codeMeta !== null && CODES_PASSAGERS.has(codeMeta))) {
    // Une écriture restée sans réponse nette a pu aboutir quand même.
    return new ErreurMeta(
      ecriture ? "INCERTAIN" : "PASSAGER",
      "Meta ne répond pas pour l'instant.",
      plus,
    );
  }
  return new ErreurMeta("REFUS", "Meta a refusé la demande.", plus);
}

interface OptionsAppel {
  methode?: "GET" | "POST" | "DELETE";
  /** Jeton d'accès (page ou personne), placé dans l'en-tête. */
  jeton?: string;
  parametres?: Record<string, string>;
  /** Corps avec un fichier, à la place de `parametres` (POST seulement). */
  formulaire?: FormData;
  /** Vrai si l'appel crée ou change quelque chose chez Meta. */
  ecriture?: boolean;
  base?: string;
  delaiMs?: number;
}

/** Appelle la Graph API et rend le JSON. Lève `ErreurMeta`. */
export async function appelerMeta(
  chemin: string,
  options: OptionsAppel = {},
  requeteur: Requeteur = fetch,
): Promise<Record<string, unknown>> {
  const methode = options.methode ?? "GET";
  const ecriture = options.ecriture ?? methode !== "GET";
  const adresse = new URL(
    `${options.base ?? GRAPH}/${chemin.replace(/^\/+/, "")}`,
  );
  const entetes: Record<string, string> = {};
  if (options.jeton) entetes.authorization = `Bearer ${options.jeton}`;
  let corps: string | FormData | undefined;
  if (methode === "GET") {
    for (const [cle, valeur] of Object.entries(options.parametres ?? {}))
      adresse.searchParams.set(cle, valeur);
  } else if (options.formulaire) {
    corps = options.formulaire;
  } else {
    entetes["content-type"] = "application/x-www-form-urlencoded";
    corps = new URLSearchParams(options.parametres ?? {}).toString();
  }

  let reponse: Response;
  try {
    reponse = await requeteur(adresse.toString(), {
      method: methode,
      headers: entetes,
      body: corps,
      signal: AbortSignal.timeout(options.delaiMs ?? DELAI_MS),
    });
  } catch {
    throw new ErreurMeta(
      ecriture ? "INCERTAIN" : "PASSAGER",
      "Meta ne répond pas pour l'instant.",
    );
  }
  const json = (await reponse.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const brute =
    json && typeof json.error === "object" && json.error !== null
      ? (json.error as ErreurBrute)
      : null;
  if (!reponse.ok || brute) throw traduire(reponse.status, brute, ecriture);
  if (!json) {
    throw new ErreurMeta(
      ecriture ? "INCERTAIN" : "PASSAGER",
      "Meta a rendu une réponse illisible.",
      { motif: `HTTP ${reponse.status}` },
    );
  }
  return json;
}

// ───────────────────────── Accord ─────────────────────────

/** Échange le code rendu par l'écran d'accord contre un jeton de la personne (courte durée). */
export async function echangerCode(
  config: ConfigMeta,
  code: string,
  requeteur: Requeteur = fetch,
): Promise<string> {
  const json = await appelerMeta(
    "oauth/access_token",
    {
      parametres: {
        client_id: config.appId,
        redirect_uri: config.retour,
        client_secret: config.appSecret,
        code,
      },
    },
    requeteur,
  );
  if (typeof json.access_token !== "string")
    throw new ErreurMeta("REFUS", "Meta n'a pas rendu de jeton.");
  return json.access_token;
}

/** Échange un jeton de courte durée contre un jeton de longue durée (environ 60 jours). */
export async function allongerJeton(
  config: ConfigMeta,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<string> {
  const json = await appelerMeta(
    "oauth/access_token",
    {
      parametres: {
        grant_type: "fb_exchange_token",
        client_id: config.appId,
        client_secret: config.appSecret,
        fb_exchange_token: jeton,
      },
    },
    requeteur,
  );
  if (typeof json.access_token !== "string")
    throw new ErreurMeta("REFUS", "Meta n'a pas rendu de jeton durable.");
  return json.access_token;
}

/** Autorisations réellement accordées par la personne. */
export async function autorisationsAccordees(
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<string[]> {
  const json = await appelerMeta("me/permissions", { jeton }, requeteur);
  const lignes = Array.isArray(json.data)
    ? (json.data as { permission?: unknown; status?: unknown }[])
    : [];
  return lignes
    .filter((l) => l.status === "granted" && typeof l.permission === "string")
    .map((l) => l.permission as string);
}

export interface PageAccordee {
  id: string;
  nom: string;
  /** Jeton de la page. Tiré d'un jeton durable de la personne, il n'a pas de date de fin. */
  jeton: string;
  /** Ce que la personne a le droit de faire sur la page (CREATE_CONTENT, MODERATE…). */
  taches: string[];
  adresse: string | null;
  /** Compte Instagram professionnel relié à la page, si Meta le montre. */
  instagram: { id: string; nom: string } | null;
}

function lireCompteInstagram(
  valeur: unknown,
): { id: string; nom: string } | null {
  const compte = valeur as
    { id?: unknown; username?: unknown } | null | undefined;
  if (!compte || typeof compte.id !== "string") return null;
  return {
    id: compte.id,
    nom: typeof compte.username === "string" ? compte.username : compte.id,
  };
}

/** Les pages auxquelles la personne a donné accès, avec leur jeton. */
export async function pagesAccordees(
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<PageAccordee[]> {
  const pages: PageAccordee[] = [];
  let apres: string | null = null;
  // Cinq cents pages au plus : bien au-delà d'un portefeuille d'agence.
  for (let tour = 0; tour < 5; tour += 1) {
    const json: Record<string, unknown> = await appelerMeta(
      "me/accounts",
      {
        jeton,
        parametres: {
          fields:
            "id,name,access_token,tasks,link,instagram_business_account{id,username}",
          limit: "100",
          ...(apres ? { after: apres } : {}),
        },
      },
      requeteur,
    );
    const lignes = Array.isArray(json.data)
      ? (json.data as Record<string, unknown>[])
      : [];
    for (const ligne of lignes) {
      if (
        typeof ligne.id !== "string" ||
        typeof ligne.access_token !== "string"
      )
        continue;
      pages.push({
        id: ligne.id,
        nom: typeof ligne.name === "string" ? ligne.name : ligne.id,
        jeton: ligne.access_token,
        taches: Array.isArray(ligne.tasks)
          ? (ligne.tasks as unknown[]).filter(
              (t): t is string => typeof t === "string",
            )
          : [],
        adresse: typeof ligne.link === "string" ? ligne.link : null,
        instagram: lireCompteInstagram(ligne.instagram_business_account),
      });
    }
    const pagination = json.paging as
      { cursors?: { after?: unknown }; next?: unknown } | undefined;
    apres =
      typeof pagination?.next === "string" &&
      typeof pagination.cursors?.after === "string"
        ? pagination.cursors.after
        : null;
    if (!apres) break;
  }
  return pages;
}

// ───────────────────────── Page ─────────────────────────

/** Le nom de la page vue avec son jeton : sert à vérifier que l'accord tient toujours. */
export async function pageVue(
  pageId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<{ id: string; nom: string }> {
  const json = await appelerMeta(
    pageId,
    { jeton, parametres: { fields: "id,name" } },
    requeteur,
  );
  return {
    id: String(json.id ?? pageId),
    nom: typeof json.name === "string" ? json.name : pageId,
  };
}

/** Publie un texte sur la page. Rend l'identifiant du post. */
export async function publierTexte(
  pageId: string,
  jeton: string,
  message: string,
  requeteur: Requeteur = fetch,
  /** Identifiant d'une page Facebook qui a une adresse. */
  lieu?: string,
): Promise<string> {
  const json = await appelerMeta(
    `${pageId}/feed`,
    {
      methode: "POST",
      jeton,
      parametres: { message, ...(lieu ? { place: lieu } : {}) },
    },
    requeteur,
  );
  if (typeof json.id !== "string")
    throw new ErreurMeta(
      "INCERTAIN",
      "Meta n'a pas rendu l'identifiant du post.",
    );
  return json.id;
}

/**
 * Envoie une image par son adresse publique. `publiee: false` : l'image est
 * déposée sans rien montrer (elle servira à un post à plusieurs images ; Meta
 * l'efface au bout d'un jour si elle ne sert pas).
 */
export async function envoyerPhoto(
  pageId: string,
  jeton: string,
  photo: {
    url: string;
    legende?: string;
    publiee: boolean;
    texteAlternatif?: string;
    lieu?: string;
  },
  requeteur: Requeteur = fetch,
): Promise<{ id: string; postId: string | null }> {
  const json = await appelerMeta(
    `${pageId}/photos`,
    {
      methode: "POST",
      jeton,
      // Une image déposée sans être publiée ne se voit nulle part : un nouvel essai est sans risque.
      ecriture: photo.publiee,
      parametres: {
        url: photo.url,
        published: photo.publiee ? "true" : "false",
        ...(photo.publiee && photo.legende ? { caption: photo.legende } : {}),
        ...(photo.texteAlternatif
          ? { alt_text_custom: photo.texteAlternatif }
          : {}),
        ...(photo.publiee && photo.lieu ? { place: photo.lieu } : {}),
      },
      delaiMs: 45_000,
    },
    requeteur,
  );
  if (typeof json.id !== "string")
    throw new ErreurMeta(
      photo.publiee ? "INCERTAIN" : "PASSAGER",
      "Meta n'a pas rendu l'identifiant de l'image.",
    );
  return {
    id: json.id,
    postId: typeof json.post_id === "string" ? json.post_id : null,
  };
}

/** Publie un post qui réunit des images déjà déposées. Rend l'identifiant du post. */
export async function publierAlbum(
  pageId: string,
  jeton: string,
  album: { message: string; photos: string[]; lieu?: string },
  requeteur: Requeteur = fetch,
): Promise<string> {
  const parametres: Record<string, string> = {};
  if (album.message) parametres.message = album.message;
  if (album.lieu) parametres.place = album.lieu;
  album.photos.forEach((id, rang) => {
    parametres[`attached_media[${rang}]`] = JSON.stringify({ media_fbid: id });
  });
  const json = await appelerMeta(
    `${pageId}/feed`,
    { methode: "POST", jeton, parametres },
    requeteur,
  );
  if (typeof json.id !== "string")
    throw new ErreurMeta(
      "INCERTAIN",
      "Meta n'a pas rendu l'identifiant du post.",
    );
  return json.id;
}

/** Remet une vidéo à Meta par son adresse publique : Meta vient chercher le fichier. Rend l'identifiant de la vidéo. */
export async function envoyerVideo(
  pageId: string,
  jeton: string,
  video: { url: string; description: string; titre?: string | null },
  requeteur: Requeteur = fetch,
): Promise<string> {
  const json = await appelerMeta(
    `${pageId}/videos`,
    {
      methode: "POST",
      jeton,
      base: GRAPH_VIDEO,
      parametres: {
        file_url: video.url,
        ...(video.description ? { description: video.description } : {}),
        ...(video.titre ? { title: video.titre } : {}),
      },
      delaiMs: 60_000,
    },
    requeteur,
  );
  if (typeof json.id !== "string")
    throw new ErreurMeta(
      "INCERTAIN",
      "Meta n'a pas rendu l'identifiant de la vidéo.",
    );
  return json.id;
}

export type EtatVideoMeta =
  | { type: "prete"; adresse: string | null }
  | { type: "en_cours" }
  | { type: "refusee"; motif: string | null };

/** Où en est une vidéo remise à Meta. */
export async function etatVideo(
  videoId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
  /** Reel : « prêt » ne suffit pas, Meta doit aussi dire qu'il est publié. */
  reel = false,
): Promise<EtatVideoMeta> {
  const json = await appelerMeta(
    videoId,
    { jeton, parametres: { fields: "status,permalink_url" } },
    requeteur,
  );
  const statut = (json.status ?? {}) as {
    video_status?: unknown;
    processing_phase?: { errors?: { message?: unknown }[] };
    publishing_phase?: { status?: unknown; publish_status?: unknown };
  };
  const etat =
    typeof statut.video_status === "string" ? statut.video_status : "";
  if (
    etat === "ready" &&
    (!reel || statut.publishing_phase?.publish_status === "published")
  ) {
    const lien =
      typeof json.permalink_url === "string" ? json.permalink_url : null;
    return {
      type: "prete",
      adresse: lien
        ? lien.startsWith("http")
          ? lien
          : `https://www.facebook.com${lien}`
        : null,
    };
  }
  if (etat === "error" || etat === "expired" || etat === "upload_failed") {
    const premier = statut.processing_phase?.errors?.[0]?.message;
    return {
      type: "refusee",
      motif: typeof premier === "string" ? premier.slice(0, 300) : etat,
    };
  }
  return { type: "en_cours" };
}

/** Réserve un Reel et y dépose la vidéo, que Meta vient chercher à son adresse. Rien n'est encore visible. */
export async function deposerReel(
  pageId: string,
  jeton: string,
  videoUrl: string,
  requeteur: Requeteur = fetch,
): Promise<string> {
  const json = await appelerMeta(
    `${pageId}/video_reels`,
    {
      methode: "POST",
      jeton,
      ecriture: false,
      parametres: { upload_phase: "start" },
    },
    requeteur,
  );
  const videoId = typeof json.video_id === "string" ? json.video_id : "";
  const depot = typeof json.upload_url === "string" ? json.upload_url : "";
  // Le jeton part dans l'en-tête : jamais ailleurs que chez Meta.
  if (!videoId || !depot.startsWith("https://rupload.facebook.com/")) {
    throw new ErreurMeta(
      "PASSAGER",
      "Meta n'a pas rendu l'adresse de dépôt du Reel.",
    );
  }
  const reponse = await requeteur(depot, {
    method: "POST",
    headers: { authorization: `OAuth ${jeton}`, file_url: videoUrl },
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null);
  if (!reponse || reponse.status >= 500)
    throw new ErreurMeta("PASSAGER", "Meta ne répond pas pour l'instant.");
  const recu = (await reponse.json().catch(() => null)) as {
    success?: unknown;
    debug_info?: { message?: unknown };
  } | null;
  if (!reponse.ok || recu?.success !== true) {
    const motif = recu?.debug_info?.message;
    throw new ErreurMeta("REFUS", "Meta n'a pas pris la vidéo du Reel.", {
      motif:
        typeof motif === "string"
          ? motif.slice(0, 400)
          : `HTTP ${reponse.status}`,
    });
  }
  return videoId;
}

/** Publie un Reel déposé. */
export async function publierReel(
  pageId: string,
  jeton: string,
  reel: {
    videoId: string;
    description: string;
    titre?: string | null;
    lieu?: string;
    contenuGenereParIa?: boolean;
  },
  requeteur: Requeteur = fetch,
): Promise<void> {
  const titre = reel.titre?.trim();
  const json = await appelerMeta(
    `${pageId}/video_reels`,
    {
      methode: "POST",
      jeton,
      parametres: {
        upload_phase: "finish",
        video_id: reel.videoId,
        video_state: "PUBLISHED",
        ...(reel.description ? { description: reel.description } : {}),
        ...(titre ? { title: titre } : {}),
        ...(reel.lieu ? { place: reel.lieu } : {}),
        ...(reel.contenuGenereParIa ? { is_ai_generated: "true" } : {}),
      },
      delaiMs: 45_000,
    },
    requeteur,
  );
  if (json.success !== true)
    throw new ErreurMeta(
      "INCERTAIN",
      "Meta n'a pas confirmé la publication du Reel.",
    );
}

/**
 * Pose en story d'une page une photo déjà déposée (non publiée, par `envoyerPhoto`).
 * La story paraît aussitôt. Rend l'identifiant du post de la story.
 */
export async function publierPhotoStory(
  pageId: string,
  jeton: string,
  photoId: string,
  requeteur: Requeteur = fetch,
): Promise<string> {
  const json = await appelerMeta(
    `${pageId}/photo_stories`,
    { methode: "POST", jeton, parametres: { photo_id: photoId }, delaiMs: 45_000 },
    requeteur,
  );
  const postId =
    typeof json.post_id === "string"
      ? json.post_id
      : typeof json.id === "string"
        ? json.id
        : "";
  if (!postId)
    throw new ErreurMeta(
      "INCERTAIN",
      "Meta n'a pas rendu l'identifiant de la story.",
    );
  return postId;
}

/**
 * Réserve une story vidéo et y dépose la vidéo, que Meta vient chercher à son
 * adresse. Rien n'est encore visible. Rend l'identifiant de la vidéo.
 */
export async function deposerVideoStory(
  pageId: string,
  jeton: string,
  videoUrl: string,
  requeteur: Requeteur = fetch,
): Promise<string> {
  const json = await appelerMeta(
    `${pageId}/video_stories`,
    {
      methode: "POST",
      jeton,
      ecriture: false,
      parametres: { upload_phase: "start" },
    },
    requeteur,
  );
  const videoId = typeof json.video_id === "string" ? json.video_id : "";
  const depot = typeof json.upload_url === "string" ? json.upload_url : "";
  // Le jeton part dans l'en-tête : jamais ailleurs que chez Meta.
  if (!videoId || !depot.startsWith("https://rupload.facebook.com/")) {
    throw new ErreurMeta(
      "PASSAGER",
      "Meta n'a pas rendu l'adresse de dépôt de la story vidéo.",
    );
  }
  const reponse = await requeteur(depot, {
    method: "POST",
    headers: { authorization: `OAuth ${jeton}`, file_url: videoUrl },
    signal: AbortSignal.timeout(60_000),
  }).catch(() => null);
  if (!reponse || reponse.status >= 500)
    throw new ErreurMeta("PASSAGER", "Meta ne répond pas pour l'instant.");
  const recu = (await reponse.json().catch(() => null)) as {
    success?: unknown;
    debug_info?: { message?: unknown };
  } | null;
  if (!reponse.ok || recu?.success !== true) {
    const motif = recu?.debug_info?.message;
    throw new ErreurMeta("REFUS", "Meta n'a pas pris la vidéo de la story.", {
      motif:
        typeof motif === "string"
          ? motif.slice(0, 400)
          : `HTTP ${reponse.status}`,
    });
  }
  return videoId;
}

/** Publie une story vidéo déposée. Meta la prépare avant de la montrer. */
export async function publierVideoStory(
  pageId: string,
  jeton: string,
  videoId: string,
  requeteur: Requeteur = fetch,
): Promise<void> {
  const json = await appelerMeta(
    `${pageId}/video_stories`,
    {
      methode: "POST",
      jeton,
      parametres: { upload_phase: "finish", video_id: videoId },
      delaiMs: 45_000,
    },
    requeteur,
  );
  if (json.success !== true)
    throw new ErreurMeta(
      "INCERTAIN",
      "Meta n'a pas confirmé la publication de la story.",
    );
}

/** Un Reel de la page, tel que Meta le liste. */
export interface ReelDeLaPage {
  id: string;
  description: string;
  creeLe: Date;
}

/** Les derniers Reels de la page, d'où qu'ils viennent (Planner, Business Suite, téléphone). */
export async function reelsDeLaPage(
  pageId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<ReelDeLaPage[]> {
  const json = await appelerMeta(
    `${pageId}/video_reels`,
    { jeton, parametres: { fields: "id,description,created_time", limit: "25" } },
    requeteur,
  );
  if (!Array.isArray(json.data))
    throw new ErreurMeta("PASSAGER", "Meta n'a pas rendu la liste des Reels.");
  return (json.data as Record<string, unknown>[])
    .map((reel) => ({
      id: typeof reel.id === "string" ? reel.id : "",
      description: typeof reel.description === "string" ? reel.description : "",
      creeLe: new Date(String(reel.created_time)),
    }))
    .filter((reel) => reel.id !== "" && !Number.isNaN(reel.creeLe.getTime()));
}

/** Invite une page comme coautrice d'un Reel en ligne. */
export async function inviterSurLeReel(
  videoId: string,
  jeton: string,
  pageInvitee: string,
  requeteur: Requeteur = fetch,
): Promise<void> {
  await appelerMeta(
    `${videoId}/collaborators`,
    { methode: "POST", jeton, parametres: { target_id: pageInvitee } },
    requeteur,
  );
}

/** Pose l'image de couverture d'une vidéo de la page. */
export async function poserCouvertureVideo(
  videoId: string,
  jeton: string,
  image: { donnees: ArrayBuffer; mime: string; nom: string },
  requeteur: Requeteur = fetch,
): Promise<void> {
  const formulaire = new FormData();
  formulaire.set("is_preferred", "true");
  formulaire.set(
    "source",
    new Blob([image.donnees], { type: image.mime }),
    image.nom,
  );
  await appelerMeta(
    `${videoId}/thumbnails`,
    { methode: "POST", jeton, formulaire, delaiMs: 45_000 },
    requeteur,
  );
}

/** Adresse publique d'un post. À défaut de réponse, l'adresse que Meta documente (`facebook.com/<identifiant>`). */
export async function adresseDuPost(
  postId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<string> {
  try {
    const json = await appelerMeta(
      postId,
      { jeton, parametres: { fields: "permalink_url" } },
      requeteur,
    );
    if (
      typeof json.permalink_url === "string" &&
      json.permalink_url.startsWith("http")
    )
      return json.permalink_url;
  } catch {
    // L'adresse de repli suffit.
  }
  return `https://www.facebook.com/${postId}`;
}

/** Commente un post au nom de la page. Rend l'identifiant du commentaire. */
export async function commenter(
  postId: string,
  jeton: string,
  message: string,
  requeteur: Requeteur = fetch,
): Promise<string> {
  const json = await appelerMeta(
    `${postId}/comments`,
    { methode: "POST", jeton, parametres: { message } },
    requeteur,
  );
  return typeof json.id === "string" ? json.id : "";
}

// ───────────────────────── Instagram ─────────────────────────

/** Ouvre ou coupe les commentaires d'un contenu Instagram déjà en ligne. */
export async function reglerCommentairesInstagram(
  mediaId: string,
  jeton: string,
  ouverts: boolean,
  requeteur: Requeteur = fetch,
): Promise<void> {
  // Réglage d'un contenu qui existe déjà : le refaire ne crée rien, un nouvel essai est sans risque.
  await appelerMeta(
    mediaId,
    {
      methode: "POST",
      jeton,
      parametres: { comment_enabled: ouverts ? "true" : "false" },
      ecriture: false,
    },
    requeteur,
  );
}

/** Le nom du compte Instagram vu avec le jeton : sert à vérifier que l'accord tient toujours. */
export async function compteInstagramVu(
  compteId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<{ id: string; nom: string }> {
  const json = await appelerMeta(
    compteId,
    { jeton, parametres: { fields: "id,username" } },
    requeteur,
  );
  return {
    id: String(json.id ?? compteId),
    nom: typeof json.username === "string" ? json.username : compteId,
  };
}

/**
 * Prépare un contenu chez Instagram (un « conteneur ») : image, vidéo, story,
 * élément ou ensemble d'un carrousel. Rien n'est visible tant qu'il n'est pas
 * publié ; un conteneur inutilisé s'efface de lui-même au bout d'un jour.
 */
export async function creerConteneur(
  compteId: string,
  jeton: string,
  parametres: Record<string, string>,
  requeteur: Requeteur = fetch,
): Promise<string> {
  // Rien n'est montré à ce stade : une issue incertaine se retente sans risque.
  const json = await appelerMeta(
    `${compteId}/media`,
    { methode: "POST", jeton, parametres, ecriture: false, delaiMs: 45_000 },
    requeteur,
  );
  if (typeof json.id !== "string")
    throw new ErreurMeta(
      "PASSAGER",
      "Meta n'a pas rendu l'identifiant du contenu préparé.",
    );
  return json.id;
}

export type EtatConteneur =
  | { type: "pret" }
  | { type: "en_cours" }
  | { type: "publie" }
  | { type: "refuse"; motif: string | null };

/** Où en est un contenu préparé chez Instagram. */
export async function etatConteneur(
  conteneurId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<EtatConteneur> {
  const json = await appelerMeta(
    conteneurId,
    { jeton, parametres: { fields: "status_code,status" } },
    requeteur,
  );
  const code = typeof json.status_code === "string" ? json.status_code : "";
  if (code === "FINISHED") return { type: "pret" };
  if (code === "PUBLISHED") return { type: "publie" };
  if (code === "ERROR" || code === "EXPIRED") {
    return {
      type: "refuse",
      motif: typeof json.status === "string" ? json.status.slice(0, 300) : code,
    };
  }
  return { type: "en_cours" };
}

/** Publie un contenu préparé : c'est cet appel qui le rend visible. Rend l'identifiant du média. */
export async function publierConteneur(
  compteId: string,
  jeton: string,
  conteneurId: string,
  requeteur: Requeteur = fetch,
): Promise<string> {
  const json = await appelerMeta(
    `${compteId}/media_publish`,
    {
      methode: "POST",
      jeton,
      parametres: { creation_id: conteneurId },
      delaiMs: 45_000,
    },
    requeteur,
  );
  if (typeof json.id !== "string")
    throw new ErreurMeta(
      "INCERTAIN",
      "Meta n'a pas rendu l'identifiant du média publié.",
    );
  return json.id;
}

/** Adresse publique d'un média Instagram ; null si Meta ne la donne pas. */
export async function adresseDuMedia(
  mediaId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<string | null> {
  try {
    const json = await appelerMeta(
      mediaId,
      { jeton, parametres: { fields: "permalink" } },
      requeteur,
    );
    return typeof json.permalink === "string" &&
      json.permalink.startsWith("http")
      ? json.permalink
      : null;
  } catch {
    return null;
  }
}

// ───────────────────────── Chiffres d'une page ou d'un compte (statistiques) ─────────────────────────

function entierMeta(valeur: unknown): number | null {
  const n =
    typeof valeur === "number" || typeof valeur === "string"
      ? Number(valeur)
      : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function total(resume: unknown): number {
  const r = resume as { summary?: { total_count?: unknown } } | undefined;
  return entierMeta(r?.summary?.total_count) ?? 0;
}

/** Abonnés de la page Facebook (à défaut, le nombre de « J'aime » de la page). */
export async function abonnesPage(
  pageId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<number | null> {
  const json = await appelerMeta(
    pageId,
    { jeton, parametres: { fields: "followers_count,fan_count" } },
    requeteur,
  );
  return entierMeta(json.followers_count) ?? entierMeta(json.fan_count);
}

/** Réactions, commentaires et partages des publications de la page parues depuis `depuis` (50 au plus). */
export async function interactionsPage(
  pageId: string,
  jeton: string,
  depuis: Date,
  requeteur: Requeteur = fetch,
): Promise<number> {
  const json = await appelerMeta(
    `${pageId}/published_posts`,
    {
      jeton,
      parametres: {
        fields:
          "created_time,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)",
        since: String(Math.floor(depuis.getTime() / 1000)),
        limit: "50",
      },
    },
    requeteur,
  );
  const publications = Array.isArray(json.data)
    ? (json.data as Record<string, unknown>[])
    : [];
  return publications.reduce(
    (somme, p) =>
      somme +
      total(p.reactions) +
      total(p.comments) +
      (entierMeta((p.shares as { count?: unknown } | undefined)?.count) ?? 0),
    0,
  );
}

/** Abonnés et nombre de contenus du compte Instagram professionnel. */
export async function chiffresInstagram(
  compteId: string,
  jeton: string,
  requeteur: Requeteur = fetch,
): Promise<{ abonnes: number | null; contenus: number | null }> {
  const json = await appelerMeta(
    compteId,
    { jeton, parametres: { fields: "followers_count,media_count" } },
    requeteur,
  );
  return {
    abonnes: entierMeta(json.followers_count),
    contenus: entierMeta(json.media_count),
  };
}

/** J'aime et commentaires des contenus Instagram parus depuis `depuis` (50 plus récents au plus). */
export async function interactionsInstagram(
  compteId: string,
  jeton: string,
  depuis: Date,
  requeteur: Requeteur = fetch,
): Promise<number> {
  const json = await appelerMeta(
    `${compteId}/media`,
    {
      jeton,
      parametres: {
        fields: "timestamp,like_count,comments_count",
        limit: "50",
      },
    },
    requeteur,
  );
  const contenus = Array.isArray(json.data)
    ? (json.data as Record<string, unknown>[])
    : [];
  return contenus
    .filter(
      (c) =>
        typeof c.timestamp === "string" &&
        new Date(c.timestamp).getTime() >= depuis.getTime(),
    )
    .reduce(
      (somme, c) =>
        somme +
        (entierMeta(c.like_count) ?? 0) +
        (entierMeta(c.comments_count) ?? 0),
      0,
    );
}

// ───────────────────────── Vues et portée, jour par jour (contrat, section 19) ─────────────────────────
//
// Mesures en vigueur depuis que Meta a retiré « impressions » (novembre 2025 et juin 2026) :
//   page Facebook       page_media_view (vues), page_total_media_view_unique (comptes touchés)
//   compte Instagram    reach (comptes touchés, série par jour), views (total sur l'intervalle demandé)
// Elles demandent `read_insights` et `instagram_manage_insights` (dans PORTEES_META).

export interface JourMeta {
  vues?: number;
  portee?: number;
}

/**
 * Jour mesuré par une valeur de Meta : `end_time` marque la fin du jour (minuit
 * en Californie, soit 7 h ou 8 h UTC le lendemain). Douze heures plus tôt, on
 * est dans le jour mesuré.
 */
function jourMesure(finDuJour: unknown): string | null {
  if (typeof finDuJour !== "string") return null;
  const fin = new Date(finDuJour);
  return Number.isNaN(fin.getTime())
    ? null
    : new Date(fin.getTime() - 12 * 3600_000).toISOString().slice(0, 10);
}

function ajouterSerie(
  parJour: Map<string, JourMeta>,
  serie: unknown,
  champ: keyof JourMeta,
): void {
  if (!Array.isArray(serie)) return;
  for (const point of serie as { value?: unknown; end_time?: unknown }[]) {
    const jour = jourMesure(point.end_time);
    const valeur = entierMeta(point.value);
    if (jour && valeur !== null)
      parJour.set(jour, { ...parJour.get(jour), [champ]: valeur });
  }
}

/** Vues et comptes touchés de la page Facebook, jour par jour, du jour `debut` au jour `fin` (AAAA-MM-JJ, 90 jours au plus). */
export async function vuesEtPorteePage(
  pageId: string,
  jeton: string,
  debut: string,
  fin: string,
  requeteur: Requeteur = fetch,
): Promise<Map<string, JourMeta>> {
  const json = await appelerMeta(
    `${pageId}/insights`,
    {
      jeton,
      parametres: {
        metric: "page_media_view,page_total_media_view_unique",
        period: "day",
        since: debut,
        until: fin,
      },
    },
    requeteur,
  );
  const parJour = new Map<string, JourMeta>();
  for (const mesure of Array.isArray(json.data)
    ? (json.data as { name?: unknown; period?: unknown; values?: unknown }[])
    : []) {
    if (mesure.period !== "day") continue;
    if (mesure.name === "page_media_view")
      ajouterSerie(parJour, mesure.values, "vues");
    if (mesure.name === "page_total_media_view_unique")
      ajouterSerie(parJour, mesure.values, "portee");
  }
  return parJour;
}

/** Comptes touchés par le compte Instagram, jour par jour, entre deux instants (30 jours au plus). */
export async function porteeInstagram(
  compteId: string,
  jeton: string,
  depuis: Date,
  jusqua: Date,
  requeteur: Requeteur = fetch,
): Promise<Map<string, JourMeta>> {
  const json = await appelerMeta(
    `${compteId}/insights`,
    {
      jeton,
      parametres: {
        metric: "reach",
        period: "day",
        metric_type: "time_series",
        since: String(Math.floor(depuis.getTime() / 1000)),
        until: String(Math.floor(jusqua.getTime() / 1000)),
      },
    },
    requeteur,
  );
  const parJour = new Map<string, JourMeta>();
  for (const mesure of Array.isArray(json.data)
    ? (json.data as { name?: unknown; values?: unknown }[])
    : []) {
    if (mesure.name === "reach") ajouterSerie(parJour, mesure.values, "portee");
  }
  return parJour;
}

/**
 * Vues du compte Instagram entre deux instants. Meta ne donne les vues qu'en
 * total sur l'intervalle : pour un chiffre par jour, on demande un jour à la fois.
 * Rend null si Meta n'a pas (encore) de chiffre pour cet intervalle.
 */
export async function vuesInstagram(
  compteId: string,
  jeton: string,
  depuis: Date,
  jusqua: Date,
  requeteur: Requeteur = fetch,
): Promise<number | null> {
  const json = await appelerMeta(
    `${compteId}/insights`,
    {
      jeton,
      parametres: {
        metric: "views",
        period: "day",
        metric_type: "total_value",
        since: String(Math.floor(depuis.getTime() / 1000)),
        until: String(Math.floor(jusqua.getTime() / 1000)),
      },
    },
    requeteur,
  );
  const mesures = Array.isArray(json.data)
    ? (json.data as { name?: unknown; total_value?: { value?: unknown } }[])
    : [];
  return entierMeta(
    mesures.find((m) => m.name === "views")?.total_value?.value,
  );
}

/** Une heure de mesure : tant d'abonnés en ligne pendant l'heure qui commence à `instant`. */
export interface HeureEnLigne {
  instant: Date;
  valeur: number;
}

/**
 * Abonnés du compte Instagram en ligne, heure par heure, entre deux instants
 * (30 jours au plus ; Meta ne garde que les 30 derniers jours et ne rend rien
 * sous 100 abonnés).
 *
 * Meta rend un bloc par jour : 24 valeurs numérotées de 0 à 23, et la fin du
 * jour (`end_time`, minuit en Californie). L'heure numéro h commence h heures
 * après le début du bloc, soit 24 heures avant `end_time`.
 */
export async function abonnesEnLigneInstagram(
  compteId: string,
  jeton: string,
  depuis: Date,
  jusqua: Date,
  requeteur: Requeteur = fetch,
): Promise<HeureEnLigne[]> {
  const json = await appelerMeta(
    `${compteId}/insights`,
    {
      jeton,
      parametres: {
        metric: "online_followers",
        period: "lifetime",
        since: String(Math.floor(depuis.getTime() / 1000)),
        until: String(Math.floor(jusqua.getTime() / 1000)),
      },
    },
    requeteur,
  );
  const heures: HeureEnLigne[] = [];
  for (const mesure of Array.isArray(json.data) ? (json.data as { name?: unknown; values?: unknown }[]) : []) {
    if (mesure.name !== "online_followers" || !Array.isArray(mesure.values)) continue;
    for (const bloc of mesure.values as { value?: unknown; end_time?: unknown }[]) {
      if (typeof bloc.end_time !== "string" || !bloc.value || typeof bloc.value !== "object") continue;
      const fin = new Date(bloc.end_time).getTime();
      if (Number.isNaN(fin)) continue;
      const debut = fin - 24 * 3600_000;
      for (const [numero, brut] of Object.entries(bloc.value as Record<string, unknown>)) {
        const heure = Number(numero);
        const valeur = entierMeta(brut);
        if (!Number.isInteger(heure) || heure < 0 || heure > 23 || valeur === null) continue;
        heures.push({ instant: new Date(debut + heure * 3600_000), valeur });
      }
    }
  }
  return heures;
}

/** Contenus demandés d'un coup pour compter les publications parues. */
const PARUTIONS_MAX = 100;

async function datesDesContenus(
  chemin: string,
  champ: "created_time" | "timestamp",
  jeton: string,
  depuis: Date,
  requeteur: Requeteur,
): Promise<{ dates: Date[]; complet: boolean }> {
  const json = await appelerMeta(
    chemin,
    {
      jeton,
      parametres: {
        fields: champ,
        since: String(Math.floor(depuis.getTime() / 1000)),
        limit: String(PARUTIONS_MAX),
      },
    },
    requeteur,
  );
  if (!Array.isArray(json.data)) throw new ErreurMeta("PASSAGER", "Meta n'a pas rendu la liste des contenus.");
  const toutes = (json.data as Record<string, unknown>[])
    .map((c) => new Date(String(c[champ])))
    .filter((d) => !Number.isNaN(d.getTime()));
  const suite = (json.paging as { next?: unknown } | undefined)?.next;
  const dates = toutes.filter((d) => d.getTime() >= depuis.getTime());
  // Une page de plus, mais un contenu déjà plus ancien que demandé : rien ne manque.
  return { dates, complet: !suite || dates.length < toutes.length };
}

/** Dates des publications parues sur la page depuis `depuis`, d'où qu'elles viennent. */
export function datesPublicationsPage(pageId: string, jeton: string, depuis: Date, requeteur: Requeteur = fetch) {
  return datesDesContenus(`${pageId}/published_posts`, "created_time", jeton, depuis, requeteur);
}

/** Dates des contenus Instagram parus depuis `depuis` (les stories n'y sont pas). */
export function datesContenusInstagram(compteId: string, jeton: string, depuis: Date, requeteur: Requeteur = fetch) {
  return datesDesContenus(`${compteId}/media`, "timestamp", jeton, depuis, requeteur);
}

// ───────────────────────── Résultats, contenu par contenu (contrat, section 41) ─────────────────────────

/** Un contenu et ses chiffres ; null : la plateforme ne l'a pas donné. */
export interface ContenuMeta {
  id: string;
  url: string;
  texte: string;
  publieLe: Date;
  vues: number | null;
  portee: number | null;
  jaime: number | null;
  commentaires: number | null;
  partages: number | null;
  enregistrements: number | null;
}

/** Contenus lus à chaque relevé, les plus récents d'abord. */
export const CONTENUS_MAX = 100;

/** Les mesures d'un contenu. Un refus pour un seul contenu (trop ancien, trop peu vu) ne touche pas aux autres. */
async function mesuresDuContenu(id: string, mesures: string, jeton: string, requeteur: Requeteur): Promise<Map<string, number>> {
  const lues = new Map<string, number>();
  try {
    const json = await appelerMeta(`${id}/insights`, { jeton, parametres: { metric: mesures } }, requeteur);
    for (const m of Array.isArray(json.data) ? (json.data as { name?: unknown; values?: { value?: unknown }[]; total_value?: { value?: unknown } }[]) : []) {
      const valeur = entierMeta(m.values?.[0]?.value ?? m.total_value?.value);
      if (typeof m.name === "string" && valeur !== null) lues.set(m.name, valeur);
    }
  } catch (erreur) {
    if (!(erreur instanceof ErreurMeta)) throw erreur;
  }
  return lues;
}

async function contenusDepuis(chemin: string, champs: string, date: "created_time" | "timestamp", jeton: string, depuis: Date, requeteur: Requeteur) {
  const json = await appelerMeta(chemin, { jeton, parametres: { fields: champs, limit: String(CONTENUS_MAX) } }, requeteur);
  if (!Array.isArray(json.data)) throw new ErreurMeta("PASSAGER", "Meta n'a pas rendu la liste des contenus.");
  return (json.data as Record<string, unknown>[])
    .map((c) => ({ brut: c, id: String(c.id ?? ""), publieLe: new Date(String(c[date])) }))
    .filter((c) => c.id !== "" && c.publieLe.getTime() >= depuis.getTime());
}

/** Contenus du compte Instagram parus depuis `depuis` (les stories n'y sont pas), avec leurs chiffres. */
export async function contenusInstagram(compteId: string, jeton: string, depuis: Date, requeteur: Requeteur = fetch): Promise<ContenuMeta[]> {
  const liste = await contenusDepuis(`${compteId}/media`, "id,caption,permalink,timestamp,like_count,comments_count", "timestamp", jeton, depuis, requeteur);
  const contenus: ContenuMeta[] = [];
  await enParallele(liste, 4, async ({ brut, id, publieLe }) => {
    if (typeof brut.permalink !== "string") return;
    const m = await mesuresDuContenu(id, "views,reach,saved,shares", jeton, requeteur);
    contenus.push({
      id,
      url: brut.permalink,
      texte: typeof brut.caption === "string" ? brut.caption : "",
      publieLe,
      vues: m.get("views") ?? null,
      portee: m.get("reach") ?? null,
      jaime: entierMeta(brut.like_count),
      commentaires: entierMeta(brut.comments_count),
      partages: m.get("shares") ?? null,
      enregistrements: m.get("saved") ?? null,
    });
  });
  return contenus;
}

/** Contenus de la page Facebook parus depuis `depuis`, avec leurs chiffres. */
export async function contenusPage(pageId: string, jeton: string, depuis: Date, requeteur: Requeteur = fetch): Promise<ContenuMeta[]> {
  const liste = await contenusDepuis(
    `${pageId}/published_posts`,
    "id,message,permalink_url,created_time,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)",
    "created_time",
    jeton,
    depuis,
    requeteur,
  );
  const contenus: ContenuMeta[] = [];
  const compte = (resume: unknown) => entierMeta((resume as { summary?: { total_count?: unknown } } | undefined)?.summary?.total_count);
  await enParallele(liste, 4, async ({ brut, id, publieLe }) => {
    if (typeof brut.permalink_url !== "string") return;
    const m = await mesuresDuContenu(id, "post_media_view,post_total_media_view_unique", jeton, requeteur);
    contenus.push({
      id,
      url: brut.permalink_url,
      texte: typeof brut.message === "string" ? brut.message : "",
      publieLe,
      vues: m.get("post_media_view") ?? null,
      portee: m.get("post_total_media_view_unique") ?? null,
      jaime: compte(brut.reactions),
      commentaires: compte(brut.comments),
      // Meta n'écrit pas ce champ quand il n'y a aucun partage.
      partages: entierMeta((brut.shares as { count?: unknown } | undefined)?.count) ?? 0,
      enregistrements: null,
    });
  });
  return contenus;
}
