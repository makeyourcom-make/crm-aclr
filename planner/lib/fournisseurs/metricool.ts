/**
 * Fournisseur METRICOOL : une publication programmée chez Metricool par cible,
 * par son API officielle (contrat, section 6).
 *
 *   POST   /v2/scheduler/posts        crée la publication (10 minutes avant l'heure)
 *   GET    /v2/scheduler/posts/{id}   relit son statut par réseau
 *   GET    /v2/scheduler/posts        retrouve une publication déjà créée (avant un nouvel essai)
 *   DELETE /v2/scheduler/posts/{id}   la retire (annulation)
 *
 * En-tête `X-Mc-Auth` (METRICOOL_TOKEN), paramètres `userId` (METRICOOL_USER_ID)
 * et `blogId` (canal.metricoolBlogId). La forme du corps est celle du flux n8n
 * déjà en service ; les valeurs des blocs par réseau sont celles que Metricool
 * documente. Ce qui ne se traduit pas est refusé avec une phrase claire, jamais
 * deviné.
 *
 * Classement des échecs : coupure réseau, délai dépassé, 429 et 5xx sont
 * passagers (le moteur réessaie) ; les autres 4xx sont définitifs. Avant tout
 * nouvel essai, on regarde si la publication n'a pas déjà été créée : un
 * premier envoi resté sans réponse a pu aboutir, et un doublon en ligne est
 * pire qu'un retard.
 *
 * Mode « brouillon » : `draft: true`. Le brouillon créé est l'état final de la
 * cible, qui passe « à publier à la main » avec une note claire.
 *
 * `fetch` est injectable : les tests n'appellent jamais la vraie API.
 */
import type { Reseau } from "@myc/planner-prisma";

import { formatDansFuseau } from "@planner/lib/dates";
import {
  CODE_A_VERIFIER,
  ErreurFournisseur,
  type ContexteCible,
  type FournisseurPublication,
  type ResultatPublication,
  type ResultatVerification,
} from "@planner/lib/fournisseurs/types";
import { RESEAUX } from "@planner/lib/reseaux";

const BASE_URL = "https://app.metricool.com/api";
/** Délai maximal d'une requête. Le moteur compte dessus pour tenir dans la durée de la route. */
const DELAI_MAX_MS = 15_000;
/** La cible est remise à Metricool dix minutes avant l'heure prévue. */
export const DELAI_PREPARATION_METRICOOL_MINUTES = 10;
/** Fenêtre de recherche d'une publication déjà créée, autour de la date transmise. */
const FENETRE_RECHERCHE_MINUTES = 90;

export interface OptionsMetricool {
  /** Remplace `fetch` (tests). */
  fetch?: typeof fetch;
  /** Lecture du jeton ; défaut : METRICOOL_TOKEN. */
  token?: () => string | undefined;
  /** Lecture de l'identifiant de compte ; défaut : METRICOOL_USER_ID. */
  userId?: () => string | undefined;
  baseUrl?: string;
  /** Délai maximal d'une requête, en millisecondes. */
  delaiMaxMs?: number;
}

// ───────────────────────── Correspondances ─────────────────────────

/** Nom du réseau chez Metricool. Le site web n'en a pas : Metricool ne le publie pas. */
const NOM_RESEAU: Partial<Record<Reseau, string>> = {
  FACEBOOK: "facebook",
  INSTAGRAM: "instagram",
  LINKEDIN: "linkedin",
  TIKTOK: "tiktok",
  YOUTUBE: "youtube",
  GBP: "gmb",
};

const CONFIDENTIALITE_TIKTOK = {
  TOUT_LE_MONDE: "PUBLIC_TO_EVERYONE",
  ABONNES: "FOLLOWER_OF_CREATOR",
  AMIS: "MUTUAL_FOLLOW_FRIENDS",
  MOI_UNIQUEMENT: "SELF_ONLY",
} as const;

const VISIBILITE_YOUTUBE = {
  PUBLIQUE: "public",
  NON_REPERTORIEE: "unlisted",
  PRIVEE: "private",
} as const;

/** Catégories YouTube : identifiant officiel → nom attendu par Metricool. */
const CATEGORIE_YOUTUBE: Record<string, string> = {
  "1": "FILM_ANIMATION",
  "2": "AUTOS_VEHICLES",
  "10": "MUSIC",
  "15": "PETS_ANIMALS",
  "17": "SPORTS",
  "19": "TRAVEL_EVENTS",
  "20": "GAMING",
  "22": "PEOPLE_BLOGS",
  "23": "COMEDY",
  "24": "ENTERTAINMENT",
  "25": "NEWS_POLITICS",
  "26": "HOWTO_STYLE",
  "27": "EDUCATION",
  "28": "SCIENCE_TECHNOLOGY",
  "29": "NONPROFITS_ACTIVISM",
};

function refus(code: string, messageClair: string, detail?: string): ErreurFournisseur {
  return new ErreurFournisseur({ code, definitive: true, messageClair, detail });
}

function passager(code: string, messageClair: string, detail?: string): ErreurFournisseur {
  return new ErreurFournisseur({ code, definitive: false, messageClair, detail });
}

const CORRIGER =
  "Duplique la publication pour la corriger, ou passe ce canal en publication à la main.";

// ───────────────────────── Médias ─────────────────────────

/** Vrai si Metricool, depuis Internet, ne pourra pas télécharger ce fichier. */
export function estAdresseHorsLigne(adresse: string): boolean {
  let url: URL;
  try {
    url = new URL(adresse);
  } catch {
    return true;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return true;
  const hote = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (hote === "localhost" || hote === "0.0.0.0" || hote === "::1" || hote === "::") return true;
  if (/\.(localhost|local|test|invalid|example|internal|lan|home)$/.test(hote)) return true;
  // Adresses IPv4 de boucle locale, privées ou de lien local.
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hote);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  // Adresses IPv6 locales (fc00::/7, fe80::/10).
  if (hote.includes(":")) return /^(fc|fd|fe8|fe9|fea|feb)/.test(hote);
  // Un nom sans point (« serveur ») n'existe que sur un réseau interne.
  return !hote.includes(".");
}

function exigerMediasEnLigne(ctx: ContexteCible): void {
  const horsLigne = ctx.medias.filter((m) => estAdresseHorsLigne(m.url));
  if (horsLigne.length === 0) return;
  const noms = horsLigne.map((m) => `« ${m.nom} »`).join(", ");
  throw refus(
    "MEDIA_HORS_LIGNE",
    `Les médias doivent être en ligne pour que Metricool puisse les récupérer, et ${
      horsLigne.length > 1 ? `${noms} ne le sont pas` : `${noms} ne l'est pas`
    } (fichier resté sur un ordinateur ou un réseau interne). Remets ${
      horsLigne.length > 1 ? "ces fichiers" : "ce fichier"
    } dans la médiathèque depuis l'application en ligne, puis duplique la publication.`,
  );
}

// ───────────────────────── Corps de la requête ─────────────────────────

/** Date transmise : l'heure prévue, ou dans deux minutes si elle est déjà là (validation tardive, nouvel essai). */
export function dateDePublication(ctx: ContexteCible): Date {
  const prevue = ctx.publication.dateProgrammee;
  if (prevue.getTime() > ctx.maintenant.getTime() + 60_000) return prevue;
  const plusTard = ctx.maintenant.getTime() + 2 * 60_000;
  return new Date(Math.ceil(plusTard / 60_000) * 60_000);
}

function heureMurale(date: Date, fuseau: string): string {
  return formatDansFuseau(date, fuseau, "yyyy-MM-dd'T'HH:mm:ss");
}

/** Bloc propre au réseau (format et options). Refuse ce qui ne se traduit pas. */
function blocDuReseau(ctx: ContexteCible): Record<string, unknown> {
  const { format, options, titre } = ctx.cible;
  const reseau = ctx.canal.reseau;
  const nonPrisEnCharge = () =>
    refus(
      "FORMAT_NON_PRIS_EN_CHARGE",
      `Metricool ne sait pas publier ce format ${RESEAUX[reseau].sur}. ${CORRIGER}`,
      `format ${format} sur ${reseau}`,
    );

  switch (reseau) {
    case "FACEBOOK": {
      if (format === "PUBLICATION") return { facebookData: { type: "POST" } };
      if (format === "REEL") return { facebookData: { type: "REEL" } };
      if (format === "STORY") return { facebookData: { type: "STORY" } };
      throw nonPrisEnCharge();
    }

    case "INSTAGRAM": {
      // Un carrousel est une publication à plusieurs médias.
      if (format === "PUBLICATION" || format === "CARROUSEL") {
        return { instagramData: { type: "POST" } };
      }
      if (format === "REEL") {
        return {
          instagramData: {
            type: "REEL",
            showReelOnFeed: options.instagram?.partagerDansLeFil ?? true,
          },
        };
      }
      if (format === "STORY") return { instagramData: { type: "STORY" } };
      throw nonPrisEnCharge();
    }

    case "LINKEDIN": {
      if (format === "PUBLICATION") return {};
      if (format === "DOCUMENT") {
        const document = ctx.medias[0];
        const nom = (document?.nom ?? ctx.publication.nom).replace(/\.[a-z0-9]{2,5}$/i, "").trim();
        return { linkedinData: { documentTitle: nom || ctx.publication.nom } };
      }
      throw nonPrisEnCharge();
    }

    case "TIKTOK": {
      if (format !== "VIDEO" && format !== "CARROUSEL") throw nonPrisEnCharge();
      const o = options.tiktok ?? {};
      if (!o.confidentialite) {
        throw refus(
          "OPTION_MANQUANTE",
          "TikTok demande de choisir qui peut voir la publication, et ce choix n'a pas été fait. Duplique la publication, choisis la confidentialité, puis programme-la à nouveau.",
        );
      }
      if (o.contenuCommercial && !o.promotionPropreMarque && !o.partenariatRemunere) {
        throw refus(
          "OPTION_MANQUANTE",
          "Cette publication TikTok est déclarée comme contenu commercial, sans préciser si elle fait la promotion de la marque ou d'un partenaire. Duplique la publication et précise-le.",
        );
      }
      return {
        tiktokData: {
          privacyOption: CONFIDENTIALITE_TIKTOK[o.confidentialite],
          disableComment: o.commentaires === false,
          disableDuet: o.duo === false,
          disableStitch: o.collage === false,
          commercialContentOwnBrand: Boolean(o.contenuCommercial && o.promotionPropreMarque),
          commercialContentThirdParty: Boolean(o.contenuCommercial && o.partenariatRemunere),
          isAigc: o.contenuGenereParIa === true,
        },
      };
    }

    case "YOUTUBE": {
      if (format !== "VIDEO" && format !== "SHORT") throw nonPrisEnCharge();
      const o = options.youtube ?? {};
      const titreVideo = (titre ?? "").trim();
      if (!titreVideo) {
        throw refus(
          "OPTION_MANQUANTE",
          "YouTube demande un titre, et cette vidéo n'en a pas. Duplique la publication et donne-lui un titre.",
        );
      }
      if (o.visibilite === undefined || o.publicEnfants === undefined) {
        throw refus(
          "OPTION_MANQUANTE",
          "YouTube demande de choisir la visibilité de la vidéo et de dire si elle s'adresse aux enfants. Duplique la publication et fais ces deux choix.",
        );
      }
      const categorie = o.categorie ? CATEGORIE_YOUTUBE[o.categorie] : undefined;
      if (o.categorie && !categorie) {
        throw refus(
          "OPTION_NON_PRISE_EN_CHARGE",
          "La catégorie YouTube choisie n'est pas connue de Metricool. Duplique la publication et choisis-en une autre.",
          `catégorie ${o.categorie}`,
        );
      }
      return {
        youtubeData: {
          title: titreVideo,
          type: format === "SHORT" ? "short" : "video",
          privacy: VISIBILITE_YOUTUBE[o.visibilite],
          madeForKids: o.publicEnfants,
          ...(categorie ? { category: categorie } : {}),
        },
      };
    }

    case "GBP": {
      if (format !== "GBP_ACTUALITE") {
        throw refus(
          "FORMAT_NON_PRIS_EN_CHARGE",
          "Metricool ne publie sur la fiche Google que des actualités : il ne sait créer ni événement ni offre. Publie celle-ci à la main sur la fiche, ou duplique-la en actualité.",
          `format ${format}`,
        );
      }
      if (options.gbp?.bouton) {
        throw refus(
          "OPTION_NON_PRISE_EN_CHARGE",
          "Metricool ne sait pas ajouter de bouton d'action à une actualité de fiche Google. Duplique la publication sans le bouton, ou publie-la à la main sur la fiche.",
        );
      }
      if (ctx.medias.some((m) => m.type !== "IMAGE")) {
        throw refus(
          "FORMAT_NON_PRIS_EN_CHARGE",
          "Une actualité de fiche Google envoyée par Metricool n'accepte que des images. Duplique la publication avec une image, ou publie-la à la main sur la fiche.",
        );
      }
      return { gmbData: { type: "publication" } };
    }

    default:
      throw refus(
        "RESEAU_NON_PRIS_EN_CHARGE",
        `Metricool ne publie pas ${RESEAUX[reseau].sur}. Passe ce canal en publication à la main.`,
      );
  }
}

export interface RequeteMetricool {
  blogId: string;
  /** Nom du réseau chez Metricool. */
  reseau: string;
  /** Date réellement transmise. */
  date: Date;
  corps: Record<string, unknown>;
}

/**
 * Construit la requête de création à partir de la cible. Lève une
 * `ErreurFournisseur` définitive si quelque chose manque ou ne se traduit pas ;
 * aucun appel réseau n'est fait ici.
 */
export function construireRequete(ctx: ContexteCible): RequeteMetricool {
  const reseau = NOM_RESEAU[ctx.canal.reseau];
  if (!reseau) {
    throw refus(
      "RESEAU_NON_PRIS_EN_CHARGE",
      `Metricool ne publie pas ${RESEAUX[ctx.canal.reseau].sur}. Passe ce canal en publication à la main.`,
    );
  }
  const blogId = (ctx.canal.metricoolBlogId ?? "").trim();
  if (!/^\d+$/.test(blogId)) {
    throw refus(
      "CANAL_NON_RELIE",
      `Le canal « ${ctx.canal.libelle} » n'est relié à aucune marque Metricool. Ouvre la fiche du client, indique la marque Metricool de ce canal, puis relance l'envoi.`,
    );
  }
  exigerMediasEnLigne(ctx);
  const bloc = blocDuReseau(ctx);

  const date = dateDePublication(ctx);
  const brouillon = ctx.mode === "brouillon";
  const premierCommentaire = (ctx.publication.premierCommentaire ?? "").trim();
  const corps: Record<string, unknown> = {
    publicationDate: {
      dateTime: heureMurale(date, ctx.publication.fuseau),
      timezone: ctx.publication.fuseau,
    },
    text: ctx.textePublie ? ctx.texte : "",
    providers: [{ network: reseau }],
    draft: brouillon,
    // Un brouillon ne part jamais tout seul, même si quelqu'un le programme par erreur.
    autoPublish: !brouillon,
    shortener: false,
    saveExternalMediaFiles: ctx.medias.length > 0,
    ...(ctx.medias.length > 0 ? { media: ctx.medias.map((m) => m.url) } : {}),
    ...(premierCommentaire && RESEAUX[ctx.canal.reseau].premierCommentaire
      ? { firstCommentText: premierCommentaire }
      : {}),
    ...bloc,
  };
  return { blogId, reseau, date, corps };
}

// ───────────────────────── Messages ─────────────────────────

/**
 * Traduit le message d'un réseau (souvent en anglais, souvent technique) en
 * une phrase sur laquelle une personne non technique peut agir.
 */
export function traduireMessageReseau(reseau: Reseau, brut: string | null | undefined): string {
  const sujet = RESEAUX[reseau].sujet;
  const de = RESEAUX[reseau].de;
  const m = (brut ?? "").toLowerCase();

  if (/token|session|authori[sz]|permission|reconnect|expired|log ?in|oauth|credential|not connected|disconnected/.test(m)) {
    return `La connexion entre Metricool et le compte ${de} n'est plus valable. Ouvre Metricool, reconnecte ce compte, puis relance l'envoi.`;
  }
  if (/duplicate|already (been )?(posted|published)|identical/.test(m)) {
    return `${sujet} a refusé cette publication parce qu'un contenu identique vient d'y être publié. Vérifie sur le réseau avant de relancer.`;
  }
  if (/rate|too many|quota|limit reached|daily limit|spam/.test(m)) {
    return `${sujet} limite le nombre de publications de ce compte pour le moment. Relance l'envoi un peu plus tard.`;
  }
  if (/caption|character|text is too long|too long text|hashtag|mention/.test(m)) {
    return `${sujet} a refusé le texte (trop long, ou trop de hashtags ou de mentions). Duplique la publication, raccourcis le texte, puis programme-la à nouveau.`;
  }
  if (/aspect|ratio|resolution|dimension|too small|too large|file size|codec|unsupported|duration|media|image|video|photo|jpe?g|png|mp4|download/.test(m)) {
    return `${sujet} a refusé le média (format, dimensions, poids ou durée). Duplique la publication avec un fichier conforme, puis programme-la à nouveau.`;
  }
  if (/in the past|publication ?date|invalid date|date is/.test(m)) {
    return `${sujet} a refusé la date de publication. Relance l'envoi : il partira tout de suite.`;
  }
  return `${sujet} a refusé la publication sans donner de raison exploitable. Ouvre Metricool pour lire le détail, corrige ce qui doit l'être, puis relance l'envoi.`;
}

function extraireMessage(json: unknown, texte: string): string {
  if (json && typeof json === "object") {
    const o = json as Record<string, unknown>;
    for (const cle of ["message", "error", "detail", "description", "errorMessage"]) {
      const v = o[cle];
      if (typeof v === "string" && v.trim()) return v.trim().slice(0, 500);
    }
  }
  return texte.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500);
}

// ───────────────────────── Fournisseur ─────────────────────────

interface Reponse {
  statut: number;
  json: unknown;
  texte: string;
}

interface PublicationDistante {
  id?: unknown;
  text?: unknown;
  draft?: unknown;
  providers?: unknown;
}

function lirePublication(json: unknown): PublicationDistante | null {
  if (!json || typeof json !== "object") return null;
  const data = (json as { data?: unknown }).data;
  const source = data && typeof data === "object" && !Array.isArray(data) ? data : json;
  return source as PublicationDistante;
}

function lireIdentifiant(publication: PublicationDistante | null): string | null {
  const id = publication?.id;
  if (typeof id === "number" && Number.isFinite(id)) return String(id);
  if (typeof id === "string" && /^\d+$/.test(id)) return id;
  return null;
}

interface StatutReseau {
  network: string;
  status: string;
  publicUrl: string | null;
  detailedStatus: string | null;
}

function lireStatuts(publication: PublicationDistante | null): StatutReseau[] {
  if (!publication || !Array.isArray(publication.providers)) return [];
  return publication.providers.flatMap((p): StatutReseau[] => {
    if (!p || typeof p !== "object") return [];
    const o = p as Record<string, unknown>;
    if (typeof o.network !== "string") return [];
    return [
      {
        network: o.network.toLowerCase(),
        status: typeof o.status === "string" ? o.status.toUpperCase() : "",
        publicUrl: typeof o.publicUrl === "string" && /^https?:\/\//.test(o.publicUrl) ? o.publicUrl : null,
        detailedStatus: typeof o.detailedStatus === "string" ? o.detailedStatus : null,
      },
    ];
  });
}

function memeTexte(a: unknown, b: string): boolean {
  const norme = (t: string) => t.replace(/\r\n/g, "\n").trim();
  return typeof a === "string" && norme(a) === norme(b);
}

export function creerFournisseurMetricool(options: OptionsMetricool = {}): FournisseurPublication {
  const lireToken = options.token ?? (() => process.env.PLANNER_METRICOOL_TOKEN);
  const lireUserId = options.userId ?? (() => process.env.PLANNER_METRICOOL_USER_ID);
  const base = (options.baseUrl ?? BASE_URL).replace(/\/+$/, "");
  const delaiMaxMs = options.delaiMaxMs ?? DELAI_MAX_MS;

  function identifiants(): { token: string; userId: string } {
    const token = (lireToken() ?? "").trim();
    const userId = (lireUserId() ?? "").trim();
    if (!token || !userId) {
      throw refus(
        "NON_CONFIGURE",
        "Metricool n'est pas encore branché : il manque son jeton d'accès ou l'identifiant du compte dans la configuration du serveur. Une fois ajoutés par l'administrateur, relance l'envoi.",
      );
    }
    return { token, userId };
  }

  async function appeler(
    methode: "GET" | "POST" | "DELETE",
    chemin: string,
    blogId: string,
    plus: { requete?: Record<string, string>; corps?: unknown } = {},
  ): Promise<Reponse> {
    const { token, userId } = identifiants();
    const url = new URL(`${base}${chemin}`);
    url.searchParams.set("userId", userId);
    url.searchParams.set("blogId", blogId);
    for (const [cle, valeur] of Object.entries(plus.requete ?? {})) url.searchParams.set(cle, valeur);

    const appel = options.fetch ?? fetch;
    let reponse: Response;
    try {
      reponse = await appel(url, {
        method: methode,
        headers: {
          "X-Mc-Auth": token,
          Accept: "application/json",
          ...(plus.corps !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: plus.corps !== undefined ? JSON.stringify(plus.corps) : undefined,
        signal: AbortSignal.timeout(delaiMaxMs),
        cache: "no-store",
      });
    } catch (erreur) {
      const nom = erreur instanceof Error ? erreur.name : "";
      const delaiDepasse = nom === "TimeoutError" || nom === "AbortError";
      throw passager(
        delaiDepasse ? "DELAI_DEPASSE" : "RESEAU_INJOIGNABLE",
        delaiDepasse
          ? "Metricool n'a pas répondu à temps. Un nouvel essai aura lieu tout seul dans quelques minutes."
          : "Metricool est injoignable pour le moment. Un nouvel essai aura lieu tout seul dans quelques minutes.",
        nom || "erreur réseau",
      );
    }

    let texte = "";
    try {
      texte = await reponse.text();
    } catch {
      // Réponse coupée : on garde le code, le corps reste vide.
    }
    let json: unknown = null;
    try {
      json = texte ? JSON.parse(texte) : null;
    } catch {
      // Corps non JSON (page d'erreur) : `texte` suffit.
    }
    return { statut: reponse.status, json, texte };
  }

  /** Transforme une réponse en échec en `ErreurFournisseur` ; ne fait rien pour un 2xx. */
  function exigerSucces(reponse: Reponse, reseau: Reseau): void {
    const { statut } = reponse;
    if (statut >= 200 && statut < 300) return;
    // Si la réponse recopie le jeton, il ne doit finir ni dans un message ni dans l'historique.
    const jeton = (lireToken() ?? "").trim();
    const recu = extraireMessage(reponse.json, reponse.texte);
    const brut = jeton.length >= 4 ? recu.split(jeton).join("(masqué)") : recu;
    const detail = `réponse ${statut}${brut ? ` : ${brut}` : ""}`;
    if (statut === 429) {
      throw passager(
        "TROP_DE_DEMANDES",
        "Metricool reçoit trop de demandes en ce moment. Un nouvel essai aura lieu tout seul dans quelques minutes.",
        detail,
      );
    }
    if (statut >= 500 || statut === 408) {
      throw passager(
        "PANNE_FOURNISSEUR",
        "Metricool rencontre une panne passagère. Un nouvel essai aura lieu tout seul dans quelques minutes.",
        detail,
      );
    }
    if (statut === 401 || statut === 403) {
      throw refus(
        "ACCES_REFUSE",
        "Metricool a refusé l'accès : son jeton n'est plus valable, ou ce compte n'a pas le droit de publier pour cette marque. L'administrateur doit vérifier le jeton Metricool, puis relancer l'envoi.",
        detail,
      );
    }
    if (statut === 404) {
      throw refus(
        "INTROUVABLE",
        "Metricool ne trouve pas la marque reliée à ce canal. Vérifie la marque Metricool indiquée sur la fiche du client, puis relance l'envoi.",
        detail,
      );
    }
    throw refus("REFUSE", traduireMessageReseau(reseau, brut), detail);
  }

  /**
   * Avant un nouvel essai : la publication a-t-elle déjà été créée par un
   * envoi resté sans réponse ? Même réseau, même texte, même nature (brouillon
   * ou non), autour de la même date.
   */
  async function retrouver(ctx: ContexteCible, requete: RequeteMetricool): Promise<string | null> {
    const fenetre = FENETRE_RECHERCHE_MINUTES * 60_000;
    let reponse: Reponse;
    try {
      reponse = await appeler("GET", "/v2/scheduler/posts", requete.blogId, {
        requete: {
          start: heureMurale(new Date(requete.date.getTime() - fenetre), ctx.publication.fuseau),
          end: heureMurale(new Date(requete.date.getTime() + fenetre), ctx.publication.fuseau),
          timezone: ctx.publication.fuseau,
        },
      });
      exigerSucces(reponse, ctx.canal.reseau);
    } catch (erreur) {
      if (erreur instanceof ErreurFournisseur && !erreur.definitive) throw erreur;
      // On ne sait pas si le premier envoi a abouti, et on ne peut pas le vérifier : on s'arrête.
      throw refus(
        CODE_A_VERIFIER,
        "Un premier envoi vers Metricool est resté sans réponse, et il n'a pas été possible de vérifier s'il avait abouti. Regarde dans Metricool si cette publication y figure déjà : si oui, laisse-la partir et marque-la comme traitée ; sinon, relance l'envoi.",
        erreur instanceof ErreurFournisseur ? (erreur.detail ?? erreur.code) : "vérification impossible",
      );
    }
    const liste = (reponse.json as { data?: unknown } | null)?.data;
    if (!Array.isArray(liste)) return null;
    for (const element of liste) {
      const publication = element as PublicationDistante;
      const id = lireIdentifiant(publication);
      if (!id) continue;
      if (Boolean(publication.draft) !== (ctx.mode === "brouillon")) continue;
      if (!memeTexte(publication.text, String(requete.corps.text ?? ""))) continue;
      if (!lireStatuts(publication).some((s) => s.network === requete.reseau)) continue;
      return id;
    }
    return null;
  }

  function resultatDeCreation(
    ctx: ContexteCible,
    requete: RequeteMetricool,
    idExterne: string,
    retrouvee: boolean,
  ): ResultatPublication {
    if (ctx.mode === "brouillon") {
      return {
        statut: "A_PUBLIER_MANUELLEMENT",
        idExterne,
        codeNote: "BROUILLON_METRICOOL",
        note: "Mode brouillon : la publication a été déposée en brouillon dans Metricool et rien n'est parti sur le réseau. Pour la mettre en ligne, programme-la depuis Metricool, puis marque-la ici comme publiée.",
      };
    }
    return {
      statut: "ENVOYE",
      idExterne,
      verifierApres: new Date(requete.date.getTime() + 60_000),
      ...(retrouvee
        ? { note: "La publication existait déjà chez Metricool : elle n'a pas été créée une seconde fois." }
        : {}),
    };
  }

  return {
    id: "METRICOOL",
    nom: "Metricool",
    delaiPreparationMinutes: DELAI_PREPARATION_METRICOOL_MINUTES,
    reseaux: ["FACEBOOK", "INSTAGRAM", "LINKEDIN", "TIKTOK", "YOUTUBE", "GBP"],

    async etat() {
      const token = (lireToken() ?? "").trim();
      const userId = (lireUserId() ?? "").trim();
      if (!token && !userId) {
        return {
          pret: false,
          raison:
            "Il manque le jeton d'accès Metricool et l'identifiant du compte Metricool. Ajoute-les dans la configuration du serveur (METRICOOL_TOKEN et METRICOOL_USER_ID).",
        };
      }
      if (!token) {
        return {
          pret: false,
          raison:
            "Il manque le jeton d'accès Metricool. Ajoute-le dans la configuration du serveur (METRICOOL_TOKEN).",
        };
      }
      if (!userId) {
        return {
          pret: false,
          raison:
            "Il manque l'identifiant du compte Metricool. Ajoute-le dans la configuration du serveur (METRICOOL_USER_ID).",
        };
      }
      return { pret: true };
    },

    async publier(ctx: ContexteCible): Promise<ResultatPublication> {
      if (ctx.mode === "simulation") {
        // Garde-fou : le registre n'envoie jamais ici en simulation. Si cela arrivait, rien ne sort.
        throw refus(
          "MODE_SIMULATION",
          "Le mode simulation est actif : rien n'est envoyé à Metricool. Relance l'envoi une fois le mode réel activé.",
        );
      }
      // Tout ce qui peut être refusé sans appeler Metricool l'est d'abord.
      const requete = construireRequete(ctx);
      identifiants();

      if (ctx.cible.tentative > 1) {
        const dejaLa = await retrouver(ctx, requete);
        if (dejaLa) return resultatDeCreation(ctx, requete, dejaLa, true);
      }

      const reponse = await appeler("POST", "/v2/scheduler/posts", requete.blogId, {
        corps: requete.corps,
      });
      exigerSucces(reponse, ctx.canal.reseau);
      const idExterne = lireIdentifiant(lirePublication(reponse.json));
      if (!idExterne) {
        throw refus(
          CODE_A_VERIFIER,
          "Metricool a accepté la publication sans en donner la référence : impossible de la suivre d'ici. Regarde dans Metricool si elle y figure avant de relancer, pour éviter un doublon.",
          "réponse sans identifiant",
        );
      }
      return resultatDeCreation(ctx, requete, idExterne, false);
    },

    async verifier(ctx: ContexteCible): Promise<ResultatVerification> {
      const idExterne = ctx.cible.idExterne;
      const blogId = (ctx.canal.metricoolBlogId ?? "").trim();
      const reseau = NOM_RESEAU[ctx.canal.reseau];
      if (!idExterne || !blogId || !reseau) return { statut: "EN_ATTENTE" };

      const reponse = await appeler("GET", `/v2/scheduler/posts/${encodeURIComponent(idExterne)}`, blogId);
      if (reponse.statut === 404) {
        return {
          statut: "ERREUR",
          code: "SUPPRIMEE_CHEZ_FOURNISSEUR",
          messageClair:
            "Cette publication n'existe plus chez Metricool : elle y a été supprimée avant de partir. Si elle doit quand même être publiée, relance l'envoi.",
        };
      }
      exigerSucces(reponse, ctx.canal.reseau);

      const statuts = lireStatuts(lirePublication(reponse.json));
      const etat = statuts.find((s) => s.network === reseau) ?? (statuts.length === 1 ? statuts[0] : undefined);
      if (!etat) return { statut: "EN_ATTENTE" };
      switch (etat.status) {
        case "PUBLISHED":
          return { statut: "PUBLIE", urlPublique: etat.publicUrl };
        case "ERROR":
          return {
            statut: "ERREUR",
            code: "REFUS_RESEAU",
            messageClair: traduireMessageReseau(ctx.canal.reseau, etat.detailedStatus),
            detail: etat.detailedStatus ?? undefined,
          };
        case "DRAFT":
          return {
            statut: "ERREUR",
            code: "BROUILLON_DISTANT",
            messageClair:
              "Cette publication a été remise en brouillon dans Metricool : elle ne partira pas toute seule. Programme-la depuis Metricool, ou supprime-la là-bas puis relance l'envoi ici.",
          };
        default:
          // PENDING, PUBLISHING, AWAITING_CONFIRMATION ou valeur inconnue : on redemandera.
          return { statut: "EN_ATTENTE" };
      }
    },

    async annuler(ctx: ContexteCible): Promise<void> {
      const idExterne = ctx.cible.idExterne;
      const blogId = (ctx.canal.metricoolBlogId ?? "").trim();
      if (!idExterne || !blogId) return;
      const reponse = await appeler("DELETE", `/v2/scheduler/posts/${encodeURIComponent(idExterne)}`, blogId);
      // Déjà supprimée là-bas : le but est atteint.
      if (reponse.statut === 404) return;
      exigerSucces(reponse, ctx.canal.reseau);
    },
  };
}

/** Fournisseur Metricool de l'application (jeton et compte lus dans l'environnement au moment de l'appel). */
export const fournisseurMetricool: FournisseurPublication = creerFournisseurMetricool();
