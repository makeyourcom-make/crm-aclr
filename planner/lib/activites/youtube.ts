/**
 * Suivi des commentaires YouTube (contrat, section 52) : relevés et réponses par
 * l'API YouTube, depuis le serveur, avec l'accord Google de la chaîne. Répondre
 * demande la portée `youtube.force-ssl`, accordée à la reconnexion de la chaîne.
 * YouTube ne permet pas d'aimer un commentaire par l'API, ni de lister les abonnés.
 */
import type { CommentaireMeta } from "@planner/lib/activites/meta";
import type { Requeteur } from "@planner/lib/google/oauth";
import { ErreurYoutube } from "@planner/lib/youtube/api";

const API = "https://www.googleapis.com/youtube/v3";
const DELAI_MS = 15_000;
const FILS_MAX = 100;

type Brut = Record<string, unknown>;

async function appeler(requeteur: Requeteur, adresse: string, init: RequestInit): Promise<Brut> {
  let reponse: Response;
  try {
    reponse = await requeteur(adresse, { ...init, signal: AbortSignal.timeout(DELAI_MS) });
  } catch {
    throw new ErreurYoutube("PASSAGER", "YouTube ne répond pas pour l'instant.");
  }
  const json = (await reponse.json().catch(() => null)) as Brut | null;
  if (!reponse.ok || !json) {
    const motif = ((json?.error as { errors?: { reason?: string }[] } | undefined)?.errors?.[0]?.reason ?? `HTTP ${reponse.status}`) as string;
    if (reponse.status === 403 && motif === "insufficientPermissions") {
      throw new ErreurYoutube("REFUS", "Redonne l'accord Google de cette chaîne (« Reconnecter ») pour gérer ses commentaires.", motif);
    }
    throw new ErreurYoutube(reponse.status >= 500 || reponse.status === 429 ? "PASSAGER" : "REFUS", "YouTube a refusé la demande.", motif);
  }
  return json;
}

const texte = (v: unknown) => (typeof v === "string" ? v : "");

const COMMENTAIRES_FERMES = "commentsDisabled";
const VIDEOS_MAX = 25;

function adresseFils(cle: "allThreadsRelatedToChannelId" | "videoId", valeur: string, max: number): string {
  const adresse = new URL(`${API}/commentThreads`);
  adresse.searchParams.set("part", "snippet,replies");
  adresse.searchParams.set(cle, valeur);
  adresse.searchParams.set("order", "time");
  adresse.searchParams.set("maxResults", String(max));
  adresse.searchParams.set("textFormat", "plainText");
  return adresse.toString();
}

const fermes = (e: unknown) => e instanceof ErreurYoutube && e.code === "REFUS" && e.motif === COMMENTAIRES_FERMES;

/**
 * Une vidéo aux commentaires fermés fait refuser toute la chaîne : on lit alors vidéo par vidéo (les
 * dernières mises en ligne), en sautant celles qui sont fermées.
 */
async function filsVideoParVideo(jeton: string, chaineId: string, requeteur: Requeteur): Promise<Brut[]> {
  const init = { headers: { authorization: `Bearer ${jeton}` } };
  const chaine = await appeler(requeteur, `${API}/channels?part=contentDetails&id=${encodeURIComponent(chaineId)}`, init);
  const envois = texte(((((chaine.items as Brut[] | undefined)?.[0]?.contentDetails ?? {}) as Brut).relatedPlaylists as Brut | undefined)?.uploads);
  if (!envois) return [];
  const liste = await appeler(requeteur, `${API}/playlistItems?part=contentDetails&maxResults=${VIDEOS_MAX}&playlistId=${encodeURIComponent(envois)}`, init);
  const videos = (Array.isArray(liste.items) ? (liste.items as Brut[]) : []).map((i) => texte((i.contentDetails as Brut | undefined)?.videoId)).filter(Boolean);
  const fils: Brut[] = [];
  for (const videoId of videos) {
    try {
      const json = await appeler(requeteur, adresseFils("videoId", videoId, 20), init);
      if (Array.isArray(json.items)) fils.push(...(json.items as Brut[]));
    } catch (erreur) {
      if (!fermes(erreur)) throw erreur;
    }
  }
  return fils;
}

/** Les commentaires récents des vidéos de la chaîne (pas ceux de la chaîne elle-même). */
export async function commentairesChaine(jeton: string, chaineId: string, depuis: Date, requeteur: Requeteur = fetch): Promise<CommentaireMeta[]> {
  let fils: Brut[];
  try {
    const json = await appeler(requeteur, adresseFils("allThreadsRelatedToChannelId", chaineId, FILS_MAX), { headers: { authorization: `Bearer ${jeton}` } });
    fils = Array.isArray(json.items) ? (json.items as Brut[]) : [];
  } catch (erreur) {
    if (!fermes(erreur)) throw erreur;
    fils = await filsVideoParVideo(jeton, chaineId, requeteur);
  }
  const commentaires: CommentaireMeta[] = [];
  for (const fil of fils) {
    const premier = ((fil.snippet as Brut | undefined)?.topLevelComment ?? {}) as Brut;
    const s = (premier.snippet ?? {}) as Brut;
    const auteurId = texte((s.authorChannelId as Brut | undefined)?.value);
    if (!premier.id || auteurId === chaineId) continue;
    if (new Date(texte(s.publishedAt)).getTime() < depuis.getTime()) continue;
    const reponses = Array.isArray((fil.replies as Brut | undefined)?.comments) ? ((fil.replies as Brut).comments as Brut[]) : [];
    const videoId = texte(s.videoId);
    commentaires.push({
      id: String(premier.id),
      auteur: texte(s.authorDisplayName).replace(/^@/, "") || "Quelqu'un",
      auteurUrl: texte(s.authorChannelUrl) || null,
      texte: texte(s.textOriginal) || texte(s.textDisplay),
      publication: videoId ? `https://www.youtube.com/watch?v=${videoId}&lc=${String(premier.id)}` : null,
      dejaRepondu: reponses.some((r) => texte((((r.snippet ?? {}) as Brut).authorChannelId as Brut | undefined)?.value) === chaineId),
    });
  }
  return commentaires;
}

/** Répond à un commentaire au nom de la chaîne. */
export async function repondreYoutube(jeton: string, commentaireId: string, message: string, requeteur: Requeteur = fetch): Promise<void> {
  await appeler(requeteur, `${API}/comments?part=snippet`, {
    method: "POST",
    headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" },
    body: JSON.stringify({ snippet: { parentId: commentaireId, textOriginal: message } }),
  });
}
