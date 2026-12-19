/**
 * Appels au service officiel de YouTube (YouTube Data API v3) — contrat, section 15.
 *
 * Fichier sans accès à la base : chaque fonction fait un appel et dit ce que
 * YouTube a répondu. L'envoi d'une vidéo suit le protocole « reprenable » de
 * Google : on ouvre un envoi (YouTube rend une adresse de reprise), puis on
 * pousse le fichier par morceaux ; la vidéo n'existe qu'au dernier morceau.
 *
 * Tous les appels passent par un `requeteur` remplaçable : les tests
 * n'appellent jamais YouTube.
 */
import type { Requeteur } from "@planner/lib/google/oauth";

const API = "https://www.googleapis.com/youtube/v3";
const ENVOI =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable";
const ENVOI_MINIATURE =
  "https://www.googleapis.com/upload/youtube/v3/thumbnails/set?uploadType=media";
const DELAI_COURT_MS = 15_000;
const DELAI_MORCEAU_MS = 60_000;

/** Un morceau fait toujours un multiple de 256 Kio, sauf le dernier (règle de YouTube). */
export const PAS_YOUTUBE = 256 * 1024;

export type CodeErreurYoutube =
  /** Panne passagère : réessayer plus tard. */
  | "PASSAGER"
  /** Le jeton d'accès n'est plus accepté : en redemander un. */
  | "ACCES_REFUSE"
  /** Quota du jour épuisé. */
  | "QUOTA"
  /** YouTube refuse cette demande telle quelle. */
  | "REFUS";

export class ErreurYoutube extends Error {
  readonly code: CodeErreurYoutube;
  /** Motif donné par YouTube (ex. `uploadLimitExceeded`). Jamais de jeton. */
  readonly motif: string | null;

  constructor(code: CodeErreurYoutube, message: string, motif?: string | null) {
    super(message);
    this.name = "ErreurYoutube";
    this.code = code;
    this.motif = motif ?? null;
  }
}

async function appeler(
  requeteur: Requeteur,
  adresse: string,
  init: RequestInit,
  delai = DELAI_COURT_MS,
): Promise<Response> {
  try {
    // 308 est la réponse normale d'un envoi en cours : elle ne doit pas être suivie comme une redirection.
    return await requeteur(adresse, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(delai),
    });
  } catch {
    throw new ErreurYoutube(
      "PASSAGER",
      "YouTube ne répond pas pour l'instant.",
    );
  }
}

async function erreurDe(reponse: Response): Promise<ErreurYoutube> {
  const json = (await reponse.json().catch(() => null)) as {
    error?: { message?: string; errors?: { reason?: string }[] };
  } | null;
  const motif = json?.error?.errors?.[0]?.reason ?? null;
  const detail = motif ?? `HTTP ${reponse.status}`;
  if (reponse.status === 401)
    return new ErreurYoutube(
      "ACCES_REFUSE",
      "YouTube n'accepte plus le jeton d'accès.",
      detail,
    );
  if (
    motif === "quotaExceeded" ||
    motif === "dailyLimitExceeded" ||
    motif === "rateLimitExceeded" ||
    motif === "userRateLimitExceeded"
  ) {
    return new ErreurYoutube(
      "QUOTA",
      "Le quota YouTube du jour est épuisé.",
      detail,
    );
  }
  if (reponse.status >= 500 || reponse.status === 429)
    return new ErreurYoutube(
      "PASSAGER",
      "YouTube ne répond pas pour l'instant.",
      detail,
    );
  return new ErreurYoutube("REFUS", "YouTube a refusé la demande.", detail);
}

// ───────────────────────── Chaîne ─────────────────────────

export interface ChaineYoutube {
  id: string;
  titre: string;
  /** Adresse publique de la chaîne. */
  adresse: string;
}

/** La chaîne pour laquelle l'accord a été donné ; null si le compte Google n'a pas de chaîne. */
export async function chaineAutorisee(
  jetonAcces: string,
  requeteur: Requeteur = fetch,
): Promise<ChaineYoutube | null> {
  const reponse = await appeler(
    requeteur,
    `${API}/channels?part=snippet&mine=true`,
    {
      headers: { authorization: `Bearer ${jetonAcces}` },
    },
  );
  if (!reponse.ok) throw await erreurDe(reponse);
  const json = (await reponse.json()) as {
    items?: { id?: string; snippet?: { title?: string; customUrl?: string } }[];
  };
  const chaine = json.items?.[0];
  if (!chaine?.id) return null;
  const poignee = chaine.snippet?.customUrl?.trim();
  return {
    id: chaine.id,
    titre: chaine.snippet?.title?.trim() || chaine.id,
    adresse: poignee
      ? `https://www.youtube.com/${poignee.startsWith("@") ? poignee : `@${poignee}`}`
      : `https://www.youtube.com/channel/${chaine.id}`,
  };
}

// ───────────────────────── Envoi d'une vidéo ─────────────────────────

export interface FicheVideo {
  titre: string;
  description: string;
  categorie: string;
  visibilite: "public" | "unlisted" | "private";
  pourEnfants: boolean;
  motsCles?: readonly string[];
  /** Déclaration « contenu modifié ou synthétique ». */
  contenuSynthetique?: boolean;
  /** Déclaration « promotion rémunérée » : rien n'est déclaré quand elle est absente. */
  promotionRemuneree?: boolean;
  /** Langue du titre, de la description et de la piste son (code de langue). */
  langue?: string;
  /** Jour du tournage, au format 2026-12-07. */
  dateEnregistrement?: string;
  licence?: "youtube" | "creativeCommon";
  /** false : pas d'intégration sur un autre site. */
  integration?: boolean;
  /** false : les abonnés ne sont pas prévenus. */
  notifierAbonnes?: boolean;
}

/** Ouvre un envoi : YouTube rend l'adresse de reprise. Rien n'existe encore sur la chaîne. */
export async function ouvrirEnvoi(
  jetonAcces: string,
  fiche: FicheVideo,
  fichier: { taille: number; mime: string },
  requeteur: Requeteur = fetch,
): Promise<string> {
  // Chaque partie présente dans le corps doit être nommée dans `part`.
  const parties = ["snippet", "status"];
  if (fiche.dateEnregistrement) parties.push("recordingDetails");
  if (fiche.promotionRemuneree !== undefined)
    parties.push("paidProductPlacementDetails");
  const adresseEnvoi = `${ENVOI}&part=${parties.join(",")}${fiche.notifierAbonnes === false ? "&notifySubscribers=false" : ""}`;
  const reponse = await appeler(requeteur, adresseEnvoi, {
    method: "POST",
    headers: {
      authorization: `Bearer ${jetonAcces}`,
      "content-type": "application/json; charset=UTF-8",
      "x-upload-content-length": String(fichier.taille),
      "x-upload-content-type": fichier.mime,
    },
    body: JSON.stringify({
      snippet: {
        title: fiche.titre,
        description: fiche.description,
        categoryId: fiche.categorie,
        ...(fiche.motsCles?.length ? { tags: fiche.motsCles } : {}),
        ...(fiche.langue
          ? {
              defaultLanguage: fiche.langue,
              defaultAudioLanguage: fiche.langue,
            }
          : {}),
      },
      status: {
        privacyStatus: fiche.visibilite,
        selfDeclaredMadeForKids: fiche.pourEnfants,
        ...(fiche.contenuSynthetique ? { containsSyntheticMedia: true } : {}),
        ...(fiche.licence ? { license: fiche.licence } : {}),
        ...(fiche.integration === false ? { embeddable: false } : {}),
      },
      ...(fiche.dateEnregistrement
        ? {
            recordingDetails: {
              recordingDate: `${fiche.dateEnregistrement}T00:00:00.000Z`,
            },
          }
        : {}),
      ...(fiche.promotionRemuneree !== undefined
        ? {
            paidProductPlacementDetails: {
              hasPaidProductPlacement: fiche.promotionRemuneree,
            },
          }
        : {}),
    }),
  });
  if (!reponse.ok) throw await erreurDe(reponse);
  const adresse = reponse.headers.get("location");
  if (!adresse || !adresse.startsWith("https://"))
    throw new ErreurYoutube(
      "PASSAGER",
      "YouTube n'a pas rendu d'adresse d'envoi.",
    );
  return adresse;
}

export type EtatEnvoi =
  /** YouTube attend la suite à partir de cet octet. */
  | { type: "en_cours"; envoyes: number }
  /** Le dernier morceau est arrivé : la vidéo existe. */
  | { type: "termine"; videoId: string }
  /** YouTube a abandonné cet envoi (adresse expirée ou annulée) : rien n'a été créé. */
  | { type: "perdu" };

async function lireEtat(reponse: Response): Promise<EtatEnvoi> {
  if (reponse.status === 308) {
    const plage = reponse.headers.get("range")?.match(/bytes=0-(\d+)/);
    return { type: "en_cours", envoyes: plage ? Number(plage[1]) + 1 : 0 };
  }
  if (reponse.status === 200 || reponse.status === 201) {
    const json = (await reponse.json().catch(() => null)) as {
      id?: string;
    } | null;
    if (json?.id) return { type: "termine", videoId: json.id };
    throw new ErreurYoutube(
      "PASSAGER",
      "YouTube a répondu sans identifiant de vidéo.",
    );
  }
  if (
    reponse.status === 404 ||
    reponse.status === 410 ||
    reponse.status === 499
  )
    return { type: "perdu" };
  throw await erreurDe(reponse);
}

/** Demande à YouTube où en est un envoi (sans rien envoyer). */
export async function etatEnvoi(
  jetonAcces: string,
  adresseReprise: string,
  taille: number,
  requeteur: Requeteur = fetch,
): Promise<EtatEnvoi> {
  const reponse = await appeler(requeteur, adresseReprise, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${jetonAcces}`,
      "content-length": "0",
      "content-range": `bytes */${taille}`,
    },
  });
  return lireEtat(reponse);
}

/** Envoie les octets `debut` à `debut + donnees.length - 1`. */
export async function envoyerMorceau(
  jetonAcces: string,
  adresseReprise: string,
  morceau: { donnees: Uint8Array; debut: number; taille: number; mime: string },
  requeteur: Requeteur = fetch,
): Promise<EtatEnvoi> {
  const fin = morceau.debut + morceau.donnees.length - 1;
  const reponse = await appeler(
    requeteur,
    adresseReprise,
    {
      method: "PUT",
      headers: {
        authorization: `Bearer ${jetonAcces}`,
        "content-type": morceau.mime,
        "content-range": `bytes ${morceau.debut}-${fin}/${morceau.taille}`,
      },
      body: morceau.donnees as unknown as BodyInit,
    },
    DELAI_MORCEAU_MS,
  );
  return lireEtat(reponse);
}

/** Abandonne un envoi en cours. Ne lève jamais : un abandon manqué ne crée rien. */
export async function abandonnerEnvoi(
  jetonAcces: string,
  adresseReprise: string,
  requeteur: Requeteur = fetch,
): Promise<void> {
  try {
    await requeteur(adresseReprise, {
      method: "DELETE",
      headers: { authorization: `Bearer ${jetonAcces}`, "content-length": "0" },
      redirect: "manual",
      signal: AbortSignal.timeout(DELAI_COURT_MS),
    });
  } catch {
    // Un envoi jamais terminé ne devient jamais une vidéo.
  }
}

// ───────────────────────── État d'une vidéo ─────────────────────────

export interface EtatVideo {
  /** uploaded | processed | rejected | failed | deleted */
  traitement: string;
  /** public | unlisted | private */
  visibilite: string;
  /** Motif de refus ou d'échec donné par YouTube. */
  motif: string | null;
}

/** L'état d'une vidéo de la chaîne ; null si YouTube ne la connaît pas (ou plus). */
export async function etatVideo(
  jetonAcces: string,
  videoId: string,
  requeteur: Requeteur = fetch,
): Promise<EtatVideo | null> {
  const reponse = await appeler(
    requeteur,
    `${API}/videos?part=status&id=${encodeURIComponent(videoId)}`,
    {
      headers: { authorization: `Bearer ${jetonAcces}` },
    },
  );
  if (!reponse.ok) throw await erreurDe(reponse);
  const json = (await reponse.json()) as {
    items?: {
      status?: {
        uploadStatus?: string;
        privacyStatus?: string;
        rejectionReason?: string;
        failureReason?: string;
      };
    }[];
  };
  const statut = json.items?.[0]?.status;
  if (!statut) return null;
  return {
    traitement: statut.uploadStatus ?? "",
    visibilite: statut.privacyStatus ?? "",
    motif: statut.rejectionReason ?? statut.failureReason ?? null,
  };
}

/** Pose la miniature d'une vidéo de la chaîne. Recommencer remplace la précédente. */
export async function poserMiniature(
  jetonAcces: string,
  videoId: string,
  image: { donnees: Uint8Array; mime: string },
  requeteur: Requeteur = fetch,
): Promise<void> {
  const reponse = await appeler(
    requeteur,
    `${ENVOI_MINIATURE}&videoId=${encodeURIComponent(videoId)}`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${jetonAcces}`,
        "content-type": image.mime,
      },
      body: image.donnees as unknown as BodyInit,
    },
    DELAI_MORCEAU_MS,
  );
  if (!reponse.ok) throw await erreurDe(reponse);
}

// ───────────────────────── Chiffres de la chaîne (statistiques) ─────────────────────────

export interface ChiffresChaine {
  /** null si la chaîne cache son nombre d'abonnés. */
  abonnes: number | null;
  vuesTotales: number | null;
  videos: number | null;
  /** Liste des vidéos mises en ligne par la chaîne (pour lire les vidéos récentes). */
  listeEnvois: string | null;
}

function entier(valeur: unknown): number | null {
  const n =
    typeof valeur === "string" || typeof valeur === "number"
      ? Number(valeur)
      : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/** Abonnés, vues et nombre de vidéos de la chaîne de l'accord ; null si le compte n'a pas de chaîne. */
export async function chiffresChaine(
  jetonAcces: string,
  requeteur: Requeteur = fetch,
): Promise<ChiffresChaine | null> {
  const reponse = await appeler(
    requeteur,
    `${API}/channels?part=statistics,contentDetails&mine=true`,
    {
      headers: { authorization: `Bearer ${jetonAcces}` },
    },
  );
  if (!reponse.ok) throw await erreurDe(reponse);
  const json = (await reponse.json()) as {
    items?: {
      statistics?: {
        subscriberCount?: string;
        hiddenSubscriberCount?: boolean;
        viewCount?: string;
        videoCount?: string;
      };
      contentDetails?: { relatedPlaylists?: { uploads?: string } };
    }[];
  };
  const chaine = json.items?.[0];
  if (!chaine) return null;
  const s = chaine.statistics ?? {};
  return {
    abonnes: s.hiddenSubscriberCount ? null : entier(s.subscriberCount),
    vuesTotales: entier(s.viewCount),
    videos: entier(s.videoCount),
    listeEnvois: chaine.contentDetails?.relatedPlaylists?.uploads ?? null,
  };
}

/**
 * J'aime + commentaires des vidéos mises en ligne depuis `depuis` (50 vidéos les plus
 * récentes au plus). Deux appels : la liste des envois, puis les chiffres des vidéos.
 */
export async function interactionsVideosRecentes(
  jetonAcces: string,
  listeEnvois: string,
  depuis: Date,
  requeteur: Requeteur = fetch,
): Promise<number> {
  const entetes = { authorization: `Bearer ${jetonAcces}` };
  const liste = await appeler(
    requeteur,
    `${API}/playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(listeEnvois)}`,
    { headers: entetes },
  );
  if (!liste.ok) throw await erreurDe(liste);
  const elements =
    (
      (await liste.json()) as {
        items?: {
          contentDetails?: { videoId?: string; videoPublishedAt?: string };
        }[];
      }
    ).items ?? [];
  const ids = elements
    .filter((e) => {
      const date = e.contentDetails?.videoPublishedAt
        ? new Date(e.contentDetails.videoPublishedAt)
        : null;
      return (
        Boolean(e.contentDetails?.videoId) &&
        date !== null &&
        date.getTime() >= depuis.getTime()
      );
    })
    .map((e) => e.contentDetails!.videoId!);
  if (ids.length === 0) return 0;

  const videos = await appeler(
    requeteur,
    `${API}/videos?part=statistics&id=${ids.map(encodeURIComponent).join(",")}`,
    { headers: entetes },
  );
  if (!videos.ok) throw await erreurDe(videos);
  const fiches =
    (
      (await videos.json()) as {
        items?: {
          statistics?: { likeCount?: string; commentCount?: string };
        }[];
      }
    ).items ?? [];
  return fiches.reduce(
    (total, v) =>
      total +
      (entier(v.statistics?.likeCount) ?? 0) +
      (entier(v.statistics?.commentCount) ?? 0),
    0,
  );
}

// ───────────────────────── Vues par jour (contrat, section 19) ─────────────────────────

const API_ANALYSE = "https://youtubeanalytics.googleapis.com/v2/reports";

/**
 * Vues de la chaîne jour par jour, du jour `debut` au jour `fin` (AAAA-MM-JJ),
 * par YouTube Analytics. Les deux ou trois derniers jours manquent souvent :
 * YouTube met ce temps à les compter. Demande que « YouTube Analytics API » soit
 * activée dans le projet Google du Planner.
 */
export async function vuesParJour(
  jetonAcces: string,
  debut: string,
  fin: string,
  requeteur: Requeteur = fetch,
): Promise<Map<string, number>> {
  const adresse = `${API_ANALYSE}?ids=${encodeURIComponent("channel==MINE")}&startDate=${debut}&endDate=${fin}&dimensions=day&sort=day&metrics=views`;
  const reponse = await appeler(requeteur, adresse, {
    headers: { authorization: `Bearer ${jetonAcces}` },
  });
  if (!reponse.ok) throw await erreurDe(reponse);
  const json = (await reponse.json()) as { rows?: unknown[][] };
  const parJour = new Map<string, number>();
  for (const ligne of json.rows ?? []) {
    const jour =
      typeof ligne[0] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ligne[0])
        ? ligne[0]
        : null;
    const vues = entier(ligne[1]);
    if (jour && vues !== null) parJour.set(jour, vues);
  }
  return parJour;
}

/** Dates des vidéos mises en ligne depuis `depuis` (50 plus récentes au plus). */
export async function datesVideos(
  jetonAcces: string,
  listeEnvois: string,
  depuis: Date,
  requeteur: Requeteur = fetch,
): Promise<{ dates: Date[]; complet: boolean }> {
  const reponse = await appeler(
    requeteur,
    `${API}/playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(listeEnvois)}`,
    { headers: { authorization: `Bearer ${jetonAcces}` } },
  );
  if (!reponse.ok) throw await erreurDe(reponse);
  const json = (await reponse.json()) as {
    items?: { contentDetails?: { videoPublishedAt?: string } }[];
    nextPageToken?: string;
  };
  const toutes = (json.items ?? [])
    .map((e) => new Date(e.contentDetails?.videoPublishedAt ?? ""))
    .filter((d) => !Number.isNaN(d.getTime()));
  const dates = toutes.filter((d) => d.getTime() >= depuis.getTime());
  return { dates, complet: !json.nextPageToken || dates.length < toutes.length };
}

/** Vidéos mises en ligne depuis `depuis` (50 plus récentes au plus), avec leurs chiffres (contrat, section 41). */
export async function contenusChaine(jetonAcces: string, listeEnvois: string, depuis: Date, requeteur: Requeteur = fetch) {
  const entetes = { authorization: `Bearer ${jetonAcces}` };
  const liste = await appeler(
    requeteur,
    `${API}/playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(listeEnvois)}`,
    { headers: entetes },
  );
  if (!liste.ok) throw await erreurDe(liste);
  const envois = ((await liste.json()) as { items?: { contentDetails?: { videoId?: string; videoPublishedAt?: string } }[] }).items ?? [];
  const ids = envois
    .filter((e) => new Date(e.contentDetails?.videoPublishedAt ?? "").getTime() >= depuis.getTime())
    .map((e) => e.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return [];
  const videos = await appeler(requeteur, `${API}/videos?part=snippet,statistics&id=${ids.map(encodeURIComponent).join(",")}`, { headers: entetes });
  if (!videos.ok) throw await erreurDe(videos);
  const fiches =
    (
      (await videos.json()) as {
        items?: {
          id?: string;
          snippet?: { title?: string; publishedAt?: string };
          statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
        }[];
      }
    ).items ?? [];
  return fiches.flatMap((v) => {
    const publieLe = new Date(v.snippet?.publishedAt ?? "");
    if (!v.id || Number.isNaN(publieLe.getTime())) return [];
    return [
      {
        url: `https://www.youtube.com/watch?v=${v.id}`,
        texte: v.snippet?.title ?? "",
        publieLe,
        vues: entier(v.statistics?.viewCount),
        portee: null,
        jaime: entier(v.statistics?.likeCount),
        commentaires: entier(v.statistics?.commentCount),
        partages: null,
        enregistrements: null,
      },
    ];
  });
}
