/**
 * Suivi des commentaires par Meta (contrat, section 51) : un compte Instagram ou
 * une page Facebook publiés par Meta, sans fenêtre connectée, ont leurs
 * commentaires relevés et leurs réponses envoyées par la Graph API, depuis le
 * serveur. Pas d'abonnés : Meta ne les liste pas.
 *
 * Instagram ne permet pas d'aimer un commentaire par l'API : un « J'aime »
 * demandé y est simplement retiré, sans incident.
 */
import { appelerMeta, type Requeteur } from "@planner/lib/meta/api";

/** Ce que le passage relève, en jours. */
export const JOURS_RELEVES_META = 30;
/** Contenus regardés à chaque passage, au plus. */
const CONTENUS_MAX = 25;
const COMMENTAIRES_PAR_CONTENU = 50;

export interface CommentaireMeta {
  id: string;
  auteur: string;
  auteurUrl: string | null;
  texte: string;
  /** Adresse du contenu commenté. */
  publication: string | null;
  /** Le compte a déjà répondu sous ce commentaire. */
  dejaRepondu: boolean;
}

type Brut = Record<string, unknown>;

function liste(json: Brut): Brut[] {
  return Array.isArray(json.data) ? (json.data as Brut[]) : [];
}

function texte(valeur: unknown): string {
  return typeof valeur === "string" ? valeur : "";
}

/** Les commentaires des contenus récents d'un compte Instagram (pas les siens). */
export async function commentairesInstagram(
  compte: { id: string; nom: string },
  jeton: string,
  depuis: Date,
  requeteur: Requeteur = fetch,
): Promise<CommentaireMeta[]> {
  const contenus = liste(
    await appelerMeta(`${compte.id}/media`, { jeton, parametres: { fields: "id,permalink,timestamp,comments_count", limit: String(CONTENUS_MAX) } }, requeteur),
  ).filter((c) => new Date(texte(c.timestamp)).getTime() >= depuis.getTime() && Number(c.comments_count ?? 0) > 0);
  const commentaires: CommentaireMeta[] = [];
  for (const contenu of contenus) {
    const json = await appelerMeta(
      `${texte(contenu.id)}/comments`,
      { jeton, parametres: { fields: "id,text,username,timestamp,replies{username}", limit: String(COMMENTAIRES_PAR_CONTENU) } },
      requeteur,
    );
    for (const c of liste(json)) {
      const auteur = texte(c.username);
      if (!c.id || !auteur || auteur.toLowerCase() === compte.nom.toLowerCase()) continue;
      const reponses = liste((c.replies as Brut | undefined) ?? {});
      commentaires.push({
        id: String(c.id),
        auteur,
        auteurUrl: `https://www.instagram.com/${auteur}/`,
        texte: texte(c.text),
        publication: texte(contenu.permalink) || null,
        dejaRepondu: reponses.some((r) => texte(r.username).toLowerCase() === compte.nom.toLowerCase()),
      });
    }
  }
  return commentaires;
}

/** Les commentaires des publications récentes d'une page Facebook (pas ceux de la page). */
export async function commentairesPage(pageId: string, jeton: string, depuis: Date, requeteur: Requeteur = fetch): Promise<CommentaireMeta[]> {
  const posts = liste(
    await appelerMeta(
      `${pageId}/published_posts`,
      { jeton, parametres: { fields: "id,permalink_url,created_time,comments.summary(true).limit(0)", limit: String(CONTENUS_MAX) } },
      requeteur,
    ),
  ).filter((p) => {
    const total = Number((p.comments as { summary?: { total_count?: unknown } } | undefined)?.summary?.total_count ?? 0);
    return new Date(texte(p.created_time)).getTime() >= depuis.getTime() && total > 0;
  });
  const commentaires: CommentaireMeta[] = [];
  for (const post of posts) {
    const json = await appelerMeta(
      `${texte(post.id)}/comments`,
      { jeton, parametres: { fields: "id,message,from{id,name},comments{from{id}}", filter: "toplevel", limit: String(COMMENTAIRES_PAR_CONTENU) } },
      requeteur,
    );
    for (const c of liste(json)) {
      const de = (c.from ?? {}) as Brut;
      if (!c.id || texte(de.id) === pageId) continue;
      const reponses = liste((c.comments as Brut | undefined) ?? {});
      commentaires.push({
        id: String(c.id),
        // Sans l'autorisation de lire les personnes, Meta tait le nom : le commentaire reste lisible.
        auteur: texte(de.name) || "Quelqu'un",
        auteurUrl: null,
        texte: texte(c.message),
        publication: texte(post.permalink_url) || null,
        dejaRepondu: reponses.some((r) => texte(((r.from ?? {}) as Brut).id) === pageId),
      });
    }
  }
  return commentaires;
}

/** Recommandations regardées à chaque passage, au plus (les plus récentes). */
const RECOMMANDATIONS_MAX = 50;

/**
 * Les recommandations (avis) d'une page Facebook, section 63. On y répond sous leur
 * publication (`open_graph_story`) : c'est elle qui sert d'identifiant ; une
 * recommandation sans publication (privée) n'est pas relevée.
 */
export async function recommandationsPage(pageId: string, jeton: string, requeteur: Requeteur = fetch): Promise<CommentaireMeta[]> {
  const json = await appelerMeta(
    `${pageId}/ratings`,
    { jeton, parametres: { fields: "created_time,recommendation_type,review_text,reviewer{id,name},open_graph_story{id,comments{from{id}}}", limit: String(RECOMMANDATIONS_MAX) } },
    requeteur,
  );
  const sortie: CommentaireMeta[] = [];
  for (const r of liste(json)) {
    const histoire = (r.open_graph_story ?? {}) as Brut;
    if (!histoire.id) continue;
    const de = (r.reviewer ?? {}) as Brut;
    const reponses = liste((histoire.comments as Brut | undefined) ?? {});
    sortie.push({
      id: String(histoire.id),
      auteur: texte(de.name) || "Quelqu'un",
      auteurUrl: null,
      texte: texte(r.review_text),
      publication: texte(r.recommendation_type) === "negative" ? "Ne recommande pas · Facebook" : "Recommandation Facebook",
      dejaRepondu: reponses.some((x) => texte(((x.from ?? {}) as Brut).id) === pageId),
    });
  }
  return sortie;
}

/** Répond à un commentaire au nom du compte. */
export async function repondreMeta(reseau: "INSTAGRAM" | "FACEBOOK", commentaireId: string, message: string, jeton: string, requeteur: Requeteur = fetch): Promise<void> {
  await appelerMeta(
    reseau === "INSTAGRAM" ? `${commentaireId}/replies` : `${commentaireId}/comments`,
    { methode: "POST", jeton, parametres: { message } },
    requeteur,
  );
}

/** Aime un commentaire au nom de la page (Facebook seulement). */
export async function aimerMeta(commentaireId: string, jeton: string, requeteur: Requeteur = fetch): Promise<void> {
  await appelerMeta(`${commentaireId}/likes`, { methode: "POST", jeton, ecriture: false }, requeteur);
}
