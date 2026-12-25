/**
 * Fournisseur META : publication sur une page Facebook ou un compte Instagram
 * professionnel par la connexion officielle de Meta (Graph API, accord donné par
 * la personne) — contrat, section 17.
 *
 * Rien ne tourne sur un ordinateur : l'appel part du serveur du Planner, à
 * l'heure prévue. Meta vient chercher lui-même les images et la vidéo à leur
 * adresse publique (stockage en ligne).
 *
 * Facebook
 *   publier   texte seul, une image, plusieurs images : le post existe aussitôt.
 *             Une vidéo : elle est remise à Meta, qui la traite.
 *             Un Reel avec déclaration IA, lieu ou collaborateurs passe par la
 *             voie « Reels » de Meta (dépôt, puis publication).
 *   verifier  suit le traitement d'une vidéo remise, puis pose sa couverture et
 *             invite les pages collaboratrices.
 *
 * Instagram (deux temps, imposés par Meta)
 *   publier   prépare le contenu (un « conteneur », invisible), attend quelques
 *             secondes qu'il soit prêt, puis le publie. Une vidéo demande plus de
 *             temps : la cible passe « envoyée ».
 *   verifier  publie le contenu dès que Meta l'a préparé.
 *
 * Pas de second essai à l'aveugle : si Meta ne répond pas au moment précis où le
 * post est créé (ou le contenu publié), la cible passe « à vérifier » et rien
 * n'est renvoyé tout seul. Ce qui est déposé sans être montré (image d'un post à
 * plusieurs images, conteneur Instagram) se redépose sans risque.
 *
 *   mode « reel »      : le post est publié ;
 *   mode « brouillon » ou canal « à l'essai » : RIEN n'est publié. L'accord, le
 *                        compte et la lecture des médias sont vérifiés, et la
 *                        cible reste à finir à la main ;
 *   mode « simulation » : ce fournisseur n'est jamais appelé (garde-fou du registre).
 *
 * Story Facebook : une image (déposée sans être montrée, puis `/{page}/photo_stories`)
 * ou une vidéo (déposée sur `/{page}/video_stories`, puis suivie comme une vidéo).
 *
 * Pas pris en charge (lib/reseaux.ts le refuse à la saisie) : une vidéo dans un
 * carrousel Instagram.
 */
import { prisma } from "@planner/lib/db";
import { allegerImage } from "@planner/lib/medias/alleger";
import {
  CODE_A_VERIFIER,
  ErreurFournisseur,
  type ContexteCible,
  type EtatDuFournisseur,
  type FournisseurPublication,
  type MediaCible,
  type ResultatPublication,
  type ResultatVerification,
} from "@planner/lib/fournisseurs/types";
import {
  adresseDuMedia,
  adresseDuPost,
  commenter,
  compteInstagramVu,
  configMeta,
  creerConteneur,
  deposerReel,
  deposerVideoStory,
  envoyerPhoto,
  envoyerVideo,
  ErreurMeta,
  etatConteneur,
  etatVideo,
  inviterSurLeReel,
  pageVue,
  poserCouvertureVideo,
  publierAlbum,
  publierConteneur,
  publierPhotoStory,
  publierReel,
  publierTexte,
  publierVideoStory,
  reglerCommentairesInstagram,
  type Requeteur,
} from "@planner/lib/meta/api";
import { adresseComplete } from "@planner/lib/moteur/contexte";
import { imageChoisie } from "@planner/lib/fournisseurs/image-choisie";
import {
  optionsDisponibles,
  voieReelsFacebook,
  type OptionsInstagram,
} from "@planner/lib/reseaux";
import {
  ErreurConnexionMeta,
  jetonPageDuCanal,
  marquerAutorisationPerdueMeta,
  MESSAGE_AUTORISATION_PERDUE_META,
  type ConnexionMeta,
} from "@planner/lib/meta/connexion";

export const CODE_ESSAI_META = "ESSAI_META";
/** Poids maximal d'une image envoyée par son adresse à une page Facebook (documentation de Meta). */
export const POIDS_IMAGE_MAX = 4 * 1024 * 1024;
/** Poids maximal d'une image Instagram (documentation de Meta). */
export const POIDS_IMAGE_INSTAGRAM_MAX = 8 * 1024 * 1024;
/** Formats d'image que Meta accepte pour une page Facebook, par cette voie. */
const IMAGES_ACCEPTEES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/bmp",
  "image/tiff",
]);
/** Une vidéo Facebook remise à Meta est suivie sous cet identifiant. */
const PREFIXE_VIDEO = "video:";
/** Un Reel Facebook publié par la voie « Reels » est suivi sous cet identifiant. */
const PREFIXE_REEL = "reel:";
/** Une story vidéo Facebook remise à Meta est suivie sous cet identifiant. */
const PREFIXE_STORY_VIDEO = "storyvid:";
/** Poids maximal de la couverture d'une vidéo Facebook (documentation de Meta). */
export const POIDS_COUVERTURE_FACEBOOK_MAX = 10 * 1024 * 1024;
/** Un contenu Instagram en préparation est suivi sous cet identifiant. */
const PREFIXE_CONTENEUR = "ig:";
/** Temps laissé à Instagram pour préparer un contenu avant de rendre la main au moteur. */
export const ATTENTE_CONTENEUR_MS = 12_000;
const PAUSE_CONTENEUR_MS = 2_000;

// ───────────────────────── Erreurs en clair ─────────────────────────

/** Ce que veut dire un refus de Meta, d'après son code. */
function motifEnClair(erreur: ErreurMeta): string {
  switch (erreur.codeMeta) {
    case 10:
    case 200:
    case 283:
      return "ton compte Facebook n'a pas (ou plus) le droit de publier sur ce compte, ou l'accord ne le permet pas";
    case 368:
      return "Meta bloque temporairement les publications de ce compte (il estime qu'une règle n'a pas été respectée)";
    case 506:
      return "Meta refuse un texte identique à un post tout récent";
    case 324:
      return "l'image est absente ou illisible pour Meta";
    case 389:
      return "Meta n'a pas réussi à récupérer la vidéo à son adresse";
    case 382:
      return "le fichier vidéo est trop petit";
    case 36003:
      return "Instagram n'accepte pas les proportions de l'image (entre 4:5 et 1,91:1 pour le fil)";
    case 9:
    case 25:
      return "ce compte Instagram a atteint sa limite de publications par cette voie pour aujourd'hui";
    case 100:
      return `Meta n'accepte pas ce contenu tel quel${erreur.motif ? ` (message de Meta : ${erreur.motif})` : ""}`;
    default:
      return erreur.motif
        ? `message de Meta : ${erreur.motif}`
        : "Meta n'a pas donné de motif";
  }
}

/**
 * Une erreur de connexion ou de Meta devient une erreur de fournisseur, en français.
 * `creation` : l'appel en cause est celui qui rend le post visible (issue incertaine = à vérifier).
 */
async function traduire(
  erreur: unknown,
  ctx: ContexteCible,
  creation: boolean,
): Promise<ErreurFournisseur> {
  if (erreur instanceof ErreurFournisseur) return erreur;
  if (erreur instanceof ErreurConnexionMeta) {
    return new ErreurFournisseur({
      code: erreur.code,
      definitive: true,
      messageClair: `${erreur.message} Rien n'est parti.`,
    });
  }
  if (erreur instanceof ErreurMeta) {
    const detail =
      [
        erreur.codeMeta !== null ? `code ${erreur.codeMeta}` : null,
        erreur.motif,
      ]
        .filter(Boolean)
        .join(" · ") || undefined;
    if (erreur.code === "AUTORISATION_PERDUE") {
      await marquerAutorisationPerdueMeta(ctx.canal.id, ctx.maintenant);
      return new ErreurFournisseur({
        code: "AUTORISATION_PERDUE",
        definitive: true,
        messageClair: `${MESSAGE_AUTORISATION_PERDUE_META} Rien n'est parti.`,
        detail,
      });
    }
    if (erreur.code === "INCERTAIN" && creation) {
      return new ErreurFournisseur({
        code: CODE_A_VERIFIER,
        definitive: true,
        messageClair:
          "Meta n'a pas répondu au moment de créer le post : on ne sait pas s'il est parti. Regarde sur le compte. S'il y est, n'y touche plus ; sinon, relance l'envoi.",
        detail,
      });
    }
    if (erreur.code === "REFUS") {
      return new ErreurFournisseur({
        code: "REFUS_META",
        definitive: true,
        messageClair: `Meta a refusé la publication : ${motifEnClair(erreur)}. Rien n'est parti. Corrige ce point, puis relance l'envoi.`,
        detail,
      });
    }
    return new ErreurFournisseur({
      code: erreur.code === "LIMITE" ? "LIMITE_META" : "META_INDISPONIBLE",
      definitive: false,
      messageClair:
        erreur.code === "LIMITE"
          ? "Meta demande d'attendre avant une nouvelle publication. Un nouvel essai aura lieu tout seul dans quelques minutes."
          : "Meta ne répond pas pour l'instant. Un nouvel essai aura lieu tout seul dans quelques minutes.",
      detail,
    });
  }
  throw erreur;
}

// ───────────────────────── Médias ─────────────────────────

function hoteLocal(url: string): boolean {
  try {
    const hote = new URL(url).hostname;
    return (
      hote === "localhost" ||
      hote === "127.0.0.1" ||
      hote === "[::1]" ||
      hote.endsWith(".localhost")
    );
  } catch {
    return true;
  }
}

function refus(code: string, messageClair: string): ErreurFournisseur {
  return new ErreurFournisseur({ code, definitive: true, messageClair });
}

function exigerEnLigne(medias: readonly MediaCible[]): void {
  for (const media of medias) {
    if (hoteLocal(media.url)) {
      throw refus(
        "MEDIA_HORS_LIGNE",
        `Le média « ${media.nom} » n'est rangé que sur cet ordinateur : Meta ne peut pas venir le chercher. Rien n'est parti. La connexion officielle demande le Planner en ligne.`,
      );
    }
  }
}

/** Ce qu'une cible Facebook veut publier, ou une erreur claire si Meta ne sait pas le prendre par cette voie. */
function compositionFacebook(ctx: ContexteCible): {
  images: MediaCible[];
  video: MediaCible | null;
  texte: string;
} {
  const images = ctx.medias.filter((media) => media.type === "IMAGE");
  const videos = ctx.medias.filter((media) => media.type === "VIDEO");
  const autres = ctx.medias.length - images.length - videos.length;
  const texte = ctx.textePublie ? ctx.texte.trim() : "";
  if (
    autres > 0 ||
    videos.length > 1 ||
    (videos.length === 1 && images.length > 0)
  ) {
    throw refus(
      "MEDIAS_NON_PRIS",
      "Facebook prend un texte seul, une ou plusieurs images, ou une seule vidéo. Rien n'est parti. Corrige les médias de la publication, puis relance l'envoi.",
    );
  }
  if (images.length === 0 && videos.length === 0 && texte === "") {
    throw refus(
      "CONTENU_VIDE",
      "Cette publication n'a ni texte ni média pour Facebook. Rien n'est parti.",
    );
  }
  exigerEnLigne(ctx.medias);
  for (const image of images) {
    if (image.mime && !IMAGES_ACCEPTEES.has(image.mime.toLowerCase())) {
      throw refus(
        "IMAGE_NON_PRISE",
        `L'image « ${image.nom} » est dans un format que Meta n'accepte pas par cette voie (il prend JPEG, PNG, GIF, BMP et TIFF). Rien n'est parti. Remplace-la par un JPEG ou un PNG, puis relance l'envoi.`,
      );
    }
  }
  return { images, video: videos[0] ?? null, texte };
}

/** Les contenus à préparer chez Instagram pour cette cible : un seul, ou les éléments d'un carrousel. */
type PlanInstagram =
  | { type: "simple"; parametres: Record<string, string> }
  | {
      type: "carrousel";
      elements: Record<string, string>[];
      legende: string;
      ensemble: Record<string, string>;
    };

/** Place par défaut des étiquettes sur une image : en bas, réparties sur la largeur. */
function placeParDefaut(rang: number, total: number): { x: number; y: number } {
  return { x: Math.round(((rang + 1) / (total + 1)) * 100) / 100, y: 0.8 };
}

/**
 * Réglages Instagram d'une cible, traduits pour Meta. `principal` va sur le
 * contenu publié (ou sur l'ensemble d'un carrousel) ; `parMedia[i]` sur le
 * i-ème média (texte alternatif, personnes identifiées).
 */
function reglagesInstagram(
  ctx: ContexteCible,
  couvertureUrl: string | null,
): { principal: Record<string, string>; parMedia: Record<string, string>[] } {
  const disponibles = optionsDisponibles("INSTAGRAM", ctx.cible.format);
  const options: OptionsInstagram = ctx.cible.options.instagram ?? {};
  const principal: Record<string, string> = {};
  const parMedia: Record<string, string>[] = ctx.medias.map(() => ({}));

  if (
    disponibles.includes("collaborateurs") &&
    options.collaborateurs?.length
  ) {
    principal.collaborators = JSON.stringify(options.collaborateurs);
  }
  if (disponibles.includes("personnes") && options.personnes?.length) {
    const parRang = new Map<
      number,
      { username: string; x?: number; y?: number }[]
    >();
    for (const personne of options.personnes) {
      const rang = (personne.image ?? 1) - 1;
      if (rang < 0 || rang >= ctx.medias.length) continue;
      parRang.set(rang, [
        ...(parRang.get(rang) ?? []),
        { username: personne.compte, x: personne.x, y: personne.y },
      ]);
    }
    for (const [rang, etiquettes] of parRang) {
      const image = ctx.medias[rang].type === "IMAGE";
      parMedia[rang].user_tags = JSON.stringify(
        etiquettes.map((etiquette, place) => {
          if (!image) return { username: etiquette.username };
          const defaut = placeParDefaut(place, etiquettes.length);
          return {
            username: etiquette.username,
            x: etiquette.x ?? defaut.x,
            y: etiquette.y ?? defaut.y,
          };
        }),
      );
    }
  }
  if (disponibles.includes("textesAlternatifs")) {
    for (const { mediaId, texte } of options.textesAlternatifs ?? []) {
      const rang = ctx.medias.findIndex((media) => media.id === mediaId);
      if (rang >= 0 && ctx.medias[rang].type === "IMAGE")
        parMedia[rang].alt_text = texte;
    }
  }
  if (disponibles.includes("couvertureReel")) {
    if (couvertureUrl) principal.cover_url = couvertureUrl;
    else if (options.couverture?.secondes !== undefined) {
      principal.thumb_offset = String(
        Math.round(options.couverture.secondes * 1000),
      );
    }
  }
  if (disponibles.includes("musique") && options.musique) {
    const { id, volumeMusique, volumeVideo } = options.musique;
    principal.audio_configuration = JSON.stringify({
      audio_id: id,
      audio_volume: volumeMusique ?? 100,
      video_volume: volumeVideo ?? 100,
    });
  } else if (disponibles.includes("nomAudio") && options.nomAudio) {
    principal.audio_name = options.nomAudio;
  }
  // Un lieu donné par son seul nom est pour les fenêtres connectées : Meta demande l'identifiant.
  if (disponibles.includes("lieu") && options.lieu?.id)
    principal.location_id = options.lieu.id;
  if (disponibles.includes("reelAEssai") && options.essai) {
    principal.trial_params = JSON.stringify({
      graduation_strategy:
        options.essai === "AUTOMATIQUE" ? "SS_PERFORMANCE" : "MANUAL",
    });
  }
  if (disponibles.includes("declarationsInstagram")) {
    if (options.partenariatRemunere) principal.is_paid_partnership = "true";
    if (options.contenuGenereParIa) principal.is_ai_generated = "true";
  }
  return { principal, parMedia };
}

function compositionInstagram(
  ctx: ContexteCible,
  couvertureUrl: string | null = null,
): PlanInstagram {
  const reglages = reglagesInstagram(ctx, couvertureUrl);
  /** Le contenu unique porte à la fois les réglages d'ensemble et ceux de son média. */
  const seulRegle = (parametres: Record<string, string>) => ({
    ...parametres,
    ...reglages.principal,
    ...reglages.parMedia[0],
  });
  const images = ctx.medias.filter((media) => media.type === "IMAGE");
  const videos = ctx.medias.filter((media) => media.type === "VIDEO");
  if (
    images.length + videos.length !== ctx.medias.length ||
    ctx.medias.length === 0
  ) {
    throw refus(
      "MEDIAS_NON_PRIS",
      "Instagram demande au moins une image ou une vidéo, et rien d'autre. Rien n'est parti. Corrige les médias de la publication.",
    );
  }
  exigerEnLigne(ctx.medias);
  for (const image of images) {
    if (image.mime && image.mime.toLowerCase() !== "image/jpeg") {
      throw refus(
        "IMAGE_NON_PRISE",
        `L'image « ${image.nom} » n'est pas un JPEG : Instagram ne prend que ce format par la connexion officielle. Rien n'est parti. Remplace-la par un JPEG, puis relance l'envoi.`,
      );
    }
  }
  const legende = ctx.textePublie ? ctx.texte.trim() : "";
  const avecLegende = (parametres: Record<string, string>) =>
    legende ? { ...parametres, caption: legende } : parametres;
  const seul = ctx.medias[0];
  const unSeul = (format: string) => {
    if (ctx.medias.length !== 1) {
      throw refus(
        "MEDIAS_NON_PRIS",
        `Sur Instagram, ${format} prend un seul média. Rien n'est parti. Corrige les médias, ou choisis le format Carrousel.`,
      );
    }
  };

  switch (ctx.cible.format) {
    case "PUBLICATION":
      unSeul("une publication");
      return {
        type: "simple",
        // Instagram n'a plus de « vidéo du fil » : une vidéo part en reel, montré aussi dans le fil.
        parametres: seulRegle(
          avecLegende(
            seul.type === "IMAGE"
              ? { image_url: seul.url }
              : {
                  media_type: "REELS",
                  video_url: seul.url,
                  share_to_feed: "true",
                },
          ),
        ),
      };
    case "REEL":
      unSeul("un reel");
      if (seul.type !== "VIDEO")
        throw refus(
          "MEDIAS_NON_PRIS",
          "Un reel Instagram demande une vidéo. Rien n'est parti.",
        );
      return {
        type: "simple",
        parametres: seulRegle(
          avecLegende({
            media_type: "REELS",
            video_url: seul.url,
            share_to_feed:
              ctx.cible.options.instagram?.partagerDansLeFil === false
                ? "false"
                : "true",
          }),
        ),
      };
    case "STORY":
      unSeul("une story");
      return {
        type: "simple",
        parametres: {
          media_type: "STORIES",
          ...(seul.type === "IMAGE"
            ? { image_url: seul.url }
            : { video_url: seul.url }),
        },
      };
    case "CARROUSEL":
      if (videos.length > 0) {
        throw refus(
          "MEDIAS_NON_PRIS",
          "Par la connexion officielle, un carrousel Instagram ne prend pour l'instant que des images. Rien n'est parti. Retire la vidéo, ou publie ce carrousel à la main.",
        );
      }
      if (images.length < 2 || images.length > 20) {
        throw refus(
          "MEDIAS_NON_PRIS",
          "Un carrousel Instagram prend de 2 à 20 images. Rien n'est parti. Corrige les médias de la publication.",
        );
      }
      return {
        type: "carrousel",
        elements: images.map((image) => ({
          is_carousel_item: "true",
          image_url: image.url,
          ...reglages.parMedia[ctx.medias.indexOf(image)],
        })),
        legende,
        ensemble: reglages.principal,
      };
    default:
      throw refus(
        "FORMAT_NON_PRIS",
        "Ce format n'existe pas sur Instagram. Rien n'est parti.",
      );
  }
}

/**
 * Vérifie qu'un média est lisible à son adresse. Une image trop lourde pour Meta est remplacée, pour
 * cet envoi seulement, par une copie allégée ; si elle ne peut pas l'être, l'envoi est refusé.
 */
async function verifierMedia(
  media: MediaCible,
  poidsImageMax: number,
  requeteur: Requeteur,
  alleger: (media: MediaCible, poidsMax: number) => Promise<string | null>,
): Promise<MediaCible> {
  const reponse = await requeteur(media.url, {
    method: "HEAD",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!reponse || !reponse.ok) {
    throw refus(
      "MEDIA_ILLISIBLE",
      `Le média « ${media.nom} » est illisible à son adresse en ligne. Rien n'est parti. Remets-le dans la publication, puis relance l'envoi.`,
    );
  }
  const poids = Number(reponse.headers.get("content-length") ?? "0");
  if (media.type === "IMAGE" && poids > poidsImageMax) {
    const url = await alleger(media, poidsImageMax);
    if (url) return { ...media, url, mime: "image/jpeg" };
    throw refus(
      "IMAGE_TROP_LOURDE",
      `L'image « ${media.nom} » pèse ${(poids / 1024 / 1024).toFixed(1).replace(".", ",")} Mo : Meta en accepte ${Math.round(poidsImageMax / 1024 / 1024)} au plus par cette voie. Rien n'est parti. Allège l'image, puis relance l'envoi.`,
    );
  }
  return media;
}

const NOTE_ESSAI =
  "Rien n'a été publié. Pour publier vraiment : décoche « Essai sans publier sur ce compte » dans la fiche du canal, puis duplique cette publication et programme la copie.";

// ───────────────────────── Fournisseur ─────────────────────────

export interface DependancesMeta {
  requeteur?: Requeteur;
  /** Copie allégée d'une image trop lourde : son adresse, ou null. Remplaçable dans les tests. */
  alleger?: (media: MediaCible, marqueId: string, poidsMax: number) => Promise<string | null>;
  /** Attente entre deux regards sur un contenu Instagram en préparation. Remplaçable dans les tests. */
  pause?: (ms: number) => Promise<void>;
  /** Temps laissé à Instagram pour préparer un contenu, dans `publier`. */
  attenteConteneurMs?: number;
}

export function creerFournisseurMeta(
  deps: DependancesMeta = {},
): FournisseurPublication {
  const requeteur = deps.requeteur ?? fetch;
  const pause =
    deps.pause ??
    ((ms: number) => new Promise<void>((resoudre) => setTimeout(resoudre, ms)));
  const attente = deps.attenteConteneurMs ?? ATTENTE_CONTENEUR_MS;
  const alleger =
    deps.alleger ??
    ((media: MediaCible, marqueId: string, poidsMax: number) =>
      allegerImage(media, marqueId, poidsMax, requeteur));

  const mediaVerifie = (ctx: ContexteCible, media: MediaCible, poidsMax: number) =>
    verifierMedia(media, poidsMax, requeteur, (image, max) =>
      alleger(image, ctx.marque.id, max),
    );

  /** Le même contexte, médias vérifiés et images trop lourdes allégées. */
  async function avecMediasVerifies(
    ctx: ContexteCible,
    poidsMax: number,
  ): Promise<ContexteCible> {
    const medias: MediaCible[] = [];
    for (const media of ctx.medias)
      medias.push(await mediaVerifie(ctx, media, poidsMax));
    return { ...ctx, medias };
  }

  async function etat(): Promise<EtatDuFournisseur> {
    if (configMeta()) return { pret: true };
    return {
      pret: false,
      raison:
        "La connexion officielle Meta n'est pas encore réglée : il manque l'identifiant ou le secret de l'application (étapes dans « Connexions »).",
    };
  }

  /** Premier commentaire, au nom de la page ou du compte. Ne fait jamais échouer une publication déjà en ligne. */
  async function premierCommentaire(
    ctx: ContexteCible,
    cibleMeta: string,
    connexion: ConnexionMeta,
  ): Promise<string | null> {
    const texte = (ctx.publication.premierCommentaire ?? "").trim();
    if (!texte) return null;
    if (!connexion.commentaires) {
      return "Le premier commentaire n'a pas été posté : l'accord donné à Meta ne le permet pas. Ajoute-le à la main, ou redonne l'accord depuis « Connexions » (« Renouveler l'accord »).";
    }
    try {
      await commenter(cibleMeta, connexion.jeton, texte, requeteur);
      return null;
    } catch {
      return "Le post est en ligne, mais le premier commentaire n'a pas pu être posté. Ajoute-le à la main.";
    }
  }

  async function estEnEssai(ctx: ContexteCible): Promise<boolean> {
    if (ctx.mode !== "reel") return true;
    const canal = await prisma.canal.findUnique({
      where: { id: ctx.canal.id },
      select: { aBlanc: true },
    });
    return canal?.aBlanc === true;
  }

  // ── Facebook ──

  /** Image de couverture d'une vidéo Facebook, vérifiée ; null si la cible n'en demande pas. */
  async function couvertureFacebook(
    ctx: ContexteCible,
  ): Promise<MediaCible | null> {
    const mediaId = ctx.cible.options.facebook?.couverture?.mediaId;
    if (
      !mediaId ||
      !optionsDisponibles("FACEBOOK", ctx.cible.format).includes(
        "couvertureFacebook",
      )
    )
      return null;
    const image = await imageChoisie(
      ctx.marque.id,
      mediaId,
      "la couverture de la vidéo Facebook",
    );
    exigerEnLigne([image]);
    return mediaVerifie(ctx, image, POIDS_COUVERTURE_FACEBOOK_MAX);
  }

  /** Couverture et collaborateurs d'une vidéo déjà en ligne. Ne lève jamais : rend ce qui reste à faire à la main. */
  async function finirVideo(
    ctx: ContexteCible,
    videoId: string,
    connexion: ConnexionMeta,
  ): Promise<string[]> {
    const restes: string[] = [];
    try {
      const image = await couvertureFacebook(ctx);
      if (image) {
        const fichier = await requeteur(image.url, {
          signal: AbortSignal.timeout(30_000),
        });
        if (!fichier.ok) throw new Error("couverture illisible");
        await poserCouvertureVideo(
          videoId,
          connexion.jeton,
          {
            donnees: await fichier.arrayBuffer(),
            mime: image.mime,
            nom: image.nom,
          },
          requeteur,
        );
      }
    } catch {
      restes.push(
        "La vidéo est en ligne, mais sa couverture n'a pas pu être posée. Ajoute-la à la main sur Facebook.",
      );
    }
    const invitees = voieReelsFacebook(ctx.cible.format, ctx.cible.options)
      ? (ctx.cible.options.facebook?.collaborateurs ?? [])
      : [];
    const refusees: string[] = [];
    for (const page of invitees) {
      try {
        await inviterSurLeReel(videoId, connexion.jeton, page, requeteur);
      } catch {
        refusees.push(page);
      }
    }
    if (refusees.length > 0) {
      restes.push(
        `Le Reel est en ligne, mais l'invitation n'est pas confirmée pour : ${refusees.map((page) => `page n° ${page}`).join(", ")}. Regarde sur Facebook, et invite à la main si besoin.`,
      );
    }
    return restes;
  }

  /**
   * Story d'une page Facebook : une image (déposée sans être montrée, puis posée
   * en story) ou une vidéo (remise à Meta, qui la prépare). Le texte n'est pas
   * publié, et une story n'a ni commentaire ni premier commentaire.
   */
  async function publierStoryFacebook(
    ctx: ContexteCible,
    connexion: ConnexionMeta,
    creation: { vrai: boolean },
  ): Promise<ResultatPublication> {
    const [original, ...reste] = ctx.medias;
    if (!original || reste.length > 0 || (original.type !== "IMAGE" && original.type !== "VIDEO")) {
      throw refus(
        "MEDIAS_NON_PRIS",
        "Une story Facebook demande une seule image ou une seule vidéo. Rien n'est parti. Corrige les médias de la publication.",
      );
    }
    exigerEnLigne([original]);
    if (
      original.type === "IMAGE" &&
      original.mime &&
      !IMAGES_ACCEPTEES.has(original.mime.toLowerCase())
    ) {
      throw refus(
        "IMAGE_NON_PRISE",
        `L'image « ${original.nom} » est dans un format que Meta n'accepte pas par cette voie (il prend JPEG, PNG, GIF, BMP et TIFF). Rien n'est parti. Remplace-la par un JPEG ou un PNG, puis relance l'envoi.`,
      );
    }
    const media = await mediaVerifie(ctx, original, POIDS_IMAGE_MAX);

    if (await estEnEssai(ctx)) {
      const page = await pageVue(connexion.pageId, connexion.jeton, requeteur);
      return {
        statut: "A_PUBLIER_MANUELLEMENT",
        codeNote: CODE_ESSAI_META,
        note: `Essai réussi : l'accord Meta tient pour la page « ${page.nom} » et le média de la story est lisible en ligne. ${NOTE_ESSAI}`,
      };
    }

    if (media.type === "IMAGE") {
      // L'image est d'abord déposée sans être montrée, puis posée en story.
      const photo = await envoyerPhoto(
        connexion.pageId,
        connexion.jeton,
        { url: media.url, publiee: false },
        requeteur,
      );
      creation.vrai = true;
      const postId = await publierPhotoStory(
        connexion.pageId,
        connexion.jeton,
        photo.id,
        requeteur,
      );
      const urlPublique = await adresseDuPost(
        postId,
        connexion.jeton,
        requeteur,
      );
      return { statut: "PUBLIE", idExterne: postId, urlPublique };
    }

    const videoId = await deposerVideoStory(
      connexion.pageId,
      connexion.jeton,
      media.url,
      requeteur,
    );
    creation.vrai = true;
    await publierVideoStory(connexion.pageId, connexion.jeton, videoId, requeteur);
    return {
      statut: "ENVOYE",
      idExterne: `${PREFIXE_STORY_VIDEO}${videoId}`,
      verifierApres: new Date(ctx.maintenant.getTime() + 60_000),
      note: "Story vidéo remise à Meta, qui la prépare avant de la montrer.",
    };
  }

  async function publierFacebook(
    recu: ContexteCible,
    connexion: ConnexionMeta,
    creation: { vrai: boolean },
  ): Promise<ResultatPublication> {
    if (recu.cible.format === "STORY")
      return publierStoryFacebook(recu, connexion, creation);
    compositionFacebook(recu); // les refus d'abord, avant tout appel
    const ctx = await avecMediasVerifies(recu, POIDS_IMAGE_MAX);
    const { images, video, texte } = compositionFacebook(ctx);
    if (video) await couvertureFacebook(ctx);
    const lieu = optionsDisponibles("FACEBOOK", ctx.cible.format).includes(
      "lieu",
    )
      ? ctx.cible.options.facebook?.lieu?.id
      : undefined;

    if (await estEnEssai(ctx)) {
      // L'accord tient-il toujours ? La page répond avec son jeton, sans rien publier.
      const page = await pageVue(connexion.pageId, connexion.jeton, requeteur);
      return {
        statut: "A_PUBLIER_MANUELLEMENT",
        codeNote: CODE_ESSAI_META,
        note: `Essai réussi : l'accord Meta tient pour la page « ${page.nom} » et ${
          ctx.medias.length === 0
            ? "le texte est prêt"
            : "les médias sont lisibles en ligne"
        }. ${NOTE_ESSAI}`,
      };
    }

    if (video && voieReelsFacebook(ctx.cible.format, ctx.cible.options)) {
      const videoId = await deposerReel(
        connexion.pageId,
        connexion.jeton,
        video.url,
        requeteur,
      );
      creation.vrai = true;
      await publierReel(
        connexion.pageId,
        connexion.jeton,
        {
          videoId,
          description: texte,
          titre: ctx.cible.titre,
          lieu,
          contenuGenereParIa: ctx.cible.options.facebook?.contenuGenereParIa,
        },
        requeteur,
      );
      return {
        statut: "ENVOYE",
        idExterne: `${PREFIXE_REEL}${videoId}`,
        verifierApres: new Date(ctx.maintenant.getTime() + 60_000),
        note: "Reel remis à Meta, qui le prépare avant de le montrer.",
      };
    }
    if (video) {
      creation.vrai = true;
      const videoId = await envoyerVideo(
        connexion.pageId,
        connexion.jeton,
        { url: video.url, description: texte, titre: ctx.cible.titre },
        requeteur,
      );
      return {
        statut: "ENVOYE",
        idExterne: `${PREFIXE_VIDEO}${videoId}`,
        verifierApres: new Date(ctx.maintenant.getTime() + 60_000),
        note: "Vidéo remise à Meta, qui la prépare avant de la montrer.",
      };
    }

    const alternatifs = optionsDisponibles(
      "FACEBOOK",
      ctx.cible.format,
    ).includes("textesAlternatifs")
      ? (ctx.cible.options.facebook?.textesAlternatifs ?? [])
      : [];
    const alternatifDe = (image: MediaCible) =>
      alternatifs.find((ligne) => ligne.mediaId === image.id)?.texte;

    let postId: string;
    if (images.length === 0) {
      creation.vrai = true;
      postId = await publierTexte(
        connexion.pageId,
        connexion.jeton,
        texte,
        requeteur,
        lieu,
      );
    } else if (images.length === 1) {
      creation.vrai = true;
      const photo = await envoyerPhoto(
        connexion.pageId,
        connexion.jeton,
        {
          url: images[0].url,
          legende: texte,
          publiee: true,
          texteAlternatif: alternatifDe(images[0]),
          lieu,
        },
        requeteur,
      );
      postId = photo.postId ?? `${connexion.pageId}_${photo.id}`;
    } else {
      // Chaque image est d'abord déposée sans être montrée ; le post les réunit ensuite.
      const deposees: string[] = [];
      for (const image of images) {
        const photo = await envoyerPhoto(
          connexion.pageId,
          connexion.jeton,
          {
            url: image.url,
            publiee: false,
            texteAlternatif: alternatifDe(image),
          },
          requeteur,
        );
        deposees.push(photo.id);
      }
      creation.vrai = true;
      postId = await publierAlbum(
        connexion.pageId,
        connexion.jeton,
        { message: texte, photos: deposees, lieu },
        requeteur,
      );
    }

    // À partir d'ici le post est en ligne : plus rien ne doit le faire passer pour un échec.
    const urlPublique = await adresseDuPost(postId, connexion.jeton, requeteur);
    const note = await premierCommentaire(ctx, postId, connexion);
    return {
      statut: "PUBLIE",
      idExterne: postId,
      urlPublique,
      ...(note ? { note } : {}),
    };
  }

  // ── Instagram ──

  /** Adresse de l'image de couverture d'un Reel : une image de la médiathèque du même client, lisible en ligne. */
  async function couvertureDuReel(ctx: ContexteCible): Promise<string | null> {
    const mediaId = ctx.cible.options.instagram?.couverture?.mediaId;
    if (
      !mediaId ||
      !optionsDisponibles("INSTAGRAM", ctx.cible.format).includes(
        "couvertureReel",
      )
    )
      return null;
    const media = await prisma.media.findFirst({
      where: { id: mediaId, marqueId: ctx.marque.id },
      select: { url: true, nom: true, type: true, mime: true },
    });
    if (!media || media.type !== "IMAGE") {
      throw refus(
        "COUVERTURE_INTROUVABLE",
        "L'image de couverture du Reel n'est plus dans la médiathèque de ce client. Rien n'est parti. Choisis une autre couverture, puis relance l'envoi.",
      );
    }
    if (media.mime.toLowerCase() !== "image/jpeg") {
      throw refus(
        "IMAGE_NON_PRISE",
        `L'image de couverture « ${media.nom} » n'est pas un JPEG : Instagram ne prend que ce format. Rien n'est parti. Remplace-la par un JPEG, puis relance l'envoi.`,
      );
    }
    const url = adresseComplete(media.url);
    const couverture: MediaCible = {
      ...ctx.medias[0],
      url,
      nom: media.nom,
      type: "IMAGE",
      mime: media.mime,
    };
    exigerEnLigne([couverture]);
    return (await mediaVerifie(ctx, couverture, POIDS_IMAGE_INSTAGRAM_MAX)).url;
  }

  /** Coupe les commentaires quand la publication le demande. Ne fait jamais échouer une publication déjà en ligne. */
  async function couperCommentaires(
    ctx: ContexteCible,
    mediaId: string,
    connexion: ConnexionMeta,
  ): Promise<string | null> {
    const demande =
      ctx.cible.options.instagram?.commentaires === false &&
      optionsDisponibles("INSTAGRAM", ctx.cible.format).includes(
        "commentairesInstagram",
      );
    if (!demande) return null;
    if (!connexion.commentaires) {
      return "Les commentaires n'ont pas été coupés : l'accord donné à Meta ne le permet pas. Coupe-les à la main, ou redonne l'accord depuis « Connexions » (« Renouveler l'accord »).";
    }
    try {
      await reglerCommentairesInstagram(
        mediaId,
        connexion.jeton,
        false,
        requeteur,
      );
      return null;
    } catch {
      return "Le post est en ligne, mais les commentaires n'ont pas pu être coupés. Coupe-les à la main sur Instagram.";
    }
  }

  function adresseDuCompte(connexion: ConnexionMeta): string | null {
    return connexion.instagram
      ? `https://www.instagram.com/${connexion.instagram.nom}/`
      : null;
  }

  /** Publie un contenu prêt, puis range son lien et le premier commentaire. */
  async function mettreEnLigne(
    ctx: ContexteCible,
    connexion: ConnexionMeta,
    compteId: string,
    conteneurId: string,
    creation: { vrai: boolean },
  ): Promise<{
    mediaId: string;
    urlPublique: string | null;
    note: string | null;
  }> {
    creation.vrai = true;
    const mediaId = await publierConteneur(
      compteId,
      connexion.jeton,
      conteneurId,
      requeteur,
    );
    // À partir d'ici le post est en ligne : plus rien ne doit le faire passer pour un échec.
    const urlPublique =
      (await adresseDuMedia(mediaId, connexion.jeton, requeteur)) ??
      adresseDuCompte(connexion);
    // Une story n'a pas de commentaires. Commentaires coupés : pas de premier commentaire.
    const coupes =
      ctx.cible.format === "STORY"
        ? null
        : await couperCommentaires(ctx, mediaId, connexion);
    const sansCommentaire =
      ctx.cible.format === "STORY" ||
      ctx.cible.options.instagram?.commentaires === false;
    const commentaire = sansCommentaire
      ? null
      : await premierCommentaire(ctx, mediaId, connexion);
    const note = [coupes, commentaire].filter(Boolean).join(" ") || null;
    return { mediaId, urlPublique, note };
  }

  async function publierInstagram(
    recu: ContexteCible,
    connexion: ConnexionMeta,
    creation: { vrai: boolean },
  ): Promise<ResultatPublication> {
    const compte = connexion.instagram;
    if (!compte) {
      throw refus(
        "SANS_AUTORISATION",
        "Ce canal Instagram n'est pas relié à un compte par la connexion officielle. Rien n'est parti. Ouvre la fiche du client et clique sur « Synchroniser ».",
      );
    }
    const couverture = await couvertureDuReel(recu);
    compositionInstagram(recu, couverture); // les refus d'abord, avant de lire les médias
    const ctx = await avecMediasVerifies(recu, POIDS_IMAGE_INSTAGRAM_MAX);
    const plan = compositionInstagram(ctx, couverture);

    if (await estEnEssai(ctx)) {
      const vu = await compteInstagramVu(compte.id, connexion.jeton, requeteur);
      return {
        statut: "A_PUBLIER_MANUELLEMENT",
        codeNote: CODE_ESSAI_META,
        note: `Essai réussi : l'accord Meta tient pour le compte Instagram « @${vu.nom} » et les médias sont lisibles en ligne. ${NOTE_ESSAI}`,
      };
    }

    let conteneurId: string;
    if (plan.type === "simple") {
      conteneurId = await creerConteneur(
        compte.id,
        connexion.jeton,
        plan.parametres,
        requeteur,
      );
    } else {
      const enfants: string[] = [];
      for (const element of plan.elements)
        enfants.push(
          await creerConteneur(compte.id, connexion.jeton, element, requeteur),
        );
      conteneurId = await creerConteneur(
        compte.id,
        connexion.jeton,
        {
          media_type: "CAROUSEL",
          children: enfants.join(","),
          ...(plan.legende ? { caption: plan.legende } : {}),
          ...plan.ensemble,
        },
        requeteur,
      );
    }

    // Une image est prête en un instant ; une vidéo demande parfois plusieurs minutes.
    let ecoule = 0;
    for (;;) {
      const etatCourant = await etatConteneur(
        conteneurId,
        connexion.jeton,
        requeteur,
      );
      if (etatCourant.type === "refuse") {
        throw refus(
          "REFUS_META",
          `Instagram n'a pas réussi à préparer ce contenu${etatCourant.motif ? ` (message de Meta : ${etatCourant.motif})` : ""}. Rien n'est parti. Vérifie le fichier, puis relance l'envoi.`,
        );
      }
      if (etatCourant.type === "pret") {
        const enLigne = await mettreEnLigne(
          ctx,
          connexion,
          compte.id,
          conteneurId,
          creation,
        );
        return {
          statut: "PUBLIE",
          idExterne: enLigne.mediaId,
          urlPublique: enLigne.urlPublique,
          ...(enLigne.note ? { note: enLigne.note } : {}),
        };
      }
      if (etatCourant.type === "publie") {
        return {
          statut: "PUBLIE",
          idExterne: conteneurId,
          urlPublique: adresseDuCompte(connexion),
        };
      }
      if (ecoule >= attente) break;
      await pause(PAUSE_CONTENEUR_MS);
      ecoule += PAUSE_CONTENEUR_MS;
    }
    return {
      statut: "ENVOYE",
      idExterne: `${PREFIXE_CONTENEUR}${conteneurId}`,
      verifierApres: new Date(ctx.maintenant.getTime() + 30_000),
      note: "Contenu remis à Instagram, qui le prépare avant de le montrer.",
    };
  }

  async function publier(ctx: ContexteCible): Promise<ResultatPublication> {
    const creation = { vrai: false };
    try {
      if (ctx.canal.reseau !== "FACEBOOK" && ctx.canal.reseau !== "INSTAGRAM") {
        throw refus(
          "RESEAU_NON_PRIS",
          "La connexion officielle Meta ne publie que sur les pages Facebook et les comptes Instagram. Rien n'est parti.",
        );
      }
      const connexion = await jetonPageDuCanal(ctx.canal.id);
      return ctx.canal.reseau === "INSTAGRAM"
        ? await publierInstagram(ctx, connexion, creation)
        : await publierFacebook(ctx, connexion, creation);
    } catch (erreur) {
      throw await traduire(erreur, ctx, creation.vrai);
    }
  }

  async function verifier(ctx: ContexteCible): Promise<ResultatVerification> {
    const id = ctx.cible.idExterne ?? "";
    const creation = { vrai: false };
    try {
      const reel = id.startsWith(PREFIXE_REEL);
      if (reel || id.startsWith(PREFIXE_VIDEO)) {
        const videoId = id.slice(id.indexOf(":") + 1);
        const connexion = await jetonPageDuCanal(ctx.canal.id);
        const video = await etatVideo(
          videoId,
          connexion.jeton,
          requeteur,
          reel,
        );
        if (video.type === "en_cours") return { statut: "EN_ATTENTE" };
        if (video.type === "refusee") {
          return {
            statut: "ERREUR",
            code: "REFUS_META",
            messageClair: `Meta n'a pas réussi à préparer la vidéo${video.motif ? ` (message de Meta : ${video.motif})` : ""}. Elle n'est pas en ligne. Vérifie le fichier, puis relance l'envoi.`,
            detail: video.motif ?? undefined,
          };
        }
        const restes = await finirVideo(ctx, videoId, connexion);
        const commentaire = await premierCommentaire(ctx, videoId, connexion);
        const note = [...restes, commentaire].filter(Boolean).join(" ");
        return {
          statut: "PUBLIE",
          urlPublique: video.adresse ?? `https://www.facebook.com/${videoId}`,
          ...(note ? { note } : {}),
        };
      }

      if (id.startsWith(PREFIXE_STORY_VIDEO)) {
        const videoId = id.slice(PREFIXE_STORY_VIDEO.length);
        const connexion = await jetonPageDuCanal(ctx.canal.id);
        const video = await etatVideo(videoId, connexion.jeton, requeteur);
        if (video.type === "en_cours") return { statut: "EN_ATTENTE" };
        if (video.type === "refusee") {
          return {
            statut: "ERREUR",
            code: "REFUS_META",
            messageClair: `Meta n'a pas réussi à préparer la story vidéo${video.motif ? ` (message de Meta : ${video.motif})` : ""}. Elle n'est pas en ligne. Vérifie le fichier, puis relance l'envoi.`,
            detail: video.motif ?? undefined,
          };
        }
        // Une story n'a pas de lien stable ni de commentaires : le repli suffit.
        return {
          statut: "PUBLIE",
          urlPublique: video.adresse ?? `https://www.facebook.com/${videoId}`,
        };
      }

      if (id.startsWith(PREFIXE_CONTENEUR)) {
        const conteneurId = id.slice(PREFIXE_CONTENEUR.length);
        const connexion = await jetonPageDuCanal(ctx.canal.id);
        const compte = connexion.instagram;
        if (!compte) {
          return {
            statut: "ERREUR",
            code: "SANS_AUTORISATION",
            messageClair:
              "Ce canal Instagram n'est plus relié à un compte. Rien n'est en ligne. Ouvre la fiche du client et clique sur « Synchroniser ».",
          };
        }
        const etatCourant = await etatConteneur(
          conteneurId,
          connexion.jeton,
          requeteur,
        );
        if (etatCourant.type === "en_cours") return { statut: "EN_ATTENTE" };
        if (etatCourant.type === "refuse") {
          return {
            statut: "ERREUR",
            code: "REFUS_META",
            messageClair: `Instagram n'a pas réussi à préparer ce contenu${etatCourant.motif ? ` (message de Meta : ${etatCourant.motif})` : ""}. Rien n'est en ligne. Vérifie le fichier, puis relance l'envoi.`,
            detail: etatCourant.motif ?? undefined,
          };
        }
        if (etatCourant.type === "publie")
          return { statut: "PUBLIE", urlPublique: adresseDuCompte(connexion) };
        const enLigne = await mettreEnLigne(
          ctx,
          connexion,
          compte.id,
          conteneurId,
          creation,
        );
        return {
          statut: "PUBLIE",
          urlPublique: enLigne.urlPublique,
          ...(enLigne.note ? { note: enLigne.note } : {}),
        };
      }

      return {
        statut: "ERREUR",
        code: CODE_A_VERIFIER,
        messageClair:
          "La trace de cet envoi est introuvable. Regarde sur le compte si la publication est partie avant de relancer.",
      };
    } catch (erreur) {
      const traduite = await traduire(erreur, ctx, creation.vrai);
      // Panne passagère : on redemandera au prochain passage.
      if (!traduite.definitive) return { statut: "EN_ATTENTE" };
      const messageClair = creation.vrai
        ? traduite.messageClair
        : traduite.messageClair.replace(
            " Rien n'est parti.",
            " Regarde sur le compte avant de relancer.",
          );
      return {
        statut: "ERREUR",
        code: traduite.code,
        messageClair,
        detail: traduite.detail ?? undefined,
      };
    }
  }

  return {
    id: "META",
    nom: "Connexion Meta",
    delaiPreparationMinutes: 0,
    reseaux: ["FACEBOOK", "INSTAGRAM"],
    etat,
    publier,
    verifier,
  };
}

export const fournisseurMeta: FournisseurPublication = creerFournisseurMeta();
