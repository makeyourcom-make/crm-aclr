/**
 * Musique d'un Reel Instagram ou Facebook : recherche dans le catalogue que Meta
 * ouvre aux outils de publication (« Audio API », contrat, section 22). L'écran du
 * Reel d'une page Facebook n'en propose qu'une partie, les musiques libres de droits
 * de Meta : la recherche y sert aussi, par le compte Instagram du client relié à Meta,
 * mais n'y garde que celles-là. Meta donne un extrait à écouter pour elles seules
 * (relevé du 21 décembre 2026 : « Vintage Joy » et « Christmas Piano » présentes sur
 * l'écran de la page ; « Last Christmas » et « December Lights », sans extrait, absentes).
 *
 * Lecture seule. Le catalogue peut différer de celui de l'application, et le
 * fait qu'un titre y figure ne donne pas le droit de l'utiliser pour une
 * publication commerciale.
 */
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { appelerMeta, ErreurMeta, type Requeteur } from "@planner/lib/meta/api";
import {
  ErreurConnexionMeta,
  jetonPageDuCanal,
  type ConnexionMeta,
} from "@planner/lib/meta/connexion";
import { exigerAccesMarque, type Acteur } from "@planner/lib/permissions";
import type { MusiqueTrouvee, TypeMusique } from "@planner/lib/reseaux";

const AUTRE_VOIE = "Sans musique choisie, le Reel part avec son propre son.";

function texte(valeur: unknown): string | null {
  return typeof valeur === "string" && valeur.trim() !== ""
    ? valeur.trim().slice(0, 300)
    : null;
}

function lire(brut: unknown): MusiqueTrouvee | null {
  if (typeof brut !== "object" || brut === null) return null;
  const ligne = brut as Record<string, unknown>;
  const id = String(ligne.audio_id ?? "");
  if (!/^\d{3,40}$/.test(id)) return null;
  const duree = Number(ligne.duration_in_ms);
  const extrait =
    typeof ligne.download_url === "string" ? ligne.download_url : "";
  return {
    id,
    titre: texte(ligne.title) ?? "Sans titre",
    artiste: texte(ligne.display_artist) ?? texte(ligne.ig_username),
    dureeSecondes: duree > 0 ? Math.round(duree / 1000) : null,
    extrait: extrait.startsWith("https://") ? extrait : null,
  };
}

/**
 * L'accord Meta qui sert à chercher : celui du compte, ou, pour une page Facebook,
 * celui d'un compte Instagram du même client relié par Meta.
 */
async function connexionPourChercher(canal: {
  id: string;
  marqueId: string;
  reseau: string;
}): Promise<ConnexionMeta> {
  if (canal.reseau === "INSTAGRAM") return jetonPageDuCanal(canal.id);
  const freres = await prisma.canal.findMany({
    where: {
      marqueId: canal.marqueId,
      reseau: "INSTAGRAM",
      fournisseur: "META",
      actif: true,
    },
    select: { id: true },
    orderBy: { createdAt: "asc" },
  });
  for (const id of [canal.id, ...freres.map((f) => f.id)]) {
    const connexion = await jetonPageDuCanal(id).catch(() => null);
    if (connexion?.instagram) return connexion;
  }
  throw new ErreurMetier(
    "La recherche de musique passe par un compte Instagram du client relié par la connexion officielle Meta, et ce client n'en a pas. Donne le titre exact et l'artiste : la fenêtre les cherchera dans Facebook.",
  );
}

/** Cherche une musique pour ce compte Instagram ou cette page Facebook. Sans mot cherché : les titres du moment. */
export async function chercherMusique(
  acteur: Acteur,
  demande: { canalId: string; recherche?: string; type?: TypeMusique },
  requeteur: Requeteur = fetch,
): Promise<MusiqueTrouvee[]> {
  const canal = await prisma.canal.findUnique({
    where: { id: demande.canalId },
    select: { id: true, marqueId: true, reseau: true },
  });
  if (!canal)
    throw new ErreurAcces("introuvable", "Ce compte est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  if (canal.reseau !== "INSTAGRAM" && canal.reseau !== "FACEBOOK") {
    throw new ErreurMetier(
      "La musique ne se choisit que pour un Reel Instagram ou Facebook.",
    );
  }
  try {
    const connexion = await connexionPourChercher(canal);
    if (!connexion.instagram) {
      throw new ErreurMetier(
        `Ce canal n'est pas relié à un compte Instagram par la connexion officielle. ${AUTRE_VOIE}`,
      );
    }
    const recherche = demande.recherche?.trim().slice(0, 100);
    const json = await appelerMeta(
      "ig_audio",
      {
        jeton: connexion.jeton,
        parametres: {
          audio_type:
            demande.type === "SON_ORIGINAL" ? "original_sound" : "music",
          user_id: connexion.instagram.id,
          ...(recherche ? { search_query: recherche } : {}),
        },
      },
      requeteur,
    );
    const lignes = Array.isArray(json.audio) ? json.audio : [];
    const trouvees = lignes.flatMap((ligne) => lire(ligne) ?? []);
    return (
      canal.reseau === "FACEBOOK"
        ? trouvees.filter((musique) => musique.extrait !== null)
        : trouvees
    ).slice(0, 30);
  } catch (erreur) {
    if (erreur instanceof ErreurConnexionMeta) {
      throw new ErreurMetier(
        `La recherche de musique passe par la connexion officielle Meta. ${erreur.message} ${AUTRE_VOIE}`,
      );
    }
    if (erreur instanceof ErreurMeta) {
      throw new ErreurMetier(
        erreur.code === "PASSAGER" || erreur.code === "LIMITE"
          ? "Meta ne répond pas pour l'instant. Relance la recherche dans quelques minutes."
          : `Meta refuse la recherche de musique pour ce compte${erreur.motif ? ` (message de Meta : ${erreur.motif})` : ""}. ${AUTRE_VOIE}`,
      );
    }
    throw erreur;
  }
}
