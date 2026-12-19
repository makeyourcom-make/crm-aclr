/**
 * Fournisseur YOUTUBE : publication par la connexion officielle de YouTube
 * (YouTube Data API, accord donné par la personne) — contrat, section 15.
 *
 * Google refuse la connexion dans une fenêtre pilotée ; ce contrôle n'est pas
 * contourné. La vidéo part donc par le service officiel, en envoi « reprenable » :
 *
 *   publier   dix minutes avant l'heure : ouvre l'envoi chez YouTube et commence
 *             à pousser le fichier. Rien n'existe encore sur la chaîne.
 *   verifier  à chaque passage du moteur : pousse la suite, pendant vingt
 *             secondes au plus. Le DERNIER morceau n'est envoyé qu'à l'heure
 *             prévue : c'est lui qui crée la vidéo, avec sa visibilité.
 *             Au passage suivant, YouTube dit s'il a gardé ou refusé la vidéo.
 *   annuler   tant que le dernier morceau n'est pas parti : abandonne l'envoi,
 *             rien n'a existé. Après : trop tard, la vidéo est sur la chaîne.
 *
 * Pas de doublon possible : une vidéo ne naît que du dernier morceau d'un envoi,
 * et YouTube sait toujours dire où en est un envoi (`etatEnvoi`). Refaire
 * `publier` pour le même essai retrouve l'envoi déjà ouvert.
 *
 *   mode « reel »      : visibilité choisie dans la publication ;
 *   mode « brouillon » ou canal « à l'essai » : la vidéo est envoyée EN PRIVÉ
 *                        (personne ne la voit), et la cible reste à finir à la main ;
 *   mode « simulation » : ce fournisseur n'est jamais appelé (garde-fou du registre).
 */
import { open, stat } from "node:fs/promises";
import path from "node:path";

import { chiffrer, dechiffrer } from "@planner/lib/chiffrement";
import { urlApplication } from "@planner/lib/config";
import { prisma } from "@planner/lib/db";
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
import { imageChoisie } from "@planner/lib/fournisseurs/image-choisie";
import { configGoogle, type Requeteur } from "@planner/lib/google/oauth";
import { racineLocaleParDefaut } from "@planner/lib/stockage";
import {
  abandonnerEnvoi,
  envoyerMorceau,
  ErreurYoutube,
  etatEnvoi,
  etatVideo,
  ouvrirEnvoi,
  PAS_YOUTUBE,
  poserMiniature,
  type EtatEnvoi,
  type FicheVideo,
} from "@planner/lib/youtube/api";
import {
  ErreurConnexionYoutube,
  jetonAccesDuCanal,
  oublierJetonsEnMemoire,
} from "@planner/lib/youtube/connexion";

export const CODE_ESSAI_PRIVE = "ESSAI_PRIVE";
export const CODE_GARDEE_PRIVEE = "GARDEE_PRIVEE";

/** La cible est remise au fournisseur ce nombre de minutes avant l'heure : le temps de pousser le fichier. */
export const DELAI_PREPARATION_YOUTUBE = 10;
/** Taille d'un morceau : 8 Mio (un multiple de 256 Kio). */
export const TAILLE_MORCEAU = 32 * PAS_YOUTUBE;
/** Temps passé à pousser le fichier par appel : le passage du moteur doit rendre la main. */
export const BUDGET_ENVOI_MS = 20_000;

/** Poids maximal d'une miniature (documentation de YouTube). */
export const POIDS_MINIATURE_MAX = 50 * 1024 * 1024;
/** Au-delà, une miniature qui ne passe pas est laissée à la main : la vidéo, elle, est en ligne. */
export const ATTENTE_MINIATURE_MS = 20 * 60_000;

const VISIBILITES = {
  PUBLIQUE: "public",
  NON_REPERTORIEE: "unlisted",
  PRIVEE: "private",
} as const;
const CATEGORIE_PAR_DEFAUT = "22";

// ───────────────────────── Lecture du fichier ─────────────────────────

/** Lit un média par plages d'octets. Remplaçable dans les tests. */
export interface LecteurMedia {
  taille(media: MediaCible): Promise<number>;
  /** Octets `debut` à `fin` compris. */
  lire(media: MediaCible, debut: number, fin: number): Promise<Uint8Array>;
}

const ILLISIBLE = (media: MediaCible) =>
  new ErreurFournisseur({
    code: "MEDIA_ILLISIBLE",
    definitive: true,
    messageClair: `La vidéo « ${media.nom} » est illisible sur le serveur du Planner. Rien n'est parti. Remets la vidéo dans la publication, puis relance l'envoi.`,
  });

/** Chemin du fichier sur ce serveur, quand le média est rangé en local (`/uploads/…`). */
function cheminLocal(media: MediaCible): string | null {
  let adresse: URL;
  try {
    adresse = new URL(media.url);
  } catch {
    return null;
  }
  if (
    adresse.origin !== new URL(urlApplication()).origin ||
    !adresse.pathname.startsWith("/uploads/")
  )
    return null;
  const racine = racineLocaleParDefaut();
  const chemin = path.resolve(
    /* turbopackIgnore: true */ racine,
    decodeURIComponent(adresse.pathname.slice("/uploads/".length)),
  );
  // Jamais hors du dossier des médias.
  return chemin.startsWith(racine + path.sep) ? chemin : null;
}

export const lecteurMediaParDefaut: LecteurMedia = {
  async taille(media) {
    const chemin = cheminLocal(media);
    if (chemin) {
      try {
        return (await stat(/* turbopackIgnore: true */ chemin)).size;
      } catch {
        throw ILLISIBLE(media);
      }
    }
    // Stockage en ligne : la première plage dit la taille totale.
    const reponse = await fetch(media.url, {
      headers: { range: "bytes=0-0" },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    const total = reponse?.headers.get("content-range")?.match(/\/(\d+)$/)?.[1];
    if (!reponse || reponse.status !== 206 || !total) throw ILLISIBLE(media);
    return Number(total);
  },
  async lire(media, debut, fin) {
    const longueur = fin - debut + 1;
    const chemin = cheminLocal(media);
    if (chemin) {
      const fichier = await open(/* turbopackIgnore: true */ chemin, "r").catch(
        () => null,
      );
      if (!fichier) throw ILLISIBLE(media);
      try {
        const tampon = Buffer.alloc(longueur);
        const { bytesRead } = await fichier.read(tampon, 0, longueur, debut);
        if (bytesRead !== longueur) throw ILLISIBLE(media);
        return tampon;
      } finally {
        await fichier.close();
      }
    }
    const reponse = await fetch(media.url, {
      headers: { range: `bytes=${debut}-${fin}` },
      signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    if (!reponse || reponse.status !== 206) throw ILLISIBLE(media);
    const donnees = new Uint8Array(await reponse.arrayBuffer());
    if (donnees.length !== longueur) throw ILLISIBLE(media);
    return donnees;
  },
};

// ───────────────────────── Erreurs en clair ─────────────────────────

const MOTIFS_YOUTUBE: Record<string, string> = {
  uploadLimitExceeded:
    "la chaîne a atteint sa limite d'envois de vidéos pour aujourd'hui",
  youtubeSignupRequired: "le compte Google n'a pas (ou plus) de chaîne YouTube",
  invalidTitle:
    "le titre n'est pas accepté (vide, trop long, ou avec les signes < ou >)",
  invalidDescription:
    "la description n'est pas acceptée (trop longue, ou avec les signes < ou >)",
  invalidCategoryId: "la catégorie n'est pas acceptée",
  invalidVideoMetadata:
    "le titre, la description ou les réglages ne sont pas acceptés",
  forbidden: "le compte n'a pas le droit d'envoyer une vidéo sur cette chaîne",
  insufficientPermissions:
    "l'accord donné à Google ne permet pas d'envoyer une vidéo",
  duplicate: "cette vidéo existe déjà sur la chaîne (doublon)",
  length: "la vidéo est trop longue pour cette chaîne",
  termsOfUse:
    "YouTube estime qu'elle ne respecte pas ses conditions d'utilisation",
  copyright: "YouTube y a reconnu un contenu protégé par des droits d'auteur",
  inappropriate: "YouTube l'estime inappropriée",
  uploaderAccountSuspended: "le compte de la chaîne est suspendu",
  uploaderAccountClosed: "le compte de la chaîne est fermé",
  invalidFile: "le fichier n'est pas une vidéo que YouTube sait lire",
  emptyFile: "le fichier est vide",
  codec: "YouTube ne sait pas lire le format de cette vidéo",
  conversion: "YouTube n'a pas réussi à convertir cette vidéo",
  tooSmall: "le fichier est trop petit pour être une vidéo",
};

function enClair(motif: string | null): string {
  return motif
    ? (MOTIFS_YOUTUBE[motif] ?? `motif donné par YouTube : ${motif}`)
    : "YouTube n'a pas donné de motif";
}

/** Une erreur de connexion ou de YouTube devient une erreur de fournisseur, en français. */
function traduire(erreur: unknown): ErreurFournisseur {
  if (erreur instanceof ErreurFournisseur) return erreur;
  if (erreur instanceof ErreurConnexionYoutube) {
    return new ErreurFournisseur({
      code: erreur.code,
      definitive: erreur.code !== "PASSAGER",
      messageClair:
        erreur.code === "PASSAGER"
          ? "Google ne répond pas pour l'instant. Un nouvel essai aura lieu tout seul dans quelques minutes."
          : `${erreur.message} Rien n'est parti.`,
    });
  }
  if (erreur instanceof ErreurYoutube) {
    if (erreur.code === "QUOTA") {
      return new ErreurFournisseur({
        code: "QUOTA_YOUTUBE",
        definitive: true,
        messageClair:
          "Le quota YouTube du Planner est épuisé pour aujourd'hui (il se remet à zéro vers 9 h, heure de Paris). Rien n'est parti. Relance l'envoi demain, ou publie à la main.",
        detail: erreur.motif ?? undefined,
      });
    }
    if (erreur.code === "REFUS") {
      return new ErreurFournisseur({
        code: "REFUS_YOUTUBE",
        definitive: true,
        messageClair: `YouTube a refusé la vidéo : ${enClair(erreur.motif)}. Rien n'est parti. Corrige ce point, puis relance l'envoi.`,
        detail: erreur.motif ?? undefined,
      });
    }
    return new ErreurFournisseur({
      code: "YOUTUBE_INDISPONIBLE",
      definitive: false,
      messageClair:
        "YouTube ne répond pas pour l'instant. Un nouvel essai aura lieu tout seul dans quelques minutes.",
      detail: erreur.motif ?? undefined,
    });
  }
  throw erreur;
}

// ───────────────────────── Fournisseur ─────────────────────────

export interface DependancesYoutube {
  requeteur?: Requeteur;
  lecteur?: LecteurMedia;
  /** Horloge réelle (millisecondes), pour le temps passé dans un appel. */
  horloge?: () => number;
  budgetMs?: number;
}

function adresseVideo(ctx: ContexteCible, videoId: string): string {
  return ctx.cible.format === "SHORT"
    ? `https://www.youtube.com/shorts/${videoId}`
    : `https://www.youtube.com/watch?v=${videoId}`;
}

function ficheDe(ctx: ContexteCible, enPrive: boolean): FicheVideo {
  const options = ctx.cible.options.youtube ?? {};
  const titre = (ctx.cible.titre ?? "").trim();
  if (!titre) {
    throw new ErreurFournisseur({
      code: "TITRE_MANQUANT",
      definitive: true,
      messageClair:
        "Une vidéo YouTube demande un titre. Rien n'est parti. Ajoute le titre dans la publication, puis relance l'envoi.",
    });
  }
  return {
    titre: titre.slice(0, 100),
    description: ctx.textePublie ? ctx.texte.slice(0, 5_000) : "",
    categorie: options.categorie ?? CATEGORIE_PAR_DEFAUT,
    visibilite: enPrive
      ? "private"
      : VISIBILITES[options.visibilite ?? "PUBLIQUE"],
    pourEnfants: options.publicEnfants === true,
    motsCles: options.motsCles,
    contenuSynthetique: options.contenuGenereParIa === true,
    promotionRemuneree: options.promotionRemuneree,
    langue: options.langue,
    dateEnregistrement: options.dateEnregistrement,
    licence:
      options.licence === "CREATIVE_COMMONS" ? "creativeCommon" : undefined,
    integration: options.integration,
    notifierAbonnes: options.notifierAbonnes,
  };
}

/** Début du dernier morceau : il est gardé pour l'heure prévue. */
function debutDuDernier(taille: number): number {
  return Math.floor((taille - 1) / PAS_YOUTUBE) * PAS_YOUTUBE;
}

export function creerFournisseurYoutube(
  deps: DependancesYoutube = {},
): FournisseurPublication {
  const requeteur = deps.requeteur ?? fetch;
  const lecteur = deps.lecteur ?? lecteurMediaParDefaut;
  const horloge = deps.horloge ?? (() => Date.now());
  const budget = deps.budgetMs ?? BUDGET_ENVOI_MS;

  async function etat(): Promise<EtatDuFournisseur> {
    if (configGoogle()) return { pret: true };
    return {
      pret: false,
      raison:
        "La connexion officielle YouTube n'est pas encore réglée : il manque l'identifiant Google du Planner (étapes dans « Connexions »).",
    };
  }

  /** Pousse la suite du fichier pendant le budget de temps. Rend l'état final connu. */
  async function avancer(
    ctx: ContexteCible,
    envoi: {
      id: string;
      sessionChiffree: string;
      taille: bigint;
      pasAvant: Date;
    },
    media: MediaCible,
    jeton: string,
  ): Promise<EtatEnvoi> {
    const debutAppel = horloge();
    const instant = () => ctx.maintenant.getTime() + (horloge() - debutAppel);
    const session = dechiffrer(envoi.sessionChiffree);
    const taille = Number(envoi.taille);
    const dernier = debutDuDernier(taille);

    // Où en est YouTube ? C'est lui qui fait foi, pas notre compteur.
    let etatCourant = await etatEnvoi(jeton, session, taille, requeteur);
    while (etatCourant.type === "en_cours") {
      const envoyes = etatCourant.envoyes;
      await prisma.envoiYoutube.updateMany({
        where: { id: envoi.id, statut: "EN_COURS" },
        data: { envoyes: BigInt(envoyes) },
      });
      if (horloge() - debutAppel >= budget) break;

      const resteLeDernier = envoyes >= dernier;
      if (resteLeDernier) {
        // Le dernier morceau crée la vidéo : jamais avant l'heure, jamais si l'envoi a été retiré.
        if (instant() < envoi.pasAvant.getTime()) break;
        const encore = await prisma.envoiYoutube.findUnique({
          where: { id: envoi.id },
          select: { statut: true },
        });
        if (encore?.statut !== "EN_COURS") break;
      }
      const fin = resteLeDernier
        ? taille - 1
        : Math.min(envoyes + TAILLE_MORCEAU, dernier) - 1;
      const donnees = await lecteur.lire(media, envoyes, fin);
      etatCourant = await envoyerMorceau(
        jeton,
        session,
        { donnees, debut: envoyes, taille, mime: media.mime || "video/*" },
        requeteur,
      );
    }
    return etatCourant;
  }

  /** La miniature choisie et son poids, vérifiés ; null si la publication n'en demande pas. */
  async function miniatureDe(
    ctx: ContexteCible,
  ): Promise<{ image: MediaCible; taille: number } | null> {
    const mediaId = ctx.cible.options.youtube?.miniature?.mediaId;
    if (!mediaId) return null;
    const image = await imageChoisie(
      ctx.marque.id,
      mediaId,
      "la miniature YouTube",
    );
    const taille = await lecteur.taille(image);
    if (taille <= 0 || taille > POIDS_MINIATURE_MAX) {
      throw new ErreurFournisseur({
        code: "IMAGE_TROP_LOURDE",
        definitive: true,
        messageClair: `La miniature « ${image.nom} » est vide ou trop lourde pour YouTube (50 Mo au plus). Rien n'est parti. Remplace-la, puis relance l'envoi.`,
      });
    }
    return { image, taille };
  }

  /**
   * Pose la miniature sur une vidéo déjà créée. Ne fait jamais échouer une
   * vidéo en ligne : « plus_tard » tant que ça vaut la peine d'attendre, sinon
   * une note pour finir à la main.
   */
  async function appliquerMiniature(
    ctx: ContexteCible,
    video: { id: string; traitee: boolean; creeeLe: Date | null },
    jeton: string,
  ): Promise<{ type: "fait"; note?: string } | { type: "plus_tard" }> {
    if (!ctx.cible.options.youtube?.miniature?.mediaId) return { type: "fait" };
    const patience =
      video.creeeLe !== null &&
      ctx.maintenant.getTime() - video.creeeLe.getTime() < ATTENTE_MINIATURE_MS;
    // YouTube ne prend la miniature d'un Short qu'une fois la vidéo traitée.
    if (ctx.cible.format === "SHORT" && !video.traitee && patience)
      return { type: "plus_tard" };
    try {
      const miniature = await miniatureDe(ctx);
      if (miniature) {
        const donnees = await lecteur.lire(
          miniature.image,
          0,
          miniature.taille - 1,
        );
        await poserMiniature(
          jeton,
          video.id,
          { donnees, mime: miniature.image.mime },
          requeteur,
        );
      }
      return { type: "fait" };
    } catch (erreur) {
      if (
        erreur instanceof ErreurYoutube &&
        erreur.code === "PASSAGER" &&
        patience
      )
        return { type: "plus_tard" };
      const cause =
        erreur instanceof ErreurYoutube && erreur.motif === "forbidden"
          ? " YouTube n'autorise pas cette chaîne à changer la miniature (la chaîne doit souvent être validée par téléphone)."
          : "";
      return {
        type: "fait",
        note: `La vidéo est sur la chaîne, mais sa miniature n'a pas pu être posée.${cause} Ajoute-la à la main dans YouTube Studio (https://studio.youtube.com/video/${video.id}/edit).`,
      };
    }
  }

  async function publier(ctx: ContexteCible): Promise<ResultatPublication> {
    try {
      const videos = ctx.medias.filter((media) => media.type === "VIDEO");
      if (ctx.medias.length !== 1 || videos.length !== 1) {
        throw new ErreurFournisseur({
          code: "MEDIA_ATTENDU",
          definitive: true,
          messageClair:
            "YouTube demande une vidéo, et une seule. Rien n'est parti. Corrige les médias de la publication, puis relance l'envoi.",
        });
      }
      const media = videos[0];

      // Même essai déjà commencé : on retrouve l'envoi, on n'en ouvre pas un second.
      const dejaLa = await prisma.envoiYoutube.findUnique({
        where: {
          cibleId_tentative: {
            cibleId: ctx.cible.id,
            tentative: ctx.cible.tentative,
          },
        },
        select: { id: true },
      });
      if (dejaLa)
        return {
          statut: "ENVOYE",
          idExterne: dejaLa.id,
          note: "Envoi vers YouTube repris.",
        };

      const canal = await prisma.canal.findUnique({
        where: { id: ctx.canal.id },
        select: { aBlanc: true },
      });
      const enPrive = ctx.mode !== "reel" || canal?.aBlanc === true;
      const fiche = ficheDe(ctx, enPrive);
      await miniatureDe(ctx);
      const { jeton } = await jetonAccesDuCanal(
        ctx.canal.id,
        requeteur,
        ctx.maintenant,
      );

      // Un essai précédent resté en plan ne doit jamais finir en vidéo.
      const anciens = await prisma.envoiYoutube.findMany({
        where: { cibleId: ctx.cible.id, statut: "EN_COURS" },
        select: { id: true, sessionChiffree: true },
      });
      for (const ancien of anciens) {
        await prisma.envoiYoutube.updateMany({
          where: { id: ancien.id, statut: "EN_COURS" },
          data: {
            statut: "ANNULE",
            termineLe: ctx.maintenant,
            message: "Remplacé par un nouvel essai.",
          },
        });
        await abandonnerEnvoi(
          jeton,
          dechiffrer(ancien.sessionChiffree),
          requeteur,
        );
      }

      const taille = await lecteur.taille(media);
      if (taille <= 0) throw ILLISIBLE(media);
      const session = await ouvrirEnvoi(
        jeton,
        fiche,
        { taille, mime: media.mime || "video/*" },
        requeteur,
      );
      const envoi = await prisma.envoiYoutube.create({
        data: {
          cibleId: ctx.cible.id,
          tentative: ctx.cible.tentative,
          sessionChiffree: chiffrer(session),
          taille: BigInt(taille),
          pasAvant: ctx.publication.dateProgrammee,
          enPrive,
        },
        select: {
          id: true,
          sessionChiffree: true,
          taille: true,
          pasAvant: true,
        },
      });

      // Premier bout tout de suite ; une panne ici n'annule rien : le suivi reprendra.
      try {
        const etatCourant = await avancer(ctx, envoi, media, jeton);
        if (etatCourant.type === "termine")
          await marquerTermine(
            envoi.id,
            etatCourant.videoId,
            envoi.taille,
            ctx.maintenant,
          );
      } catch (erreur) {
        if (
          !(erreur instanceof ErreurYoutube) &&
          !(erreur instanceof ErreurFournisseur)
        )
          throw erreur;
      }
      return {
        statut: "ENVOYE",
        idExterne: envoi.id,
        note: enPrive
          ? "Envoi vers YouTube commencé, en privé (essai)."
          : "Envoi vers YouTube commencé : la vidéo sera créée à l'heure prévue.",
      };
    } catch (erreur) {
      if (erreur instanceof ErreurYoutube && erreur.code === "ACCES_REFUSE")
        oublierJetonsEnMemoire(ctx.canal.id);
      throw traduire(erreur);
    }
  }

  async function marquerTermine(
    id: string,
    videoId: string,
    taille: bigint,
    maintenant: Date,
  ): Promise<void> {
    await prisma.envoiYoutube.updateMany({
      where: { id, statut: "EN_COURS" },
      data: {
        statut: "TERMINE",
        videoId,
        envoyes: taille,
        termineLe: maintenant,
      },
    });
  }

  async function verifier(ctx: ContexteCible): Promise<ResultatVerification> {
    const envoi = ctx.cible.idExterne
      ? await prisma.envoiYoutube.findUnique({
          where: { id: ctx.cible.idExterne },
        })
      : null;
    if (!envoi) {
      return {
        statut: "ERREUR",
        code: CODE_A_VERIFIER,
        messageClair:
          "La trace de cet envoi est introuvable. Regarde dans YouTube Studio si la vidéo est sur la chaîne avant de relancer.",
      };
    }
    if (envoi.statut === "ANNULE") {
      return {
        statut: "ERREUR",
        code: "ENVOI_RETIRE",
        messageClair:
          "Cet envoi a été retiré avant que la vidéo n'existe sur YouTube.",
      };
    }
    if (envoi.statut === "ECHEC") {
      return {
        statut: "ERREUR",
        code: "YOUTUBE_ECHEC",
        messageClair:
          envoi.message ??
          "L'envoi vers YouTube n'a pas abouti. Rien n'est en ligne. Relance l'envoi.",
      };
    }

    try {
      const { jeton } = await jetonAccesDuCanal(
        ctx.canal.id,
        requeteur,
        ctx.maintenant,
      );

      if (envoi.statut === "EN_COURS") {
        const media = ctx.medias.find((m) => m.type === "VIDEO");
        if (!media) {
          return {
            statut: "ERREUR",
            code: "MEDIA_ATTENDU",
            messageClair:
              "La vidéo de cette publication est introuvable. Rien n'est en ligne.",
          };
        }
        const etatCourant = await avancer(ctx, envoi, media, jeton);
        if (etatCourant.type === "perdu") {
          const message =
            "YouTube a abandonné cet envoi avant la fin (il est resté trop longtemps en attente). Rien n'est en ligne. Relance l'envoi.";
          await prisma.envoiYoutube.updateMany({
            where: { id: envoi.id, statut: "EN_COURS" },
            data: { statut: "ECHEC", message, termineLe: ctx.maintenant },
          });
          return {
            statut: "ERREUR",
            code: "ENVOI_PERDU",
            messageClair: message,
          };
        }
        if (etatCourant.type === "termine")
          await marquerTermine(
            envoi.id,
            etatCourant.videoId,
            envoi.taille,
            ctx.maintenant,
          );
        // Terminé à l'instant : YouTube dira au passage suivant s'il garde la vidéo.
        return { statut: "EN_ATTENTE" };
      }

      // TERMINE : la vidéo existe. YouTube l'a-t-il gardée ?
      const videoId = envoi.videoId ?? "";
      const video = await etatVideo(jeton, videoId, requeteur);
      if (!video || video.traitement === "deleted") {
        return {
          statut: "ERREUR",
          code: "VIDEO_DISPARUE",
          messageClair:
            "La vidéo a bien été envoyée, mais YouTube ne la montre plus sur la chaîne (supprimée). Regarde dans YouTube Studio avant de relancer.",
        };
      }
      if (video.traitement === "rejected" || video.traitement === "failed") {
        return {
          statut: "ERREUR",
          code: "REFUS_YOUTUBE",
          messageClair: `YouTube a refusé la vidéo après l'envoi : ${enClair(video.motif)}. Elle n'est pas visible. Corrige ce point, puis relance l'envoi.`,
          detail: video.motif ?? undefined,
        };
      }
      const studio = `https://studio.youtube.com/video/${videoId}/edit`;
      const miniature = await appliquerMiniature(
        ctx,
        {
          id: videoId,
          traitee: video.traitement === "processed",
          creeeLe: envoi.termineLe,
        },
        jeton,
      );
      if (miniature.type === "plus_tard") return { statut: "EN_ATTENTE" };
      const suite = miniature.note ? ` ${miniature.note}` : "";
      if (envoi.enPrive) {
        return {
          statut: "A_PUBLIER_MANUELLEMENT",
          codeNote: CODE_ESSAI_PRIVE,
          note: `Essai réussi : la vidéo est sur la chaîne, en privé. Personne ne la voit. Pour la publier, change sa visibilité dans YouTube Studio (${studio}) ; sinon supprime-la là-bas.${suite}`,
        };
      }
      const voulue =
        VISIBILITES[ctx.cible.options.youtube?.visibilite ?? "PUBLIQUE"];
      if (video.visibilite !== voulue) {
        return {
          statut: "A_PUBLIER_MANUELLEMENT",
          codeNote: CODE_GARDEE_PRIVEE,
          note: `La vidéo est sur la chaîne, mais YouTube ne lui a pas donné la visibilité demandée. Ouvre-la dans YouTube Studio (${studio}) et règle sa visibilité.${suite}`,
        };
      }
      return {
        statut: "PUBLIE",
        urlPublique: adresseVideo(ctx, videoId),
        ...(miniature.note ? { note: miniature.note } : {}),
      };
    } catch (erreur) {
      if (erreur instanceof ErreurYoutube && erreur.code === "ACCES_REFUSE")
        oublierJetonsEnMemoire(ctx.canal.id);
      const traduite = traduire(erreur);
      // Panne passagère : on redemandera au prochain passage, l'envoi reste où il en est.
      if (!traduite.definitive) return { statut: "EN_ATTENTE" };
      // Refus net pendant l'envoi : rien n'a été créé.
      if (envoi.statut === "EN_COURS") {
        await prisma.envoiYoutube.updateMany({
          where: { id: envoi.id, statut: "EN_COURS" },
          data: {
            statut: "ECHEC",
            message: traduite.messageClair,
            termineLe: ctx.maintenant,
          },
        });
      }
      return {
        statut: "ERREUR",
        code: traduite.code,
        messageClair: traduite.messageClair,
        detail: traduite.detail ?? undefined,
      };
    }
  }

  async function annuler(ctx: ContexteCible): Promise<void> {
    const id = ctx.cible.idExterne;
    if (!id) return;
    const retire = await prisma.envoiYoutube.updateMany({
      where: { id, statut: "EN_COURS" },
      data: {
        statut: "ANNULE",
        termineLe: ctx.maintenant,
        message: "Retiré avant la mise en ligne.",
      },
    });
    const envoi = await prisma.envoiYoutube.findUnique({
      where: { id },
      select: { statut: true, sessionChiffree: true, enPrive: true },
    });
    if (!envoi) return;
    if (retire.count === 1) {
      // L'abandon chez YouTube est une politesse : sans dernier morceau, rien n'existera jamais.
      try {
        const { jeton } = await jetonAccesDuCanal(
          ctx.canal.id,
          requeteur,
          ctx.maintenant,
        );
        await abandonnerEnvoi(
          jeton,
          dechiffrer(envoi.sessionChiffree),
          requeteur,
        );
      } catch {
        // Rien à faire de plus.
      }
      return;
    }
    // Un essai en privé n'est vu de personne : la publication peut être annulée, la vidéo privée reste sur la chaîne.
    if (envoi.statut === "TERMINE" && !envoi.enPrive) {
      throw new ErreurFournisseur({
        code: "DEJA_EN_LIGNE",
        definitive: true,
        messageClair:
          "La vidéo est déjà sur la chaîne : il est trop tard pour la retirer d'ici. Supprime-la ou passe-la en privé dans YouTube Studio.",
      });
    }
  }

  return {
    id: "YOUTUBE",
    nom: "Connexion YouTube",
    delaiPreparationMinutes: DELAI_PREPARATION_YOUTUBE,
    reseaux: ["YOUTUBE"],
    repriseSansRisque: true,
    etat,
    publier,
    verifier,
    annuler,
  };
}

export const fournisseurYoutube: FournisseurPublication =
  creerFournisseurYoutube();
