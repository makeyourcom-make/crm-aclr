/**
 * Envoi de fichiers vers la médiathèque (équipe uniquement, stockage local).
 *
 * Le navigateur découpe chaque fichier en morceaux de 8 Mo au plus et les
 * envoie l'un après l'autre : une requête qui traverse le proxy de Next est
 * recopiée en mémoire et tronquée au-delà de 10 Mo (`proxyClientMaxBodySize`).
 * Le corps de chaque requête est écrit sur le disque au fil de l'eau
 * (lib/medias/envoi.ts) : une vidéo lourde n'est jamais gardée en mémoire.
 *
 * POST   corps = octets du morceau (ou de l'image d'aperçu d'une vidéo)
 *        en-têtes : X-Envoi-Id, X-Envoi-Marque, X-Envoi-Total, X-Envoi-Debut,
 *        X-Envoi-Nom (encodé), X-Envoi-Largeur, X-Envoi-Hauteur, X-Envoi-Duree,
 *        et X-Envoi-Partie: vignette pour l'image d'aperçu.
 *        Réponse : { ok: true, termine: false, recu } tant qu'il manque des
 *        morceaux, puis { ok: true, termine: true, media } (une MediaVue).
 * DELETE annule un envoi : efface ce qui a été reçu.
 *
 * En cas de refus : { ok: false, erreur } en français, et `recu` quand le
 * navigateur doit reprendre à un autre endroit.
 *
 * Les en-têtes « X-Envoi-… » ne peuvent pas être posés par un formulaire
 * d'un autre site : avec le cookie de session limité au site, cela ferme la
 * porte aux envois déclenchés depuis ailleurs.
 */
import { ErreurAcces, ErreurMetier, messageErreur } from "@planner/lib/erreurs";
import {
  abandonnerEnvoi,
  ErreurEnvoi,
  recevoirMorceau,
  recevoirVignette,
  type DescriptionEnvoi,
} from "@planner/lib/medias/envoi";
import { estEquipe } from "@planner/lib/permissions";
import { mediaVersVue } from "@planner/lib/publications/requetes";
import { acteurPourEcriture, messageSansSession, type ActeurConnecte } from "@planner/lib/session";
import { modeStockage } from "@planner/lib/stockage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Un morceau de 8 Mo sur une connexion lente peut prendre du temps. */
export const maxDuration = 300;

type Refus = { ok: false; erreur: string; recu?: number };

function refuser(erreur: string, statut: number, recu?: number): Response {
  const corps: Refus = recu === undefined ? { ok: false, erreur } : { ok: false, erreur, recu };
  return Response.json(corps, { status: statut });
}

/** Traduit une erreur en réponse : message français, jamais de détail technique. */
function reponseErreur(erreur: unknown): Response {
  if (erreur instanceof ErreurEnvoi) return refuser(erreur.message, erreur.statut, erreur.recu);
  if (erreur instanceof ErreurAcces) return refuser(erreur.message, erreur.motif === "interdit" ? 403 : 404);
  if (erreur instanceof ErreurMetier) return refuser(erreur.message, 422);
  console.error("[televersement]", erreur);
  return refuser(messageErreur(erreur), 500);
}

async function exigerEquipeOuRefus(): Promise<ActeurConnecte | Response> {
  // Jamais pendant un aperçu « Voir comme » : il est en lecture seule.
  const acteur = await acteurPourEcriture();
  if (!acteur) return refuser(await messageSansSession(), 401);
  if (!estEquipe(acteur)) return refuser("Cette action est réservée à l'équipe.", 403);
  if (modeStockage() !== "local") {
    return refuser("L'envoi de fichiers passe par un autre chemin sur ce serveur. Recharge la page, puis réessaie.", 400);
  }
  return acteur;
}

function nombre(valeur: string | null): number {
  return valeur !== null && /^\d{1,15}$/.test(valeur) ? Number(valeur) : Number.NaN;
}

function mesure(valeur: string | null): number | null {
  if (valeur === null || valeur.trim() === "") return null;
  const n = Number(valeur);
  return Number.isFinite(n) ? n : null;
}

function nomDecode(valeur: string | null): string {
  if (!valeur) return "";
  try {
    return decodeURIComponent(valeur);
  } catch {
    return valeur;
  }
}

function description(requete: Request): DescriptionEnvoi {
  const enTetes = requete.headers;
  return {
    envoiId: enTetes.get("x-envoi-id") ?? "",
    marqueId: (enTetes.get("x-envoi-marque") ?? "").trim(),
    total: nombre(enTetes.get("x-envoi-total")),
  };
}

/** Corps de la requête, bloc par bloc, sans jamais le charger en entier. */
async function* blocs(corps: ReadableStream<Uint8Array> | null): AsyncGenerator<Uint8Array> {
  if (!corps) return;
  const lecteur = corps.getReader();
  try {
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) return;
      if (value && value.byteLength > 0) yield value;
    }
  } finally {
    lecteur.releaseLock();
  }
}

export async function POST(requete: Request): Promise<Response> {
  const acteur = await exigerEquipeOuRefus();
  if (acteur instanceof Response) return acteur;

  const enTetes = requete.headers;
  const envoi = description(requete);
  try {
    if (enTetes.get("x-envoi-partie") === "vignette") {
      await recevoirVignette(acteur, envoi, blocs(requete.body));
      return Response.json({ ok: true, termine: false, recu: 0 });
    }

    const resultat = await recevoirMorceau(
      acteur,
      {
        ...envoi,
        debut: nombre(enTetes.get("x-envoi-debut")),
        nom: nomDecode(enTetes.get("x-envoi-nom")),
        largeur: mesure(enTetes.get("x-envoi-largeur")),
        hauteur: mesure(enTetes.get("x-envoi-hauteur")),
        dureeSecondes: mesure(enTetes.get("x-envoi-duree")),
      },
      blocs(requete.body),
    );
    if (!resultat.termine) return Response.json({ ok: true, termine: false, recu: resultat.recu });
    // Seule la vue traverse vers le navigateur (jamais la ligne Prisma).
    return Response.json({ ok: true, termine: true, media: mediaVersVue(resultat.media) }, { status: 201 });
  } catch (erreur) {
    return reponseErreur(erreur);
  }
}

export async function DELETE(requete: Request): Promise<Response> {
  const acteur = await exigerEquipeOuRefus();
  if (acteur instanceof Response) return acteur;
  try {
    await abandonnerEnvoi(acteur, description(requete));
    return Response.json({ ok: true });
  } catch (erreur) {
    return reponseErreur(erreur);
  }
}
