/**
 * Réseaux, formats et contrôles (contrat, section 5).
 *
 * Table unique qui pilote l'éditeur, les aperçus et les contrôles avant
 * programmation. Tout ce fichier est pur (ni base de données, ni réseau) : il
 * s'utilise aussi bien côté serveur que dans le navigateur.
 *
 *   RESEAUX[reseau]                       libellé, couleur, icône, formats, limites
 *   regleFormat(reseau, format)           règles de médias, titre, options d'un format
 *   texteEffectif(publication, cible)     texte propre au canal, sinon texte commun
 *   controlerCible(entree)                { bloquants, avertissements }
 *   controlerPublication(entree)          idem, par canal et au total
 *   SchemaOptionsCible / lireOptions()    options propres à chaque réseau
 *
 * Les messages sont en français, au tutoiement (ils s'adressent à l'équipe),
 * et disent quoi faire.
 */
import type {
  FormatCible,
  Fournisseur,
  Reseau,
  StatutConnexion,
  TypeMedia,
} from "@myc/planner-prisma";
import { z } from "zod";

import { formatDuree, formatNombre } from "@planner/lib/format";
import { LIBELLES_FORMAT } from "@planner/lib/labels";

// ───────────────────────── Options par réseau ─────────────────────────

const MOTIF_HEURE_LOCALE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Texte libre facultatif : espaces retirés, chaîne vide ramenée à « absent ». */
function texteLibre(max: number) {
  return z
    .string()
    .trim()
    .max(max, `Un des champs dépasse ${max} caractères.`)
    .transform((v) => (v === "" ? undefined : v))
    .optional();
}

const heureLocaleOption = z
  .string()
  .regex(MOTIF_HEURE_LOCALE, "Date attendue au format 2026-12-07T09:00.")
  .optional();

/** Boutons d'action d'une fiche Google. */
export const BOUTONS_GBP = [
  "EN_SAVOIR_PLUS",
  "RESERVER",
  "COMMANDER",
  "ACHETER",
  "S_INSCRIRE",
  "APPELER",
] as const;
export type BoutonGbp = (typeof BOUTONS_GBP)[number];

export const LIBELLES_BOUTON_GBP: Record<BoutonGbp, string> = {
  EN_SAVOIR_PLUS: "En savoir plus",
  RESERVER: "Réserver",
  COMMANDER: "Commander en ligne",
  ACHETER: "Acheter",
  S_INSCRIRE: "S'inscrire",
  APPELER: "Appeler",
};

/** Qui peut voir une publication TikTok. Aucune valeur par défaut : c'est un choix obligatoire. */
export const CONFIDENTIALITES_TIKTOK = [
  "TOUT_LE_MONDE",
  "ABONNES",
  "AMIS",
  "MOI_UNIQUEMENT",
] as const;
export type ConfidentialiteTiktok = (typeof CONFIDENTIALITES_TIKTOK)[number];

export const LIBELLES_CONFIDENTIALITE_TIKTOK: Record<
  ConfidentialiteTiktok,
  string
> = {
  TOUT_LE_MONDE: "Tout le monde",
  ABONNES: "Les abonnés",
  AMIS: "Les amis (abonnés que le compte suit aussi)",
  MOI_UNIQUEMENT: "Moi uniquement",
};

export const VISIBILITES_YOUTUBE = [
  "PUBLIQUE",
  "NON_REPERTORIEE",
  "PRIVEE",
] as const;
export type VisibiliteYoutube = (typeof VISIBILITES_YOUTUBE)[number];

export const LIBELLES_VISIBILITE_YOUTUBE: Record<VisibiliteYoutube, string> = {
  PUBLIQUE: "Publique",
  NON_REPERTORIEE: "Non répertoriée (visible avec le lien)",
  PRIVEE: "Privée",
};

/** Catégories YouTube (identifiants officiels), libellés français. */
export const CATEGORIES_YOUTUBE = [
  { id: "22", libelle: "People et blogs" },
  { id: "27", libelle: "Éducation" },
  { id: "26", libelle: "Vie pratique et style" },
  { id: "24", libelle: "Divertissement" },
  { id: "28", libelle: "Science et technologie" },
  { id: "19", libelle: "Voyages et événements" },
  { id: "10", libelle: "Musique" },
  { id: "17", libelle: "Sport" },
  { id: "1", libelle: "Films et animations" },
  { id: "2", libelle: "Autos et véhicules" },
  { id: "15", libelle: "Animaux" },
  { id: "20", libelle: "Jeux vidéo" },
  { id: "23", libelle: "Humour" },
  { id: "25", libelle: "Actualités et politique" },
  { id: "29", libelle: "Associations et engagement" },
] as const;
const IDS_CATEGORIES_YOUTUBE = CATEGORIES_YOUTUBE.map((c) => c.id) as [
  string,
  ...string[],
];

export const SchemaOptionsGbp = z.object({
  /** Bouton d'action (actualité et événement). */
  bouton: z
    .object({
      type: z.enum(BOUTONS_GBP),
      /** Adresse de destination ; inutile pour « Appeler ». */
      url: texteLibre(2000),
    })
    .optional(),
  /** Début et fin d'un événement ou d'une offre, en heure de la marque. */
  debut: heureLocaleOption,
  fin: heureLocaleOption,
  /** Offre : code promo, conditions et lien pour en profiter. */
  codePromo: texteLibre(58),
  conditions: texteLibre(5000),
  lienOffre: texteLibre(2000),
});

/** Une image de la médiathèque du client, avec son nom gardé pour l'affichage. */
const imageChoisie = z.object({
  mediaId: z.string().trim().min(1).max(40),
  nom: texteLibre(200),
});

/** Volume du son ajouté à une vidéo TikTok, en décibels (0 : volume d'origine du son). */
export const VOLUME_SON_TIKTOK = { min: -60, max: 20 } as const;

/** Listes de la bibliothèque de sons de TikTok Studio, lue dans la fenêtre du compte (`lib/tiktok/sons.ts`). */
export const ONGLETS_SONS_TIKTOK = ["POUR_TOI", "FAVORIS", "ILLIMITE", "RECENT"] as const;
export type OngletSonsTiktok = (typeof ONGLETS_SONS_TIKTOK)[number];

export const LIBELLES_ONGLET_SONS_TIKTOK: Record<OngletSonsTiktok, string> = {
  POUR_TOI: "Pour toi (suggestions de TikTok)",
  FAVORIS: "Favoris du compte",
  ILLIMITE: "Illimité (vidéo seulement)",
  RECENT: "Utilisés récemment",
};

export interface SonTiktok {
  titre: string;
  artiste: string | null;
  dureeSecondes: number | null;
}

export type LectureSons =
  | { etat: "attente" }
  | { etat: "pret"; sons: SonTiktok[] }
  | { etat: "echec"; message: string };


export const SchemaOptionsTiktok = z.object({
  /** Obligatoire avant de programmer ; jamais prérempli. */
  confidentialite: z.enum(CONFIDENTIALITES_TIKTOK).optional(),
  commentaires: z.boolean().optional(),
  duo: z.boolean().optional(),
  collage: z.boolean().optional(),
  /** Déclaration de contenu commercial. */
  contenuCommercial: z.boolean().optional(),
  /** … pour sa propre marque. */
  promotionPropreMarque: z.boolean().optional(),
  /** … pour un partenaire (partenariat rémunéré). */
  partenariatRemunere: z.boolean().optional(),
  contenuGenereParIa: z.boolean().optional(),
  // Réglages de TikTok Studio relevés à blanc le 11 décembre 2026 : seule une fenêtre connectée les pose.
  /** Son de la bibliothèque de TikTok, cherché par son titre exact (et son artiste). */
  musique: z
    .object({
      titre: z.string().trim().min(1, "Donne le titre du son.").max(300, "Le titre du son dépasse 300 caractères."),
      artiste: texteLibre(300),
      /** Vidéo seulement : volume du son, en décibels. Absent ou 0 : volume d'origine. */
      volume: z
        .number()
        .int()
        .min(VOLUME_SON_TIKTOK.min, `TikTok : le volume du son va de ${VOLUME_SON_TIKTOK.min} à ${VOLUME_SON_TIKTOK.max} dB.`)
        .max(VOLUME_SON_TIKTOK.max, `TikTok : le volume du son va de ${VOLUME_SON_TIKTOK.min} à ${VOLUME_SON_TIKTOK.max} dB.`)
        .optional(),
      /** Vidéo seulement : le son d'origine de la vidéo est coupé, il ne reste que le son choisi. */
      couperSonVideo: z.boolean().optional(),
    })
    .optional(),
  /** Vidéo : image de couverture, choisie dans la médiathèque du client. */
  couverture: imageChoisie.optional(),
  /** Lieu, par son nom exact tel que TikTok le propose ; « Nom • précision » départage deux lieux du même nom. */
  lieu: texteLibre(160),
  /** Vidéo : texte posé sur la vidéo. */
  texteSurVideo: texteLibre(200),
  /** Vidéo : « Contrôle du public », réservée aux 18 ans et plus. */
  reserveAdultes: z.boolean().optional(),
});

/** Langues proposées pour une vidéo YouTube (codes de langue), libellés français. */
export const LANGUES_YOUTUBE = [
  { id: "fr", libelle: "Français" },
  { id: "de", libelle: "Allemand" },
  { id: "it", libelle: "Italien" },
  { id: "en", libelle: "Anglais" },
  { id: "es", libelle: "Espagnol" },
  { id: "pt", libelle: "Portugais" },
  { id: "nl", libelle: "Néerlandais" },
] as const;
const IDS_LANGUES_YOUTUBE = LANGUES_YOUTUBE.map((langue) => langue.id) as [
  (typeof LANGUES_YOUTUBE)[number]["id"],
  ...(typeof LANGUES_YOUTUBE)[number]["id"][],
];

export const LICENCES_YOUTUBE = ["STANDARD", "CREATIVE_COMMONS"] as const;
export type LicenceYoutube = (typeof LICENCES_YOUTUBE)[number];
export const LIBELLES_LICENCE_YOUTUBE: Record<LicenceYoutube, string> = {
  STANDARD: "Licence YouTube standard",
  CREATIVE_COMMONS: "Creative Commons (réutilisation permise)",
};

export const SchemaOptionsYoutube = z.object({
  visibilite: z.enum(VISIBILITES_YOUTUBE).optional(),
  /** Déclaration « promotion rémunérée » : oui, non, ou rien de déclaré (absent). */
  promotionRemuneree: z.boolean().optional(),
  /** Langue de la vidéo (titre, description et piste son). */
  langue: z.enum(IDS_LANGUES_YOUTUBE).optional(),
  /** Jour du tournage, au format 2026-12-07. */
  dateEnregistrement: z
    .string()
    .trim()
    .regex(
      /^\d{4}-\d{2}-\d{2}$/,
      "La date d'enregistrement s'écrit ainsi : 2026-12-07.",
    )
    .refine(
      (jour) => !Number.isNaN(Date.parse(`${jour}T00:00:00.000Z`)),
      "Cette date d'enregistrement n'existe pas.",
    )
    .optional(),
  licence: z.enum(LICENCES_YOUTUBE).optional(),
  /** false : la vidéo ne peut pas être intégrée sur un autre site. */
  integration: z.boolean().optional(),
  /** false : la vidéo sort sans prévenir les abonnés. */
  notifierAbonnes: z.boolean().optional(),
  publicEnfants: z.boolean().optional(),
  categorie: z.enum(IDS_CATEGORIES_YOUTUBE).optional(),
  /** Mots-clés de la vidéo, jamais affichés (longueur totale : `longueurMotsCles`). */
  motsCles: z
    .array(
      z
        .string()
        .trim()
        .min(2, "Un mot-clé YouTube fait au moins 2 caractères.")
        .max(100, "Un mot-clé YouTube fait 100 caractères au plus.")
        .regex(
          /^[^<>,]+$/,
          "Un mot-clé YouTube ne contient ni virgule, ni les signes < et >.",
        ),
    )
    .max(200)
    .optional(),
  /** Miniature : une image JPEG ou PNG de la médiathèque du client. */
  miniature: imageChoisie.optional(),
  /** Déclaration « contenu modifié ou synthétique ». */
  contenuGenereParIa: z.boolean().optional(),
});

/** Longueur totale des mots-clés d'une vidéo, comptée par `longueurMotsCles`. */
export const MOTS_CLES_YOUTUBE_MAX = 500;

/** Longueur comme YouTube la compte : virgules comprises, et deux guillemets par mot-clé qui contient une espace. */
export function longueurMotsCles(motsCles: readonly string[]): number {
  return motsCles.reduce(
    (somme, mot) => somme + mot.length + (/\s/.test(mot) ? 2 : 0),
    Math.max(0, motsCles.length - 1),
  );
}

/** Un compte Instagram, sans le « @ » : lettres, chiffres, points et tirets bas. */
const compteInstagram = z
  .string()
  .trim()
  .transform((valeur) => valeur.replace(/^@+/, "").toLowerCase())
  .pipe(
    z
      .string()
      .regex(
        /^[a-z0-9._]{1,30}$/,
        "Un compte Instagram s'écrit sans espace : lettres, chiffres, points et tirets bas.",
      ),
  );

/** La description d'une image pour les lecteurs d'écran, rattachée au média (elle le suit si l'ordre change). */
const texteAlternatif = z.object({
  mediaId: z.string().trim().min(1).max(40),
  texte: z
    .string()
    .trim()
    .min(1)
    .max(1000, "Un texte alternatif fait 1 000 caractères au plus."),
});
export type TexteAlternatif = z.infer<typeof texteAlternatif>;
export const TEXTE_ALTERNATIF_MAX = 1000;

const identifiantPage = z
  .string()
  .trim()
  .regex(
    /^\d{5,25}$/,
    "L'identifiant d'une page Facebook ne contient que des chiffres.",
  );

/** Réglages communs à Instagram et à Facebook. */
const REGLAGES_COMMUNS_META = {
  /**
   * Lieu. `id` : une page Facebook qui a une adresse, ce que demande la connexion officielle Meta.
   * `nom` : ce qu'une fenêtre connectée tape dans la recherche de lieu (« Genève »). L'un des deux au moins.
   */
  lieu: z
    .object({ id: identifiantPage.optional(), nom: texteLibre(200) })
    .refine((lieu) => Boolean(lieu.id || lieu.nom), "Donne le nom du lieu ou l'identifiant de sa page.")
    .optional(),
};

/** Reel à l'essai : montré d'abord aux personnes qui ne suivent pas le compte. */
export const ESSAIS_REEL = ["MANUEL", "AUTOMATIQUE"] as const;
/** Recadrages qu'Instagram propose au dépôt d'un média (bouton « Sélectionner un format »). */
export const RECADRAGES_INSTAGRAM = ["ORIGINAL", "CARRE", "PORTRAIT", "PAYSAGE"] as const;
export type EssaiReel = (typeof ESSAIS_REEL)[number];

export const LIBELLES_ESSAI_REEL: Record<EssaiReel, string> = {
  MANUEL: "À l'essai : je déciderai moi-même de le montrer aux abonnés",
  AUTOMATIQUE: "À l'essai : montré aux abonnés tout seul s'il marche bien",
};

export const COLLABORATEURS_INSTAGRAM_MAX = 3;
export const PERSONNES_INSTAGRAM_MAX = 20;

export const SchemaOptionsInstagram = z.object({
  /** Reel : le montrer aussi dans le fil du compte. */
  partagerDansLeFil: z.boolean().optional(),
  /** Comptes invités comme coauteurs (ils doivent accepter l'invitation). */
  collaborateurs: z
    .array(compteInstagram)
    .max(
      COLLABORATEURS_INSTAGRAM_MAX,
      `Instagram accepte ${COLLABORATEURS_INSTAGRAM_MAX} collaborateurs au plus.`,
    )
    .optional(),
  /**
   * Personnes identifiées. `image` : rang du média concerné (1 = le premier) ;
   * `x` et `y` : place de l'étiquette sur l'image, de 0 à 1 depuis le coin haut gauche.
   */
  personnes: z
    .array(
      z.object({
        compte: compteInstagram,
        image: z.number().int().min(1).max(20).optional(),
        x: z.number().min(0).max(1).optional(),
        y: z.number().min(0).max(1).optional(),
      }),
    )
    .max(
      PERSONNES_INSTAGRAM_MAX,
      `Instagram accepte ${PERSONNES_INSTAGRAM_MAX} personnes identifiées au plus.`,
    )
    .optional(),
  /** Texte alternatif des images, une ligne par média décrit. */
  textesAlternatifs: z.array(texteAlternatif).max(20).optional(),
  /** Reel : image de couverture (une image de la médiathèque du client) ou instant de la vidéo. */
  couverture: z
    .object({
      mediaId: z.string().trim().min(1).max(40).optional(),
      /** Nom du média, gardé pour l'affichage. */
      nom: texteLibre(200),
      secondes: z.number().min(0).max(900).optional(),
    })
    .optional(),
  /** Reel : nom donné au son d'origine. */
  nomAudio: texteLibre(80),
  /** false : les commentaires sont coupés dès la mise en ligne. */
  commentaires: z.boolean().optional(),
  /** Recadrage au dépôt (carré 1:1, portrait 4:5 ou 9:16, paysage 16:9) : seule une fenêtre connectée le pose. Absent : format d'origine. */
  recadrage: z.enum(RECADRAGES_INSTAGRAM).optional(),
  /** Reel à l'essai. */
  essai: z.enum(ESSAIS_REEL).optional(),
  /** Étiquette « Partenariat rémunéré ». */
  partenariatRemunere: z.boolean().optional(),
  /** Déclaration « contenu généré par IA ». */
  contenuGenereParIa: z.boolean().optional(),
  /** Reel : musique du catalogue que Meta ouvre aux outils (lib/meta/musique.ts). */
  musique: z
    .object({
      id: z
        .string()
        .trim()
        .regex(
          /^\d{3,40}$/,
          "Cette musique n'est pas reconnue. Choisis-la dans la recherche.",
        ),
      titre: texteLibre(300),
      artiste: texteLibre(300),
      /** De 1 à 100 ; absent : 100. */
      volumeMusique: z.number().int().min(1).max(100).optional(),
      volumeVideo: z.number().int().min(1).max(100).optional(),
    })
    .optional(),
  ...REGLAGES_COMMUNS_META,
});

/** Libellés des recadrages qu'Instagram propose au dépôt d'un média. */
export const LIBELLES_RECADRAGE_INSTAGRAM: Record<
  (typeof RECADRAGES_INSTAGRAM)[number],
  string
> = {
  ORIGINAL: "format d'origine",
  CARRE: "carré (1:1)",
  PORTRAIT: "portrait (4:5, ou 9:16 pour une vidéo)",
  PAYSAGE: "paysage (16:9)",
};

/** Recherche de musique (lib/meta/musique.ts) : catalogue de titres, ou sons créés par des comptes. */
export const TYPES_MUSIQUE = ["MUSIQUE", "SON_ORIGINAL"] as const;
export type TypeMusique = (typeof TYPES_MUSIQUE)[number];

export interface MusiqueTrouvee {
  id: string;
  titre: string;
  artiste: string | null;
  dureeSecondes: number | null;
  /** Adresse https du son à écouter, si Meta en donne une. */
  extrait: string | null;
}

export const COLLABORATEURS_FACEBOOK_MAX = 10;
/** Sur un profil, la rédaction de Facebook n'accepte que cinq invitations. */
export const COLLABORATEURS_PROFIL_FACEBOOK_MAX = 5;
export const PERSONNES_FACEBOOK_MAX = 10;

export const SchemaOptionsFacebook = z.object({
  ...REGLAGES_COMMUNS_META,
  /** Vidéo ou Reel : image de couverture, de la médiathèque du client. */
  couverture: imageChoisie.optional(),
  /** Reel : pages invitées comme coautrices (identifiants de pages). */
  collaborateurs: z
    .array(identifiantPage)
    .max(
      COLLABORATEURS_FACEBOOK_MAX,
      `Facebook accepte ${COLLABORATEURS_FACEBOOK_MAX} invitations au plus.`,
    )
    .optional(),
  /** Reel : déclaration « contenu généré par IA ». */
  contenuGenereParIa: z.boolean().optional(),
  /** Texte alternatif des images, une ligne par média décrit. */
  textesAlternatifs: z.array(texteAlternatif).max(10).optional(),
  /** Page, par une fenêtre connectée : humeur telle que Facebook la nomme (« heureux »). */
  humeur: texteLibre(60),
  /** Page, par une fenêtre connectée : bouton « Recevoir des messages » sous la publication. */
  boutonMessages: z.boolean().optional(),
  /** Page, par une fenêtre connectée : la publication est aussi partagée en story. */
  partagerEnStory: z.boolean().optional(),
  /**
   * Reel d'une page, par une fenêtre connectée : musique du catalogue de Meta. La fenêtre la cherche
   * par son titre exact (et son artiste) dans l'écran « Modifier » de Meta Business Suite.
   */
  musique: z
    .object({
      id: z
        .string()
        .trim()
        .regex(/^[0-9]{3,40}$/, "Cette musique n'est pas reconnue. Choisis-la dans la recherche.")
        .optional(),
      titre: z
        .string()
        .trim()
        .min(1, "Donne le titre de la musique.")
        .max(300, "Le titre de la musique dépasse 300 caractères."),
      artiste: texteLibre(300),
      /** De 0 à 100 ; absent : 100. */
      volumeMusique: z.number().int().min(0).max(100).optional(),
      volumeVideo: z.number().int().min(0).max(100).optional(),
    })
    .optional(),
  /** Reel d'une page, par une fenêtre connectée : recadrage automatique en 9:16 d'une vidéo qui n'est pas verticale. */
  recadrageIntelligent: z.boolean().optional(),
  /** Reel d'une page, par une fenêtre connectée : texte posé sur la vidéo. */
  texteSurVideo: texteLibre(200),
  /** Reel d'une page, par une fenêtre connectée : « Optimisations audio » (bruit de fond retiré). */
  optimisationAudio: z.boolean().optional(),
  /** Page, par une fenêtre connectée : pages ou personnes identifiées sur la première photo, par leur nom exact. */
  personnes: z
    .array(z.string().trim().min(1).max(100))
    .max(
      PERSONNES_FACEBOOK_MAX,
      `Facebook : ${PERSONNES_FACEBOOK_MAX} identifications au plus.`,
    )
    .optional(),
});

// ── LinkedIn ──
// Réglages de la fenêtre de rédaction de LinkedIn, relevés à blanc le 10 décembre 2026
// (page « Make Your Com » et profil personnel). La fenêtre connectée les pose tous.

/** Qui voit le post. « RELATIONS » n'existe que sur un profil personnel. */
export const AUDIENCES_LINKEDIN = ["TOUS", "RELATIONS"] as const;
export type AudienceLinkedin = (typeof AUDIENCES_LINKEDIN)[number];
export const LIBELLES_AUDIENCE_LINKEDIN: Record<AudienceLinkedin, string> = {
  TOUS: "Tout le monde",
  RELATIONS: "Relations uniquement (profil personnel)",
};

/** Qui peut commenter. « RELATIONS » n'existe que sur un profil personnel. */
export const COMMENTAIRES_LINKEDIN = ["TOUS", "RELATIONS", "AUCUN"] as const;
export type CommentairesLinkedin = (typeof COMMENTAIRES_LINKEDIN)[number];
export const LIBELLES_COMMENTAIRES_LINKEDIN: Record<CommentairesLinkedin, string> = {
  TOUS: "Tout le monde",
  RELATIONS: "Relations uniquement (profil personnel)",
  AUCUN: "Commentaires désactivés",
};

/** Proportions que LinkedIn propose dans « Modifier » une image. */
export const RECADRAGES_LINKEDIN = ["ORIGINAL", "CARRE", "PORTRAIT", "BANDEAU", "PAYSAGE"] as const;
export type RecadrageLinkedin = (typeof RECADRAGES_LINKEDIN)[number];
export const LIBELLES_RECADRAGE_LINKEDIN: Record<RecadrageLinkedin, string> = {
  ORIGINAL: "format d'origine",
  CARRE: "carré (1:1)",
  PORTRAIT: "portrait (3:4)",
  BANDEAU: "bandeau (4:1)",
  PAYSAGE: "paysage (16:9)",
};

export const DUREES_SONDAGE_LINKEDIN = ["1_JOUR", "3_JOURS", "1_SEMAINE", "2_SEMAINES"] as const;
export type DureeSondageLinkedin = (typeof DUREES_SONDAGE_LINKEDIN)[number];
export const LIBELLES_DUREE_SONDAGE_LINKEDIN: Record<DureeSondageLinkedin, string> = {
  "1_JOUR": "1 jour",
  "3_JOURS": "3 jours",
  "1_SEMAINE": "1 semaine",
  "2_SEMAINES": "2 semaines",
};

export const COLLABORATEURS_LINKEDIN_MAX = 5;
export const MENTIONS_LINKEDIN_MAX = 20;
export const PERSONNES_LINKEDIN_MAX = 10;
export const SONDAGE_LINKEDIN = { question: 140, choix: 30, min: 2, max: 4 } as const;

/**
 * Nom d'un membre ou d'une page, tel que LinkedIn l'affiche. Pour départager deux homonymes, un bout du
 * titre affiché par LinkedIn suit le nom après « • » : « Marie Dupont • Directrice ».
 */
const nomLinkedin = z.string().trim().min(1).max(160);

/** Le nom seul, sans la précision qui départage les homonymes. */
export function nomSeulLinkedin(saisie: string): string {
  return saisie.split("•")[0].trim();
}

export const SchemaOptionsLinkedin = z.object({
  audience: z.enum(AUDIENCES_LINKEDIN).optional(),
  commentaires: z.enum(COMMENTAIRES_LINKEDIN).optional(),
  /** Mention « Partenariat de marque » sous le nom de l'auteur. */
  partenariatDeMarque: z.boolean().optional(),
  /** Membres ou pages invités comme co-auteurs du post. */
  collaborateurs: z
    .array(nomLinkedin)
    .max(COLLABORATEURS_LINKEDIN_MAX, `LinkedIn accepte ${COLLABORATEURS_LINKEDIN_MAX} collaborateurs au plus.`)
    .optional(),
  /** Noms écrits « @Nom » dans le texte, à transformer en vraies mentions cliquables. */
  mentions: z
    .array(nomLinkedin)
    .max(MENTIONS_LINKEDIN_MAX, `${MENTIONS_LINKEDIN_MAX} mentions au plus.`)
    .optional(),
  /** Membres ou pages identifiés sur la première image. */
  personnes: z
    .array(nomLinkedin)
    .max(PERSONNES_LINKEDIN_MAX, `${PERSONNES_LINKEDIN_MAX} personnes identifiées au plus.`)
    .optional(),
  textesAlternatifs: z.array(texteAlternatif).max(20).optional(),
  /** Proportions appliquées à chaque image. */
  recadrage: z.enum(RECADRAGES_LINKEDIN).optional(),
  /** Vidéo : sous-titres générés par LinkedIn (activés par défaut chez LinkedIn). */
  sousTitresAutomatiques: z.boolean().optional(),
  /** Vidéo : image de miniature, prise dans la médiathèque du client. */
  miniature: imageChoisie.optional(),
  /** Sondage : se publie sans image ni vidéo. */
  sondage: z
    .object({
      question: z.string().trim().min(1, "Écris la question du sondage.").max(SONDAGE_LINKEDIN.question, `La question d'un sondage fait ${SONDAGE_LINKEDIN.question} caractères au plus.`),
      choix: z
        .array(z.string().trim().min(1, "Un choix du sondage est vide.").max(SONDAGE_LINKEDIN.choix, `Un choix de sondage fait ${SONDAGE_LINKEDIN.choix} caractères au plus.`))
        .min(SONDAGE_LINKEDIN.min, "Un sondage demande au moins 2 choix.")
        .max(SONDAGE_LINKEDIN.max, "Un sondage accepte 4 choix au plus."),
      duree: z.enum(DUREES_SONDAGE_LINKEDIN).optional(),
    })
    .optional(),
});

/** Longueurs conseillées par Google pour le titre et la description montrés dans ses résultats. */
export const TITRE_GOOGLE_CONSEILLE = 60;
export const DESCRIPTION_GOOGLE_CONSEILLEE = 160;

export const SchemaOptionsSiteWeb = z.object({
  /** Corps de l'article, en texte mis en forme (repères de lib/blog/mise-en-forme.ts). */
  corps: texteLibre(100_000),
  /** Fin de l'adresse de l'article (« mon-article »). Vide : tirée du titre. */
  adresse: texteLibre(120),
  /** Rubrique montrée sur l'article (« Stratégie », « Acquisition »…). */
  categorie: texteLibre(40),
  /** Image de couverture : un média de la publication. Vide : sa première image. */
  couverture: z.object({ mediaId: z.string().min(1) }).optional(),
  /** Description de l'image de couverture, pour les lecteurs d'écran et pour Google. */
  texteCouverture: texteLibre(200),
  /** Titre montré dans Google. Vide : le titre de l'article. */
  titreGoogle: texteLibre(120),
  /** Description montrée dans Google. Vide : le résumé, sinon le début de l'article. */
  descriptionGoogle: texteLibre(320),
});

/**
 * Options d'une cible, rangées par réseau. Une cible ne remplit que le bloc de
 * son réseau ; LinkedIn n'a aucune option (le titre d'un document est celui de la cible).
 */
export const SchemaOptionsCible = z.object({
  gbp: SchemaOptionsGbp.optional(),
  tiktok: SchemaOptionsTiktok.optional(),
  youtube: SchemaOptionsYoutube.optional(),
  instagram: SchemaOptionsInstagram.optional(),
  facebook: SchemaOptionsFacebook.optional(),
  linkedin: SchemaOptionsLinkedin.optional(),
  siteWeb: SchemaOptionsSiteWeb.optional(),
});

export type OptionsGbp = z.infer<typeof SchemaOptionsGbp>;
export type OptionsTiktok = z.infer<typeof SchemaOptionsTiktok>;
export type OptionsYoutube = z.infer<typeof SchemaOptionsYoutube>;
export type OptionsInstagram = z.infer<typeof SchemaOptionsInstagram>;
export type OptionsFacebook = z.infer<typeof SchemaOptionsFacebook>;
export type OptionsLinkedin = z.infer<typeof SchemaOptionsLinkedin>;
export type OptionsSiteWeb = z.infer<typeof SchemaOptionsSiteWeb>;
export type OptionsCible = z.infer<typeof SchemaOptionsCible>;

/** Lit des options venues de la base (colonne JSON) ; objet vide si elles sont illisibles. */
export function lireOptions(valeur: unknown): OptionsCible {
  if (valeur === null || valeur === undefined) return {};
  const lu = SchemaOptionsCible.safeParse(valeur);
  return lu.success ? lu.data : {};
}

const BLOC_OPTIONS: Partial<Record<Reseau, keyof OptionsCible>> = {
  GBP: "gbp",
  TIKTOK: "tiktok",
  YOUTUBE: "youtube",
  INSTAGRAM: "instagram",
  FACEBOOK: "facebook",
  LINKEDIN: "linkedin",
  SITE_WEB: "siteWeb",
};

/** Une valeur d'option qui ne dit rien : absente, liste vide, objet sans contenu. */
function estVide(valeur: unknown): boolean {
  if (valeur === undefined || valeur === null) return true;
  if (Array.isArray(valeur)) return valeur.length === 0;
  if (typeof valeur === "object")
    return Object.values(valeur as object).every((v) => v === undefined);
  return false;
}

/**
 * Ne garde que le bloc d'options du réseau de la cible ; null s'il n'y a rien
 * à enregistrer (réseau sans option, bloc vide).
 */
export function optionsDuReseau(
  reseau: Reseau,
  options: OptionsCible | null | undefined,
): OptionsCible | null {
  const cle = BLOC_OPTIONS[reseau];
  if (!cle || !options) return null;
  const bloc = options[cle];
  if (!bloc) return null;
  const rempli = Object.entries(bloc).filter(([, v]) => !estVide(v));
  if (rempli.length === 0) return null;
  return { [cle]: Object.fromEntries(rempli) } as OptionsCible;
}

/**
 * Options copiées chez un autre client : ce qui désigne un média, un lieu ou
 * un partenaire du premier client ne suit pas.
 */
export function optionsPourAutreClient(options: OptionsCible): OptionsCible {
  const copie = { ...options };
  if (copie.instagram) {
    copie.instagram = {
      ...copie.instagram,
      couverture: undefined,
      textesAlternatifs: undefined,
      collaborateurs: undefined,
      personnes: undefined,
      lieu: undefined,
    };
  }
  if (copie.facebook) {
    copie.facebook = {
      ...copie.facebook,
      couverture: undefined,
      textesAlternatifs: undefined,
      collaborateurs: undefined,
      lieu: undefined,
    };
  }
  if (copie.youtube) copie.youtube = { ...copie.youtube, miniature: undefined };
  if (copie.tiktok) copie.tiktok = { ...copie.tiktok, couverture: undefined, lieu: undefined };
  if (copie.linkedin) {
    copie.linkedin = { ...copie.linkedin, miniature: undefined, textesAlternatifs: undefined, collaborateurs: undefined, personnes: undefined };
  }
  // Un article copié chez un autre client ne garde ni son image de couverture ni son adresse.
  if (copie.siteWeb) copie.siteWeb = { ...copie.siteWeb, couverture: undefined, adresse: undefined };
  return copie;
}

/** Groupes d'options qu'un format propose dans l'éditeur. */
export type CleOption =
  | "boutonAction"
  | "datesEvenement"
  | "offre"
  | "confidentialite"
  | "interactions"
  | "contenuCommercial"
  | "contenuGenereParIa"
  | "visibilite"
  | "publicEnfants"
  | "categorie"
  | "partagerDansLeFil"
  | "collaborateurs"
  | "personnes"
  | "textesAlternatifs"
  | "couvertureReel"
  | "nomAudio"
  | "commentairesInstagram"
  | "recadrageInstagram"
  | "reelAEssai"
  | "declarationsInstagram"
  | "musique"
  | "lieu"
  | "couvertureFacebook"
  | "collaborateursFacebook"
  | "contenuIaFacebook"
  | "fenetreFacebook"
  | "identificationFacebook"
  | "montageReelFacebook"
  | "sonTiktok"
  | "couvertureTiktok"
  | "lieuTiktok"
  | "texteSurVideoTiktok"
  | "publicAdulteTiktok"
  | "reglagesLinkedin"
  | "collaborateursLinkedin"
  | "mentionsLinkedin"
  | "imagesLinkedin"
  | "videoLinkedin"
  | "sondageLinkedin"
  | "motsCles"
  | "miniature"
  | "contenuIaYoutube"
  | "diffusionYoutube"
  | "corpsArticle";

// ───────────────────────── Table des réseaux ─────────────────────────

export interface RegleMedias {
  min: number;
  max: number;
  /** Types acceptés. */
  types: readonly TypeMedia[];
  /** Une vidéo se publie seule, sans autre média. */
  videoSeule?: boolean;
  /** Images acceptées seulement en JPEG. */
  imagesJpeg?: boolean;
  /** Durée maximale d'une vidéo, en secondes. */
  dureeMaxSecondes?: number;
  /** Vidéo verticale ou carrée exigée. */
  vertical?: boolean;
}

/** `obligatoire` : il faut un texte ; `texte_ou_media` : l'un des deux ; `facultatif`. */
export type ExigenceTexte = "obligatoire" | "texte_ou_media" | "facultatif";

export interface RegleFormat {
  medias: RegleMedias;
  texte: ExigenceTexte;
  /** Le texte est-il publié ? (faux pour une story) */
  textePublie: boolean;
  titreObligatoire: boolean;
  /** Le titre est proposé sans être exigé (document LinkedIn). */
  titrePropose?: boolean;
  options: readonly CleOption[];
  /** Message quand il manque des médias. */
  messageManquant: string;
  /** Message quand il y a trop de médias (sinon message générique). */
  messageTrop?: string;
  /** Phrase d'aide affichée sous le choix du format. */
  aide: string;
}

/** Icônes Lucide des réseaux (génériques : aucune marque déposée n'est reproduite). */
export type IconeReseau =
  | "ThumbsUp"
  | "Camera"
  | "BriefcaseBusiness"
  | "Music2"
  | "SquarePlay"
  | "MapPin"
  | "Globe";

export interface DefinitionReseau {
  libelle: string;
  /** Formes pour les phrases : « de LinkedIn », « sur la fiche Google »… */
  sujet: string;
  de: string;
  sur: string;
  /** Couleur de la charte du réseau (hexadécimal). */
  couleur: string;
  /** Couleur lisible posée sur `couleur` (icône, texte). */
  couleurTexte: string;
  /** Nom d'icône Lucide (voir components/commun/pastille-reseau.tsx). */
  icone: IconeReseau;
  formats: readonly FormatCible[];
  formatParDefaut: FormatCible;
  /** Longueur maximale du texte ; null = pas de limite. */
  texteMax: number | null;
  /** Nom du champ de texte dans les phrases (« Le texte », « La description »). */
  nomTexte: string;
  hashtagsMax: number | null;
  /** Longueur maximale du titre ; null = le réseau n'a pas de titre. */
  titreMax: number | null;
  /** Le premier commentaire est-il publié sur ce réseau ? */
  premierCommentaire: boolean;
  regles: Partial<Record<FormatCible, RegleFormat>>;
}

const IMAGE_OU_VIDEO = ["IMAGE", "VIDEO"] as const;
const VIDEO = ["VIDEO"] as const;
const IMAGE = ["IMAGE"] as const;

const GBP_MEDIAS: RegleMedias = { min: 0, max: 1, types: IMAGE };

export const RESEAUX: Record<Reseau, DefinitionReseau> = {
  FACEBOOK: {
    libelle: "Facebook",
    sujet: "Facebook",
    de: "de Facebook",
    sur: "sur Facebook",
    couleur: "#1877F2",
    couleurTexte: "#FFFFFF",
    icone: "ThumbsUp",
    formats: ["PUBLICATION", "REEL", "STORY"],
    formatParDefaut: "PUBLICATION",
    texteMax: 63_206,
    nomTexte: "Le texte",
    hashtagsMax: null,
    titreMax: null,
    premierCommentaire: true,
    regles: {
      PUBLICATION: {
        medias: { min: 0, max: 10, types: IMAGE_OU_VIDEO, videoSeule: true },
        texte: "texte_ou_media",
        textePublie: true,
        titreObligatoire: false,
        options: [
          "textesAlternatifs",
          "couvertureFacebook",
          "collaborateursFacebook",
          "lieu",
          "fenetreFacebook",
          "identificationFacebook",
        ],
        messageManquant: "Facebook demande un texte, une image ou une vidéo.",
        aide: "Texte seul, jusqu'à 10 images, ou une vidéo.",
      },
      REEL: {
        medias: { min: 1, max: 1, types: VIDEO },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: false,
        options: [
          "couvertureFacebook",
          "collaborateursFacebook",
          "lieu",
          "contenuIaFacebook",
          "fenetreFacebook",
          "montageReelFacebook",
        ],
        messageManquant: "Un Reel Facebook demande une vidéo.",
        aide: "Une vidéo verticale.",
      },
      STORY: {
        medias: { min: 1, max: 1, types: IMAGE_OU_VIDEO },
        texte: "facultatif",
        textePublie: false,
        titreObligatoire: false,
        options: [],
        messageManquant: "Une story Facebook demande une image ou une vidéo.",
        aide: "Une image ou une vidéo verticale, visible 24 heures. Le texte n'est pas publié.",
      },
    },
  },
  INSTAGRAM: {
    libelle: "Instagram",
    sujet: "Instagram",
    de: "d'Instagram",
    sur: "sur Instagram",
    couleur: "#E1306C",
    couleurTexte: "#FFFFFF",
    icone: "Camera",
    formats: ["PUBLICATION", "CARROUSEL", "REEL", "STORY"],
    formatParDefaut: "PUBLICATION",
    texteMax: 2_200,
    nomTexte: "Le texte",
    hashtagsMax: 30,
    titreMax: null,
    premierCommentaire: true,
    regles: {
      PUBLICATION: {
        medias: { min: 1, max: 1, types: IMAGE_OU_VIDEO, imagesJpeg: true },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: false,
        options: [
          "collaborateurs",
          "personnes",
          "textesAlternatifs",
          "lieu",
          "commentairesInstagram",
          "recadrageInstagram",
          "declarationsInstagram",
        ],
        messageManquant: "Instagram demande au moins une image ou une vidéo.",
        messageTrop:
          "Une publication Instagram simple ne prend qu'un seul média. Choisis le format Carrousel pour en mettre plusieurs.",
        aide: "Une image (JPEG) ou une vidéo.",
      },
      CARROUSEL: {
        medias: { min: 2, max: 20, types: IMAGE_OU_VIDEO, imagesJpeg: true },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: false,
        options: [
          "collaborateurs",
          "personnes",
          "textesAlternatifs",
          "lieu",
          "commentairesInstagram",
          "recadrageInstagram",
          "declarationsInstagram",
        ],
        messageManquant:
          "Un carrousel Instagram demande au moins 2 images ou vidéos.",
        aide: "De 2 à 20 images (JPEG) ou vidéos, à faire défiler.",
      },
      REEL: {
        medias: { min: 1, max: 1, types: VIDEO },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: false,
        options: [
          "partagerDansLeFil",
          "couvertureReel",
          "musique",
          "nomAudio",
          "collaborateurs",
          "personnes",
          "lieu",
          "commentairesInstagram",
          "recadrageInstagram",
          "reelAEssai",
          "declarationsInstagram",
        ],
        messageManquant: "Un Reel Instagram demande une vidéo.",
        aide: "Une vidéo verticale.",
      },
      STORY: {
        medias: { min: 1, max: 1, types: IMAGE_OU_VIDEO, imagesJpeg: true },
        texte: "facultatif",
        textePublie: false,
        titreObligatoire: false,
        options: [],
        messageManquant: "Une story Instagram demande une image ou une vidéo.",
        aide: "Une image (JPEG) ou une vidéo verticale, visible 24 heures. Le texte n'est pas publié.",
      },
    },
  },
  LINKEDIN: {
    libelle: "LinkedIn",
    sujet: "LinkedIn",
    de: "de LinkedIn",
    sur: "sur LinkedIn",
    couleur: "#0A66C2",
    couleurTexte: "#FFFFFF",
    icone: "BriefcaseBusiness",
    formats: ["PUBLICATION", "DOCUMENT"],
    formatParDefaut: "PUBLICATION",
    texteMax: 3_000,
    nomTexte: "Le texte",
    hashtagsMax: null,
    // Seul un document a un titre.
    titreMax: 100,
    premierCommentaire: true,
    regles: {
      PUBLICATION: {
        medias: { min: 0, max: 20, types: IMAGE_OU_VIDEO, videoSeule: true },
        texte: "texte_ou_media",
        textePublie: true,
        titreObligatoire: false,
        options: ["reglagesLinkedin", "collaborateursLinkedin", "mentionsLinkedin", "imagesLinkedin", "videoLinkedin", "sondageLinkedin"],
        messageManquant: "LinkedIn demande un texte, une image ou une vidéo.",
        aide: "Texte seul, de 1 à 20 images, une vidéo, ou un sondage.",
      },
      DOCUMENT: {
        medias: { min: 1, max: 1, types: ["DOCUMENT"] },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: false,
        titrePropose: true,
        options: [],
        messageManquant: "Un document LinkedIn demande un fichier PDF.",
        aide: "Un fichier PDF, à feuilleter page par page. Sans titre, LinkedIn affiche le nom du fichier.",
      },
    },
  },
  TIKTOK: {
    libelle: "TikTok",
    sujet: "TikTok",
    de: "de TikTok",
    sur: "sur TikTok",
    couleur: "#FE2C55",
    couleurTexte: "#FFFFFF",
    icone: "Music2",
    formats: ["VIDEO", "CARROUSEL"],
    formatParDefaut: "VIDEO",
    texteMax: 2_200,
    nomTexte: "Le texte",
    hashtagsMax: null,
    titreMax: null,
    premierCommentaire: false,
    regles: {
      VIDEO: {
        medias: { min: 1, max: 1, types: VIDEO },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: false,
        options: [
          "confidentialite",
          "interactions",
          "contenuCommercial",
          "contenuGenereParIa",
          "sonTiktok",
          "texteSurVideoTiktok",
          "couvertureTiktok",
          "lieuTiktok",
          "publicAdulteTiktok",
        ],
        messageManquant: "TikTok demande une vidéo.",
        aide: "Une vidéo verticale.",
      },
      CARROUSEL: {
        medias: { min: 2, max: 35, types: IMAGE },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: false,
        options: [
          "confidentialite",
          "interactions",
          "contenuCommercial",
          "contenuGenereParIa",
          "sonTiktok",
          "lieuTiktok",
        ],
        messageManquant: "Un carrousel TikTok demande au moins 2 images.",
        aide: "De 2 à 35 images, à faire défiler.",
      },
    },
  },
  YOUTUBE: {
    libelle: "YouTube",
    sujet: "YouTube",
    de: "de YouTube",
    sur: "sur YouTube",
    couleur: "#FF0000",
    couleurTexte: "#FFFFFF",
    icone: "SquarePlay",
    formats: ["VIDEO", "SHORT"],
    formatParDefaut: "VIDEO",
    texteMax: 5_000,
    nomTexte: "La description",
    hashtagsMax: null,
    titreMax: 100,
    premierCommentaire: false,
    regles: {
      VIDEO: {
        medias: { min: 1, max: 1, types: VIDEO },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: true,
        options: [
          "visibilite",
          "publicEnfants",
          "categorie",
          "motsCles",
          "miniature",
          "contenuIaYoutube",
          "diffusionYoutube",
        ],
        messageManquant: "YouTube demande une vidéo.",
        aide: "Une vidéo, avec un titre. Le texte sert de description.",
      },
      SHORT: {
        medias: {
          min: 1,
          max: 1,
          types: VIDEO,
          dureeMaxSecondes: 180,
          vertical: true,
        },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: true,
        options: [
          "visibilite",
          "publicEnfants",
          "categorie",
          "motsCles",
          "miniature",
          "contenuIaYoutube",
          "diffusionYoutube",
        ],
        messageManquant: "Un Short YouTube demande une vidéo.",
        aide: "Une vidéo verticale de 3 minutes au plus, avec un titre.",
      },
    },
  },
  GBP: {
    libelle: "Fiche Google",
    sujet: "La fiche Google",
    de: "de la fiche Google",
    sur: "sur la fiche Google",
    couleur: "#4285F4",
    couleurTexte: "#FFFFFF",
    icone: "MapPin",
    formats: ["GBP_ACTUALITE", "GBP_EVENEMENT", "GBP_OFFRE"],
    formatParDefaut: "GBP_ACTUALITE",
    texteMax: 1_500,
    nomTexte: "Le texte",
    hashtagsMax: null,
    titreMax: 58,
    premierCommentaire: false,
    regles: {
      GBP_ACTUALITE: {
        medias: GBP_MEDIAS,
        texte: "obligatoire",
        textePublie: true,
        titreObligatoire: false,
        options: ["boutonAction"],
        messageManquant: "",
        aide: "Un texte, avec une image et un bouton d'action si tu veux.",
      },
      GBP_EVENEMENT: {
        medias: GBP_MEDIAS,
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: true,
        options: ["datesEvenement", "boutonAction"],
        messageManquant: "",
        aide: "Un titre, une date de début et de fin, un texte et une image si tu veux.",
      },
      GBP_OFFRE: {
        medias: GBP_MEDIAS,
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: true,
        options: ["datesEvenement", "offre"],
        messageManquant: "",
        aide: "Un titre, des dates de validité, et si tu veux un code promo et des conditions.",
      },
    },
  },
  SITE_WEB: {
    libelle: "Site web",
    sujet: "Le site web",
    de: "du site web",
    sur: "sur le site web",
    couleur: "#00CED1",
    couleurTexte: "#0E1936",
    icone: "Globe",
    formats: ["ARTICLE"],
    formatParDefaut: "ARTICLE",
    texteMax: null,
    nomTexte: "Le texte",
    hashtagsMax: null,
    titreMax: 150,
    premierCommentaire: false,
    regles: {
      ARTICLE: {
        medias: { min: 0, max: 20, types: ["IMAGE", "VIDEO", "DOCUMENT"] },
        texte: "facultatif",
        textePublie: true,
        titreObligatoire: true,
        options: ["corpsArticle"],
        messageManquant: "",
        aide: "Un titre et le corps de l'article. Le texte commun sert de résumé ; la première image sert de couverture.",
      },
    },
  },
};

/** Réseaux dans l'ordre d'affichage. */
export const LISTE_RESEAUX: readonly Reseau[] = [
  "INSTAGRAM",
  "FACEBOOK",
  "LINKEDIN",
  "TIKTOK",
  "YOUTUBE",
  "GBP",
  "SITE_WEB",
];

/** Tous les formats du schéma (pour les validations d'entrée). */
export const LISTE_FORMATS = [
  "PUBLICATION",
  "CARROUSEL",
  "REEL",
  "STORY",
  "VIDEO",
  "SHORT",
  "DOCUMENT",
  "GBP_ACTUALITE",
  "GBP_EVENEMENT",
  "GBP_OFFRE",
  "ARTICLE",
] as const satisfies readonly FormatCible[];

/** Un format existe-t-il sur ce réseau ? */
export function estFormatValide(reseau: Reseau, format: FormatCible): boolean {
  return RESEAUX[reseau].formats.includes(format);
}

/** Règles d'un format sur un réseau ; null si le format n'y existe pas. */
export function regleFormat(
  reseau: Reseau,
  format: FormatCible,
): RegleFormat | null {
  return RESEAUX[reseau].regles[format] ?? null;
}

/** Groupes d'options à proposer dans l'éditeur pour ce format. */
export function optionsDisponibles(
  reseau: Reseau,
  format: FormatCible,
): readonly CleOption[] {
  return regleFormat(reseau, format)?.options ?? [];
}

/**
 * Options de départ d'une nouvelle cible. La confidentialité TikTok n'est
 * volontairement pas préremplie : c'est à la personne de la choisir.
 */
export function optionsParDefaut(
  reseau: Reseau,
  format: FormatCible,
): OptionsCible {
  switch (reseau) {
    case "TIKTOK":
      return {
        tiktok: {
          commentaires: true,
          duo: format === "VIDEO",
          collage: format === "VIDEO",
          contenuCommercial: false,
          contenuGenereParIa: false,
        },
      };
    case "YOUTUBE":
      return { youtube: { visibilite: "PUBLIQUE", publicEnfants: false } };
    case "INSTAGRAM":
      return format === "REEL"
        ? { instagram: { partagerDansLeFil: true } }
        : {};
    default:
      return {};
  }
}

// ───────────────────────── Texte ─────────────────────────

/**
 * Texte réellement publié sur un canal : le texte propre à la cible s'il
 * existe, sinon le texte commun de la publication.
 */
export function texteEffectif(
  publication: { texte: string },
  cible: { texte?: string | null },
): string {
  const propre = cible.texte;
  return propre !== null && propre !== undefined && propre.trim() !== ""
    ? propre
    : publication.texte;
}

/** Longueur d'un texte telle que la comptent les réseaux (retours à la ligne unifiés). */
export function longueurTexte(texte: string): number {
  return texte.replace(/\r\n/g, "\n").length;
}

/** Nombre de hashtags d'un texte. */
export function compterHashtags(texte: string): number {
  return texte.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
}

function contientLien(texte: string): boolean {
  return /\bhttps?:\/\/\S+|\bwww\.\S+/i.test(texte);
}

/** Vrai pour une adresse web complète en http ou https. */
export function estAdresseWeb(valeur: string | null | undefined): boolean {
  if (!valeur) return false;
  try {
    const url = new URL(valeur);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.hostname.includes(".")
    );
  } catch {
    return false;
  }
}

function caracteres(n: number): string {
  return `${formatNombre(n)} ${n > 1 ? "caractères" : "caractère"}`;
}

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

// ───────────────────────── Contrôles ─────────────────────────

/** Ce qu'un contrôle a besoin de savoir d'un média. */
export interface MediaControle {
  type: TypeMedia;
  mime: string;
  nom?: string | null;
  largeur?: number | null;
  hauteur?: number | null;
  dureeSecondes?: number | null;
}

export interface EntreeControleCible {
  reseau: Reseau;
  format: FormatCible;
  /** Texte effectif de la cible (voir `texteEffectif`). */
  texte: string;
  titre?: string | null;
  options?: OptionsCible | null;
  medias: readonly MediaControle[];
}

export interface ResultatControle {
  /** Empêchent de programmer et d'envoyer en validation. */
  bloquants: string[];
  /** À lire, sans bloquer. */
  avertissements: string[];
}

const NOMS_TYPE: Record<TypeMedia, { un: string; pas: string }> = {
  IMAGE: { un: "une image", pas: "d'image" },
  VIDEO: { un: "une vidéo", pas: "de vidéo" },
  DOCUMENT: { un: "un document", pas: "de document" },
};

function controlerMedias(
  def: DefinitionReseau,
  regle: RegleFormat,
  format: FormatCible,
  medias: readonly MediaControle[],
  bloquants: string[],
  avertissements: string[],
): void {
  const { medias: r } = regle;
  const nb = medias.length;
  const libelleFormat = LIBELLES_FORMAT[format].toLowerCase();

  if (nb < r.min && regle.messageManquant) {
    bloquants.push(
      nb === 0
        ? regle.messageManquant
        : `${regle.messageManquant.replace(/\.$/, "")} : un seul média est choisi.`,
    );
  }

  if (nb > r.max) {
    if (regle.messageTrop) {
      bloquants.push(regle.messageTrop);
    } else if (r.max === 1) {
      const quoi =
        r.types.length === 1
          ? NOMS_TYPE[r.types[0]].un.replace(/^une? /, "")
          : "média";
      const seul =
        quoi === "média" || quoi === "document" ? "un seul" : "une seule";
      bloquants.push(
        `${def.sujet} ne prend qu'${seul} ${quoi} pour le format ${libelleFormat} : ${nb} sont choisis.`,
      );
    } else {
      bloquants.push(
        `${def.sujet} accepte ${r.max} médias au plus pour le format ${libelleFormat} : ${nb} sont choisis.`,
      );
    }
  }

  // Types refusés (un message par type, pas par fichier).
  const refuses = new Set<TypeMedia>();
  for (const media of medias) {
    if (!r.types.includes(media.type)) refuses.add(media.type);
  }
  for (const type of refuses) {
    const attendu = r.types.map((t) => NOMS_TYPE[t].un).join(" ou ");
    bloquants.push(
      `${def.sujet} n'accepte pas ${NOMS_TYPE[type].pas} pour le format ${libelleFormat} : il faut ${attendu}.`,
    );
  }

  if (r.videoSeule && nb > 1 && medias.some((m) => m.type === "VIDEO")) {
    bloquants.push(
      `${majuscule(def.sur)}, une vidéo se publie seule, sans autre média.`,
    );
  }

  if (r.imagesJpeg) {
    const fautives = medias.filter(
      (m) => m.type === "IMAGE" && !/^image\/(jpeg|jpg|pjpeg)$/i.test(m.mime),
    );
    if (fautives.length === 1) {
      const nom = fautives[0].nom
        ? ` : « ${fautives[0].nom} » est à convertir`
        : "";
      bloquants.push(
        `${def.sujet} n'accepte que les images au format JPEG${nom}.`,
      );
    } else if (fautives.length > 1) {
      bloquants.push(
        `${def.sujet} n'accepte que les images au format JPEG : ${fautives.length} images sont à convertir.`,
      );
    }
  }

  if (r.types.includes("DOCUMENT") && r.types.length === 1) {
    if (
      medias.some(
        (m) => m.type === "DOCUMENT" && !/^application\/pdf$/i.test(m.mime),
      )
    ) {
      bloquants.push(`${def.sujet} n'accepte que les documents au format PDF.`);
    }
  }

  const video = medias.find((m) => m.type === "VIDEO");
  if (video && r.dureeMaxSecondes !== undefined) {
    const duree = video.dureeSecondes;
    if (duree === null || duree === undefined) {
      avertissements.push(
        `La durée de la vidéo n'est pas connue : vérifie qu'elle ne dépasse pas ${Math.round(r.dureeMaxSecondes / 60)} minutes.`,
      );
    } else if (duree > r.dureeMaxSecondes) {
      bloquants.push(
        `Un ${LIBELLES_FORMAT[format]} ${def.libelle} dure ${Math.round(r.dureeMaxSecondes / 60)} minutes au plus : cette vidéo dure ${formatDuree(duree)}.`,
      );
    }
  }
  if (
    video &&
    r.vertical &&
    video.largeur &&
    video.hauteur &&
    video.largeur > video.hauteur
  ) {
    bloquants.push(
      `Un ${LIBELLES_FORMAT[format]} ${def.libelle} doit être une vidéo verticale ou carrée : celle-ci est horizontale.`,
    );
  }
}

function controlerOptionsGbp(
  format: FormatCible,
  options: OptionsGbp,
  disponibles: readonly CleOption[],
  bloquants: string[],
): void {
  if (
    disponibles.includes("boutonAction") &&
    options.bouton &&
    options.bouton.type !== "APPELER"
  ) {
    if (!options.bouton.url) {
      bloquants.push(
        "Le bouton de la fiche Google a besoin d'une adresse de destination (https://…).",
      );
    } else if (!estAdresseWeb(options.bouton.url)) {
      bloquants.push(
        "L'adresse du bouton de la fiche Google n'est pas valide : elle doit commencer par https://.",
      );
    }
  }

  if (disponibles.includes("datesEvenement")) {
    const quoi = format === "GBP_OFFRE" ? "l'offre" : "l'événement";
    if (!options.debut || !options.fin) {
      bloquants.push(
        `La fiche Google demande les dates de début et de fin de ${quoi}.`,
      );
    } else if (options.fin < options.debut) {
      bloquants.push(`La date de fin de ${quoi} est avant sa date de début.`);
    }
  }

  if (
    disponibles.includes("offre") &&
    options.lienOffre &&
    !estAdresseWeb(options.lienOffre)
  ) {
    bloquants.push(
      "Le lien de l'offre n'est pas valide : il doit commencer par https://.",
    );
  }
}

/** Les réglages LinkedIn demandés, nommés pour un message. */
export function reglagesLinkedinDemandes(o: OptionsLinkedin): string[] {
  return [
    ...(o.audience && o.audience !== "TOUS" ? ["l'audience « relations uniquement »"] : []),
    ...(o.commentaires && o.commentaires !== "TOUS" ? ["le réglage des commentaires"] : []),
    ...(o.partenariatDeMarque ? ["le partenariat de marque"] : []),
    ...(!estVide(o.collaborateurs) ? ["les collaborateurs"] : []),
    ...(!estVide(o.mentions) ? ["les mentions"] : []),
    ...(!estVide(o.personnes) ? ["les personnes identifiées"] : []),
    ...(!estVide(o.textesAlternatifs) ? ["le texte alternatif"] : []),
    ...(o.recadrage && o.recadrage !== "ORIGINAL" ? ["le recadrage"] : []),
    ...(o.sousTitresAutomatiques === false ? ["l'arrêt des sous-titres automatiques"] : []),
    ...(o.miniature ? ["la miniature de la vidéo"] : []),
    ...(o.sondage ? ["le sondage"] : []),
  ];
}

/** Réglages LinkedIn : ce qui ne peut pas partir tel quel bloque, ce qui sera ignoré est dit. */
function controlerOptionsLinkedin(
  options: OptionsLinkedin,
  disponibles: readonly CleOption[],
  texte: string,
  medias: readonly MediaControle[],
  bloquants: string[],
  avertissements: string[],
): void {
  const a = (cle: CleOption) => disponibles.includes(cle);
  const images = medias.filter((media) => media.type === "IMAGE");
  const avecVideo = medias.some((media) => media.type === "VIDEO");
  if (options.sondage && a("sondageLinkedin")) {
    if (medias.length > 0) {
      bloquants.push("LinkedIn : un sondage se publie sans image ni vidéo. Retire les médias, ou retire le sondage.");
    }
    const choix = options.sondage.choix.map((c) => c.trim().toLowerCase());
    if (options.sondage.question.trim() === "" || choix.length < SONDAGE_LINKEDIN.min || choix.some((c) => c === "")) {
      bloquants.push("LinkedIn : le sondage demande une question et au moins 2 choix, tous remplis.");
    } else if (new Set(choix).size !== choix.length) {
      bloquants.push("LinkedIn : deux choix du sondage sont identiques.");
    }
  }
  if (a("mentionsLinkedin")) {
    for (const saisie of options.mentions ?? []) {
      const nom = nomSeulLinkedin(saisie);
      if (!texte.includes(`@${nom}`)) {
        bloquants.push(`LinkedIn : pour mentionner « ${nom} », écris « @${nom} » dans le texte, à l'endroit voulu.`);
      }
    }
  }
  if (a("imagesLinkedin")) {
    if (images.length === 0 && !estVide(options.personnes)) {
      avertissements.push("LinkedIn : identifier quelqu'un demande une image. Sans image, personne ne sera identifié.");
    }
    if (images.length === 0 && options.recadrage && options.recadrage !== "ORIGINAL") {
      avertissements.push("LinkedIn : le recadrage ne s'applique qu'aux images.");
    }
  }
  if (a("videoLinkedin") && !avecVideo && options.miniature) {
    avertissements.push("LinkedIn : la miniature ne sert que pour une vidéo. Elle sera ignorée.");
  }
}

/** Réglages TikTok que seule une fenêtre connectée pose, tels que remplis dans ces options : leurs noms. */
export function reglagesTiktokDemandes(o: OptionsTiktok, format: FormatCible): string[] {
  const disponibles = optionsDisponibles("TIKTOK", format);
  const noms: string[] = [];
  if (disponibles.includes("sonTiktok") && o.musique) noms.push("le son");
  if (disponibles.includes("texteSurVideoTiktok") && o.texteSurVideo) noms.push("le texte sur la vidéo");
  if (disponibles.includes("couvertureTiktok") && o.couverture) noms.push("la couverture");
  if (disponibles.includes("lieuTiktok") && o.lieu) noms.push("le lieu");
  if (disponibles.includes("publicAdulteTiktok") && o.reserveAdultes) noms.push("la restriction aux 18 ans et plus");
  return noms;
}

function controlerOptionsTiktok(
  options: OptionsTiktok,
  bloquants: string[],
): void {
  if (!options.confidentialite) {
    bloquants.push(
      "Choisis qui peut voir la publication TikTok (confidentialité).",
    );
  }
  if (options.contenuCommercial) {
    if (!options.promotionPropreMarque && !options.partenariatRemunere) {
      bloquants.push(
        "TikTok : précise si le contenu commercial met en avant ta propre marque, un partenaire, ou les deux.",
      );
    }
    if (
      options.partenariatRemunere &&
      options.confidentialite === "MOI_UNIQUEMENT"
    ) {
      bloquants.push(
        "TikTok : un contenu en partenariat rémunéré ne peut pas rester visible de toi seul. Change la confidentialité.",
      );
    }
  }
}

/**
 * Réglages Instagram et Facebook que seule la connexion officielle Meta
 * applique aujourd'hui, tels qu'ils sont remplis dans ces options : leurs noms,
 * pour les phrases. Vide quand la cible n'en porte aucun.
 */
/**
 * Réglages d'une page Facebook que seule une fenêtre connectée pose (`poste/parcours/facebook.mjs`,
 * outil de publication de Meta Business Suite) : leurs noms, pour les phrases.
 */
export function reglagesPropresALaFenetreFacebook(
  format: FormatCible,
  options: OptionsCible | null | undefined,
): string[] {
  const disponibles = optionsDisponibles("FACEBOOK", format);
  if (!disponibles.includes("fenetreFacebook")) return [];
  const facebook = options?.facebook ?? {};
  const noms: string[] = [];
  if (facebook.humeur) noms.push("l'humeur");
  // L'identification se fait sur une photo : l'écran du Reel ne la propose pas.
  if (disponibles.includes("identificationFacebook") && !estVide(facebook.personnes))
    noms.push("les personnes identifiées");
  if (facebook.boutonMessages) noms.push("le bouton « Recevoir des messages »");
  if (facebook.partagerEnStory) noms.push("le partage en story");
  noms.push(...montageDuReelFacebook(format, options));
  return noms;
}

/** Réglages de l'étape « Modifier » du Reel d'une page (Meta Business Suite) : leurs noms, pour les phrases. */
export function montageDuReelFacebook(
  format: FormatCible,
  options: OptionsCible | null | undefined,
): string[] {
  if (!optionsDisponibles("FACEBOOK", format).includes("montageReelFacebook")) return [];
  const facebook = options?.facebook ?? {};
  const noms: string[] = [];
  if (facebook.musique) noms.push("la musique");
  if (facebook.recadrageIntelligent) noms.push("le recadrage intelligent");
  if (facebook.texteSurVideo) noms.push("le texte sur la vidéo");
  if (facebook.optimisationAudio) noms.push("l'optimisation du son");
  return noms;
}

/** Réglages Instagram que seule une fenêtre connectée pose : la connexion officielle Meta ne les propose pas. */
export function reglagesPropresALaFenetreInstagram(
  format: FormatCible,
  options: OptionsCible | null | undefined,
): string[] {
  const instagram = options?.instagram ?? {};
  const noms: string[] = [];
  if (
    optionsDisponibles("INSTAGRAM", format).includes("recadrageInstagram") &&
    instagram.recadrage &&
    instagram.recadrage !== "ORIGINAL"
  )
    noms.push(`le recadrage ${LIBELLES_RECADRAGE_INSTAGRAM[instagram.recadrage]}`);
  return noms;
}

/** Réglages Instagram que la fenêtre ne pose pas : le site d'Instagram sur ordinateur ne les propose pas. */
export function reglagesHorsFenetreInstagram(
  format: FormatCible,
  options: OptionsCible | null | undefined,
): string[] {
  const disponibles = optionsDisponibles("INSTAGRAM", format);
  const instagram = options?.instagram ?? {};
  const noms: string[] = [];
  if (disponibles.includes("musique") && instagram.musique) noms.push("la musique");
  if (disponibles.includes("nomAudio") && instagram.nomAudio && !instagram.musique)
    noms.push("le nom du son");
  if (disponibles.includes("reelAEssai") && instagram.essai) noms.push("le Reel à l'essai");
  if (disponibles.includes("declarationsInstagram") && instagram.partenariatRemunere)
    noms.push("l'étiquette « Partenariat rémunéré »");
  if (
    disponibles.includes("couvertureReel") &&
    instagram.couverture &&
    !instagram.couverture.mediaId
  )
    noms.push("la couverture prise dans la vidéo");
  return noms;
}

/**
 * Un compte réglé sur la connexion officielle Meta part par une fenêtre connectée quand la publication
 * demande un réglage que seule la fenêtre pose (décisions du 10 décembre 2026 : page Facebook, puis
 * Instagram). Pour Instagram, seulement si rien de ce que la fenêtre ne sait pas poser n'est demandé :
 * une musique, par exemple, ne s'ajoute pas après coup, le Reel reste alors sur Meta.
 */
export function demandeLaFenetre(
  canal: { reseau: Reseau; fournisseur: string | null; sousType?: string | null },
  format: FormatCible,
  options: OptionsCible | null | undefined,
): boolean {
  if (canal.fournisseur !== "META") return false;
  if (canal.reseau === "INSTAGRAM") {
    return (
      reglagesPropresALaFenetreInstagram(format, options).length > 0 &&
      reglagesHorsFenetreInstagram(format, options).length === 0
    );
  }
  return (
    canal.reseau === "FACEBOOK" &&
    canal.sousType !== "PROFIL" &&
    reglagesPropresALaFenetreFacebook(format, options).length > 0
  );
}

/** Réglages Instagram que la fenêtre connectée pose elle-même (`poste/parcours/instagram.mjs`). */
const REGLAGES_POSES_PAR_LA_FENETRE_INSTAGRAM: readonly string[] = [
  "les collaborateurs",
  "les personnes identifiées",
  "le texte alternatif des images",
  "le lieu",
  "la coupure des commentaires",
  "la déclaration « contenu généré par IA »",
];

export function reglagesPropresAMeta(
  reseau: Reseau,
  format: FormatCible,
  options: OptionsCible | null | undefined,
): string[] {
  const disponibles = optionsDisponibles(reseau, format);
  const noms: string[] = [];
  if (reseau === "FACEBOOK") {
    const facebook = options?.facebook ?? {};
    if (
      disponibles.includes("textesAlternatifs") &&
      !estVide(facebook.textesAlternatifs)
    ) {
      noms.push("le texte alternatif des images");
    }
    if (
      disponibles.includes("couvertureFacebook") &&
      !estVide(facebook.couverture)
    )
      noms.push("la couverture de la vidéo");
    if (
      disponibles.includes("collaborateursFacebook") &&
      !estVide(facebook.collaborateurs)
    )
      noms.push("les collaborateurs");
    if (disponibles.includes("lieu") && facebook.lieu) noms.push("le lieu");
    if (
      disponibles.includes("contenuIaFacebook") &&
      facebook.contenuGenereParIa
    )
      noms.push("la déclaration « contenu généré par IA »");
    return noms;
  }
  if (reseau !== "INSTAGRAM") return noms;
  const instagram = options?.instagram ?? {};
  if (
    disponibles.includes("collaborateurs") &&
    !estVide(instagram.collaborateurs)
  )
    noms.push("les collaborateurs");
  if (disponibles.includes("personnes") && !estVide(instagram.personnes))
    noms.push("les personnes identifiées");
  if (
    disponibles.includes("textesAlternatifs") &&
    !estVide(instagram.textesAlternatifs)
  ) {
    noms.push("le texte alternatif des images");
  }
  if (disponibles.includes("couvertureReel") && !estVide(instagram.couverture))
    noms.push("la couverture du Reel");
  if (disponibles.includes("musique") && instagram.musique)
    noms.push("la musique");
  if (
    disponibles.includes("nomAudio") &&
    instagram.nomAudio &&
    !instagram.musique
  )
    noms.push("le nom du son");
  if (disponibles.includes("lieu") && instagram.lieu) noms.push("le lieu");
  if (
    disponibles.includes("commentairesInstagram") &&
    instagram.commentaires === false
  ) {
    noms.push("la coupure des commentaires");
  }
  if (disponibles.includes("reelAEssai") && instagram.essai)
    noms.push("le Reel à l'essai");
  if (disponibles.includes("declarationsInstagram")) {
    if (instagram.partenariatRemunere)
      noms.push("l'étiquette « Partenariat rémunéré »");
    if (instagram.contenuGenereParIa)
      noms.push("la déclaration « contenu généré par IA »");
  }
  return noms;
}

/** Même chose pour les réglages que seule la connexion officielle YouTube applique. */
export function reglagesPropresAYoutube(
  reseau: Reseau,
  options: OptionsCible | null | undefined,
): string[] {
  if (reseau !== "YOUTUBE") return [];
  const youtube = options?.youtube ?? {};
  const noms: string[] = [];
  if (!estVide(youtube.motsCles)) noms.push("les mots-clés");
  if (youtube.miniature) noms.push("la miniature");
  if (youtube.contenuGenereParIa)
    noms.push("la déclaration « contenu modifié ou synthétique »");
  if (youtube.promotionRemuneree !== undefined)
    noms.push("la déclaration de promotion rémunérée");
  if (youtube.langue) noms.push("la langue");
  if (youtube.dateEnregistrement) noms.push("la date d'enregistrement");
  if (youtube.licence === "CREATIVE_COMMONS") noms.push("la licence");
  if (youtube.integration === false) noms.push("l'intégration refusée");
  if (youtube.notifierAbonnes === false)
    noms.push("la sortie sans prévenir les abonnés");
  return noms;
}

/**
 * Le détail de ces réglages, en clair, pour la personne qui publie à la main
 * (rappel par e-mail). Vide quand il n'y a rien à régler.
 */
export function reglagesAFaireALaMain(
  reseau: Reseau,
  format: FormatCible,
  options: OptionsCible | null | undefined,
): { libelle: string; valeur: string }[] {
  const disponibles = optionsDisponibles(reseau, format);
  const lignes: { libelle: string; valeur: string }[] = [];
  const ajouter = (cle: CleOption, libelle: string, valeur?: string | null) => {
    if (valeur && disponibles.includes(cle)) lignes.push({ libelle, valeur });
  };
  const IA = "à déclarer comme fait avec une IA";
  if (reseau === "LINKEDIN") {
    const o = options?.linkedin ?? {};
    ajouter("reglagesLinkedin", "Qui voit le post", o.audience && o.audience !== "TOUS" ? LIBELLES_AUDIENCE_LINKEDIN[o.audience] : null);
    ajouter("reglagesLinkedin", "Commentaires", o.commentaires && o.commentaires !== "TOUS" ? LIBELLES_COMMENTAIRES_LINKEDIN[o.commentaires] : null);
    ajouter("reglagesLinkedin", "Partenariat de marque", o.partenariatDeMarque ? "à activer" : null);
    ajouter("collaborateursLinkedin", "Collaborateurs", (o.collaborateurs ?? []).join(", "));
    ajouter("mentionsLinkedin", "Mentions à poser dans le texte", (o.mentions ?? []).join(", "));
    ajouter("imagesLinkedin", "Personnes identifiées sur l'image", (o.personnes ?? []).join(", "));
    ajouter("imagesLinkedin", "Recadrage des images", o.recadrage && o.recadrage !== "ORIGINAL" ? LIBELLES_RECADRAGE_LINKEDIN[o.recadrage] : null);
    ajouter("imagesLinkedin", "Textes alternatifs", (o.textesAlternatifs ?? []).length > 0 ? `${(o.textesAlternatifs ?? []).length} à saisir` : null);
    ajouter("videoLinkedin", "Sous-titres automatiques", o.sousTitresAutomatiques === false ? "à désactiver" : null);
    ajouter("videoLinkedin", "Miniature de la vidéo", o.miniature ? "à charger" : null);
    ajouter(
      "sondageLinkedin",
      "Sondage",
      o.sondage ? `${o.sondage.question} (${o.sondage.choix.join(" / ")} ; ${LIBELLES_DUREE_SONDAGE_LINKEDIN[o.sondage.duree ?? "1_SEMAINE"]})` : null,
    );
  }
  if (reseau === "TIKTOK") {
    const o = options?.tiktok ?? {};
    ajouter(
      "sonTiktok",
      "Son",
      o.musique &&
        [o.musique.titre, o.musique.artiste, typeof o.musique.volume === "number" && o.musique.volume !== 0 ? `volume ${o.musique.volume} dB` : "", o.musique.couperSonVideo ? "son d'origine de la vidéo coupé" : ""]
          .filter(Boolean)
          .join(", "),
    );
    ajouter("texteSurVideoTiktok", "Texte sur la vidéo", o.texteSurVideo);
    ajouter("couvertureTiktok", "Couverture", o.couverture ? `à charger (${o.couverture.nom || "image choisie"})` : null);
    ajouter("lieuTiktok", "Lieu", o.lieu);
    ajouter("publicAdulteTiktok", "Contrôle du public", o.reserveAdultes ? "à réserver aux 18 ans et plus" : null);
  }
  if (reseau === "INSTAGRAM") {
    const o = options?.instagram ?? {};
    ajouter(
      "musique",
      "Musique",
      o.musique &&
        ([o.musique.titre, o.musique.artiste].filter(Boolean).join(", ") ||
          `n° ${o.musique.id}`),
    );
    if (!o.musique) ajouter("nomAudio", "Nom du son", o.nomAudio);
    ajouter(
      "couvertureReel",
      "Couverture",
      o.couverture?.mediaId
        ? (o.couverture.nom ?? "image de la médiathèque")
        : o.couverture?.secondes !== undefined
          ? `image de la vidéo à ${formatNombre(o.couverture.secondes)} s`
          : null,
    );
    ajouter(
      "collaborateurs",
      "Collaborateurs",
      o.collaborateurs?.map((c) => `@${c}`).join(", "),
    );
    ajouter(
      "personnes",
      "Personnes à identifier",
      o.personnes?.map((p) => `@${p.compte}`).join(", "),
    );
    ajouter("lieu", "Lieu", o.lieu && (o.lieu.nom ?? `page n° ${o.lieu.id ?? "?"}`));
    ajouter(
      "textesAlternatifs",
      "Texte alternatif",
      o.textesAlternatifs?.map((t) => t.texte).join(" / "),
    );
    ajouter(
      "commentairesInstagram",
      "Commentaires",
      o.commentaires === false ? "à couper" : null,
    );
    ajouter(
      "recadrageInstagram",
      "Recadrage",
      o.recadrage && o.recadrage !== "ORIGINAL"
        ? LIBELLES_RECADRAGE_INSTAGRAM[o.recadrage]
        : null,
    );
    ajouter("reelAEssai", "Reel", o.essai ? "à l'essai" : null);
    ajouter(
      "declarationsInstagram",
      "Partenariat",
      o.partenariatRemunere ? "rémunéré, à déclarer" : null,
    );
    ajouter(
      "declarationsInstagram",
      "Contenu",
      o.contenuGenereParIa ? IA : null,
    );
  } else if (reseau === "FACEBOOK") {
    const o = options?.facebook ?? {};
    ajouter(
      "couvertureFacebook",
      "Couverture",
      o.couverture && (o.couverture.nom ?? "image de la médiathèque"),
    );
    ajouter(
      "collaborateursFacebook",
      "Collaborateurs",
      o.collaborateurs?.map((c) => `page n° ${c}`).join(", "),
    );
    ajouter("lieu", "Lieu", o.lieu && (o.lieu.nom ?? `page n° ${o.lieu.id ?? "?"}`));
    ajouter(
      "textesAlternatifs",
      "Texte alternatif",
      o.textesAlternatifs?.map((t) => t.texte).join(" / "),
    );
    ajouter("contenuIaFacebook", "Contenu", o.contenuGenereParIa ? IA : null);
    ajouter("fenetreFacebook", "Humeur", o.humeur);
    ajouter("identificationFacebook", "Identifiés", o.personnes?.join(", "));
    ajouter(
      "fenetreFacebook",
      "Bouton",
      o.boutonMessages ? "Recevoir des messages" : null,
    );
    ajouter(
      "fenetreFacebook",
      "Story",
      o.partagerEnStory ? "partagée aussi en story" : null,
    );
    ajouter(
      "montageReelFacebook",
      "Musique",
      o.musique && `${o.musique.titre}${o.musique.artiste ? ` · ${o.musique.artiste}` : ""}`,
    );
    ajouter(
      "montageReelFacebook",
      "Recadrage",
      o.recadrageIntelligent ? "intelligent (9:16)" : null,
    );
    ajouter("montageReelFacebook", "Texte sur la vidéo", o.texteSurVideo);
    ajouter("montageReelFacebook", "Son", o.optimisationAudio ? "optimisé" : null);
  } else if (reseau === "YOUTUBE") {
    const o = options?.youtube ?? {};
    ajouter("motsCles", "Mots-clés", o.motsCles?.join(", "));
    ajouter(
      "miniature",
      "Miniature",
      o.miniature && (o.miniature.nom ?? "image de la médiathèque"),
    );
    ajouter("contenuIaYoutube", "Contenu", o.contenuGenereParIa ? IA : null);
    ajouter(
      "diffusionYoutube",
      "Promotion rémunérée",
      o.promotionRemuneree === undefined
        ? null
        : o.promotionRemuneree
          ? "oui"
          : "non",
    );
    ajouter(
      "diffusionYoutube",
      "Langue",
      LANGUES_YOUTUBE.find((l) => l.id === o.langue)?.libelle,
    );
    ajouter("diffusionYoutube", "Date d'enregistrement", o.dateEnregistrement);
    ajouter(
      "diffusionYoutube",
      "Licence",
      o.licence === "CREATIVE_COMMONS"
        ? LIBELLES_LICENCE_YOUTUBE.CREATIVE_COMMONS
        : null,
    );
    ajouter(
      "diffusionYoutube",
      "Intégration",
      o.integration === false ? "refusée sur les autres sites" : null,
    );
    ajouter(
      "diffusionYoutube",
      "Abonnés",
      o.notifierAbonnes === false ? "ne pas les prévenir" : null,
    );
  }
  return lignes;
}

/** Un Reel Facebook part par la voie « Reels » de Meta dès qu'un de ces réglages est rempli. */
export function voieReelsFacebook(
  format: FormatCible,
  options: OptionsCible | null | undefined,
): boolean {
  const facebook = options?.facebook;
  return (
    format === "REEL" &&
    Boolean(
      facebook?.contenuGenereParIa ||
      facebook?.lieu ||
      !estVide(facebook?.collaborateurs),
    )
  );
}

/** Durée d'un Reel Facebook par cette voie, en secondes (documentation de Meta). */
export const DUREE_REEL_FACEBOOK = { min: 3, max: 90 } as const;

function controlerOptionsInstagram(
  options: OptionsInstagram,
  disponibles: readonly CleOption[],
  medias: readonly MediaControle[],
  bloquants: string[],
  avertissements: string[],
): void {
  if (disponibles.includes("personnes")) {
    for (const personne of options.personnes ?? []) {
      const rang = personne.image ?? 1;
      if (rang > medias.length) {
        bloquants.push(
          `Instagram : « @${personne.compte} » est à identifier sur le média n° ${rang}, mais la publication n'en compte que ${medias.length}.`,
        );
      }
    }
  }
  if (
    disponibles.includes("collaborateurs") &&
    disponibles.includes("personnes")
  ) {
    const doublons = (options.collaborateurs ?? []).filter(
      (compte, rang, tous) => tous.indexOf(compte) !== rang,
    );
    if (doublons.length > 0) {
      bloquants.push(
        `Instagram : « @${doublons[0]} » est inscrit deux fois parmi les collaborateurs.`,
      );
    }
  }
  if (disponibles.includes("reelAEssai") && options.essai) {
    avertissements.push(
      "Reel à l'essai : Instagram le montre d'abord à des personnes qui ne suivent pas le compte. Il n'apparaît ni dans le fil ni sur le profil tant qu'il n'est pas confirmé.",
    );
  }
}

/** Contrôle une cible (une publication sur un canal). Fonction pure. */
export function controlerCible(entree: EntreeControleCible): ResultatControle {
  const bloquants: string[] = [];
  const avertissements: string[] = [];
  const def = RESEAUX[entree.reseau];
  const regle = regleFormat(entree.reseau, entree.format);

  if (!regle) {
    bloquants.push(
      `Le format « ${LIBELLES_FORMAT[entree.format]} » n'existe pas ${def.sur}. Choisis-en un autre.`,
    );
    return { bloquants, avertissements };
  }

  const texte = entree.texte ?? "";
  const texteVide = texte.trim() === "";
  const titre = (entree.titre ?? "").trim();
  const options = entree.options ?? {};
  const nbMedias = entree.medias.length;

  // ── Texte ──
  if (regle.texte === "obligatoire" && texteVide) {
    bloquants.push(`${def.sujet} demande un texte.`);
  }
  if (regle.texte === "texte_ou_media" && texteVide && nbMedias === 0) {
    bloquants.push(regle.messageManquant);
  }
  if (def.texteMax !== null && regle.textePublie) {
    const depassement = longueurTexte(texte) - def.texteMax;
    if (depassement > 0) {
      bloquants.push(
        `${def.nomTexte} dépasse la limite ${def.de} de ${caracteres(depassement)} (${formatNombre(def.texteMax)} au maximum).`,
      );
    }
  }
  if (def.hashtagsMax !== null && regle.textePublie) {
    const nb = compterHashtags(texte);
    if (nb > def.hashtagsMax) {
      bloquants.push(
        `${def.sujet} accepte ${def.hashtagsMax} hashtags au plus : ce texte en compte ${nb}.`,
      );
    }
  }

  // ── Titre ──
  if (regle.titreObligatoire && titre === "") {
    const pour: Partial<Record<FormatCible, string>> = {
      VIDEO: "pour la vidéo",
      SHORT: "pour le Short",
      GBP_EVENEMENT: "pour l'événement",
      GBP_OFFRE: "pour l'offre",
      ARTICLE: "pour l'article",
    };
    bloquants.push(
      `${def.sujet} demande un titre ${pour[entree.format] ?? ""}`.trim() + ".",
    );
  }
  // LinkedIn : un titre resté d'un document devenu publication n'est pas publié.
  const titrePublie = entree.reseau !== "LINKEDIN" || regle.titrePropose;
  if (def.titreMax !== null && titrePublie && titre.length > def.titreMax) {
    bloquants.push(
      `Le titre dépasse la limite ${def.de} de ${caracteres(titre.length - def.titreMax)} (${formatNombre(def.titreMax)} au maximum).`,
    );
  }

  // ── Médias ──
  controlerMedias(
    def,
    regle,
    entree.format,
    entree.medias,
    bloquants,
    avertissements,
  );

  // ── Options ──
  if (entree.reseau === "GBP") {
    controlerOptionsGbp(
      entree.format,
      options.gbp ?? {},
      regle.options,
      bloquants,
    );
  }
  if (entree.reseau === "TIKTOK") {
    controlerOptionsTiktok(options.tiktok ?? {}, bloquants);
  }
  if (entree.reseau === "LINKEDIN") {
    controlerOptionsLinkedin(options.linkedin ?? {}, regle.options, entree.texte, entree.medias, bloquants, avertissements);
  }
  if (entree.reseau === "INSTAGRAM") {
    controlerOptionsInstagram(
      options.instagram ?? {},
      regle.options,
      entree.medias,
      bloquants,
      avertissements,
    );
  }
  if (entree.reseau === "YOUTUBE") {
    const trop =
      longueurMotsCles(options.youtube?.motsCles ?? []) - MOTS_CLES_YOUTUBE_MAX;
    if (trop > 0) {
      bloquants.push(
        `Les mots-clés YouTube dépassent la limite de ${caracteres(trop)} (${MOTS_CLES_YOUTUBE_MAX} au maximum, virgules comprises).`,
      );
    }
  }
  if (entree.reseau === "SITE_WEB" && !options.siteWeb?.corps && texteVide) {
    bloquants.push(
      "L'article du site web est vide : écris le corps de l'article.",
    );
  }
  if (entree.reseau === "SITE_WEB") {
    const article = options.siteWeb ?? {};
    if ((article.titreGoogle ?? "").length > TITRE_GOOGLE_CONSEILLE) {
      avertissements.push(
        `Le titre pour Google fait plus de ${TITRE_GOOGLE_CONSEILLE} caractères : Google le coupera dans ses résultats.`,
      );
    }
    if ((article.descriptionGoogle ?? "").length > DESCRIPTION_GOOGLE_CONSEILLEE) {
      avertissements.push(
        `La description pour Google fait plus de ${DESCRIPTION_GOOGLE_CONSEILLEE} caractères : Google la coupera dans ses résultats.`,
      );
    }
    if (article.corps && !article.descriptionGoogle && texteVide) {
      avertissements.push(
        "L'article n'a ni résumé ni description pour Google : le début de l'article servira de description.",
      );
    }
  }

  // ── Avertissements ──
  if (!regle.textePublie && !texteVide) {
    avertissements.push(
      `Le texte n'est pas publié avec une story ${def.libelle} : seul le média est visible.`,
    );
  }
  if (
    regle.textePublie &&
    regle.texte === "facultatif" &&
    texteVide &&
    entree.reseau !== "GBP" &&
    entree.reseau !== "SITE_WEB"
  ) {
    avertissements.push(
      `Aucun texte n'accompagne cette publication ${def.libelle}.`,
    );
  }
  if (
    regle.textePublie &&
    (entree.reseau === "INSTAGRAM" || entree.reseau === "TIKTOK") &&
    contientLien(texte)
  ) {
    avertissements.push(
      `Les liens ne sont pas cliquables dans un texte ${def.libelle}.`,
    );
  }

  return {
    bloquants: dedoublonner(bloquants),
    avertissements: dedoublonner(avertissements),
  };
}

function dedoublonner(messages: string[]): string[] {
  return [...new Set(messages.filter((m) => m !== ""))];
}

/** État d'un canal utile aux contrôles. */
export interface CanalControle {
  libelle: string;
  actif: boolean;
  statutConnexion: StatutConnexion;
  fournisseur: Fournisseur;
  /** LinkedIn et Facebook : PAGE ou PROFIL. */
  sousType?: string | null;
  /** Le client a une fenêtre connectée de ce réseau, prête à relayer ce canal (lib/poste/relais.ts). */
  fenetreDeRelais?: boolean;
}

export interface CibleAControler {
  canalId: string;
  reseau: Reseau;
  format: FormatCible;
  /** Texte propre au canal ; null = texte commun. */
  texte?: string | null;
  titre?: string | null;
  options?: OptionsCible | null;
  canal?: CanalControle;
}

export interface EntreeControlePublication {
  texte: string;
  premierCommentaire?: string | null;
  medias: readonly MediaControle[];
  cibles: readonly CibleAControler[];
}

export interface ResultatControlePublication extends ResultatControle {
  /** Détail par canal (clé : identifiant du canal). */
  parCible: Record<string, ResultatControle>;
}

function enumerer(elements: string[]): string {
  if (elements.length <= 1) return elements.join("");
  return `${elements.slice(0, -1).join(", ")} et ${elements[elements.length - 1]}`;
}

/**
 * Contrôle une publication entière : chaque cible, puis ce qui concerne
 * l'ensemble. `bloquants` et `avertissements` reprennent tous les messages,
 * sans doublon ; `parCible` les détaille par canal.
 */
export function controlerPublication(
  entree: EntreeControlePublication,
): ResultatControlePublication {
  const parCible: Record<string, ResultatControle> = {};
  const bloquants: string[] = [];
  const avertissements: string[] = [];

  if (entree.cibles.length === 0) {
    bloquants.push("Choisis au moins un canal sur lequel publier.");
  }

  for (const cible of entree.cibles) {
    const resultat = controlerCible({
      reseau: cible.reseau,
      format: cible.format,
      texte: texteEffectif({ texte: entree.texte }, cible),
      titre: cible.titre,
      options: cible.options,
      medias: entree.medias,
    });

    if (cible.canal) {
      const { libelle, actif, statutConnexion } = cible.canal;
      // Compte sur Meta, réglage propre à la fenêtre, fenêtre connectée (du compte ou du client) : il part par la fenêtre.
      const relayee =
        Boolean(cible.canal.fenetreDeRelais) &&
        demandeLaFenetre(
          { ...cible.canal, reseau: cible.reseau },
          cible.format,
          cible.options,
        );
      const fournisseur: Fournisseur = relayee
        ? "NAVIGATEUR"
        : cible.canal.fournisseur;
      if (relayee) {
        resultat.avertissements.push(
          cible.reseau === "INSTAGRAM"
            ? `« ${libelle} » partira par sa fenêtre Instagram connectée, et non par la connexion officielle Meta, pour poser ${enumerer(reglagesPropresALaFenetreInstagram(cible.format, cible.options))}.`
            : `« ${libelle} » partira par la fenêtre Facebook connectée de ce client, et non par la connexion officielle Meta, pour poser ${enumerer(reglagesPropresALaFenetreFacebook(cible.format, cible.options))}.${
                cible.format === "REEL" && !estVide(cible.options?.facebook?.collaborateurs)
                  ? " Les pages collaboratrices seront invitées juste après, par Meta."
                  : ""
              }`,
        );
      }
      if (!actif) {
        resultat.bloquants.push(
          `Le canal « ${libelle} » est désactivé. Retire-le de la publication ou réactive-le dans la fiche du client.`,
        );
      } else if (
        fournisseur !== "MANUEL" &&
        statutConnexion === "A_RECONNECTER"
      ) {
        resultat.avertissements.push(
          `Le canal « ${libelle} » est à reconnecter : la publication échouera tant que ce n'est pas fait.`,
        );
      } else if (
        fournisseur !== "MANUEL" &&
        statutConnexion === "NON_CONNECTE"
      ) {
        resultat.avertissements.push(
          `Le canal « ${libelle} » n'est pas encore connecté : la publication échouera tant que ce n'est pas fait.`,
        );
      }
      // Par une fenêtre, la story Instagram passe par la version téléphone du site, qui ne prend qu'une image.
      if (
        fournisseur === "NAVIGATEUR" &&
        cible.reseau === "INSTAGRAM" &&
        cible.format === "STORY" &&
        entree.medias.some((media) => media.type !== "IMAGE")
      ) {
        resultat.bloquants.push(
          `« ${libelle} » publie par une fenêtre connectée, qui ne sait publier en story qu'une image : le site d'Instagram ne prend pas de vidéo en story depuis un ordinateur. Mets une image, choisis le format Reel, ou passe ce compte sur la connexion officielle Meta, qui publie les stories vidéo.`,
        );
      }
      // Par une fenêtre, un document LinkedIn ne se publie que sur une page : LinkedIn ne le propose plus pour un profil.
      if (
        fournisseur === "NAVIGATEUR" &&
        cible.reseau === "LINKEDIN" &&
        cible.format === "DOCUMENT" &&
        cible.canal.sousType === "PROFIL"
      ) {
        resultat.bloquants.push(
          `« ${libelle} » est un profil personnel : LinkedIn ne propose plus le document dans sa fenêtre de rédaction pour un profil. Publie ce document sur une page, ou à la main.`,
        );
      }
      // Réglages de TikTok Studio : seule une fenêtre connectée les pose (écrans relevés le 11 décembre 2026).
      if (cible.reseau === "TIKTOK") {
        const demandes = reglagesTiktokDemandes(cible.options?.tiktok ?? {}, cible.format);
        if (demandes.length > 0 && fournisseur !== "NAVIGATEUR" && fournisseur !== "SIMULATION" && fournisseur !== "MANUEL") {
          resultat.avertissements.push(
            `« ${libelle} » ne publie pas par une fenêtre connectée, la seule voie qui pose ${enumerer(demandes)}. La publication partira sans.`,
          );
        }
      }
      // Réglages de la rédaction LinkedIn : seule une fenêtre connectée les pose (écrans relevés le 10 décembre 2026).
      if (cible.reseau === "LINKEDIN" && cible.format === "PUBLICATION") {
        const o = cible.options?.linkedin ?? {};
        const demandes = reglagesLinkedinDemandes(o);
        if (demandes.length > 0 && fournisseur !== "NAVIGATEUR" && fournisseur !== "SIMULATION" && fournisseur !== "MANUEL") {
          resultat.avertissements.push(
            `« ${libelle} » ne publie pas par une fenêtre connectée, la seule voie qui pose ${enumerer(demandes)}. La publication partira sans.`,
          );
        }
        if (cible.canal.sousType !== "PROFIL" && (o.audience === "RELATIONS" || o.commentaires === "RELATIONS")) {
          resultat.bloquants.push(
            `« ${libelle} » est une page : « Relations uniquement » n'existe que pour un profil personnel. Choisis « Tout le monde »${o.commentaires === "RELATIONS" ? " ou « Commentaires désactivés »" : ""}.`,
          );
        }
      }
      // Par la connexion officielle Meta, un carrousel Instagram ne prend pour l'instant que des images.
      if (
        fournisseur === "META" &&
        cible.reseau === "INSTAGRAM" &&
        cible.format === "CARROUSEL" &&
        entree.medias.some((media) => media.type !== "IMAGE")
      ) {
        resultat.bloquants.push(
          `« ${libelle} » publie par la connexion officielle Meta, qui ne prend pour l'instant que des images dans un carrousel Instagram. Retire la vidéo, ou publie ce carrousel à la main.`,
        );
      }
      // Par la connexion officielle Meta, une image part par son adresse : pour une page Facebook, Meta ne prend
      // que certains formats (Instagram a déjà sa propre règle : JPEG seulement).
      if (fournisseur === "META" && cible.reseau === "FACEBOOK") {
        const refusees = entree.medias.filter(
          (media) =>
            media.type === "IMAGE" &&
            ![
              "image/jpeg",
              "image/png",
              "image/gif",
              "image/bmp",
              "image/tiff",
            ].includes(media.mime.toLowerCase()),
        );
        if (refusees.length > 0) {
          resultat.bloquants.push(
            `« ${libelle} » publie par la connexion officielle Meta, qui prend les images JPEG, PNG, GIF, BMP et TIFF. Remplace ${
              refusees.length === 1
                ? `l'image « ${refusees[0].nom ?? "sans nom"} »`
                : `${refusees.length} images`
            } par un JPEG ou un PNG.`,
          );
        }
      }
      // Collaborateurs, texte alternatif, couverture… : seule la connexion officielle Meta les applique pour l'instant.
      if (fournisseur !== "META" && fournisseur !== "SIMULATION") {
        // Une musique ne s'ajoute pas après coup : une fenêtre ne doit pas publier le Reel sans elle.
        const sansMusique =
          fournisseur === "NAVIGATEUR" &&
          cible.reseau === "INSTAGRAM" &&
          cible.format === "REEL" &&
          Boolean(cible.options?.instagram?.musique);
        if (sansMusique) {
          resultat.bloquants.push(
            `« ${libelle} » publie par une fenêtre connectée, qui ne sait pas encore poser la musique. Retire la musique : le Reel partira avec son propre son.`,
          );
        }
        // La fenêtre Instagram pose elle-même ces réglages dans la rédaction (essai du 10 décembre 2026).
        // Sur une page Facebook, la fenêtre pose le lieu par son nom (essai du 10 décembre 2026).
        // Sur un profil aussi, dans sa fenêtre de rédaction (écrans relevés le 10 décembre 2026 au soir).
        const facebookParFenetre =
          fournisseur === "NAVIGATEUR" &&
          cible.reseau === "FACEBOOK" &&
          (cible.format === "PUBLICATION" || cible.format === "REEL");
        const profilFacebook = cible.canal.sousType === "PROFIL";
        const pageFacebookParFenetre = facebookParFenetre && !profilFacebook;
        const invitesApresCoup =
          relayee && pageFacebookParFenetre && cible.format === "REEL";
        const posesParLaFenetre =
          fournisseur === "NAVIGATEUR" && cible.reseau === "INSTAGRAM"
            ? [
                ...REGLAGES_POSES_PAR_LA_FENETRE_INSTAGRAM,
                // La photo de couverture importée, à l'étape « Modifier » ; pas l'instant choisi dans la vidéo.
                ...(cible.options?.instagram?.couverture?.mediaId
                  ? ["la couverture du Reel"]
                  : []),
              ]
            : facebookParFenetre
              ? [
                  ...(cible.options?.facebook?.lieu?.nom ? ["le lieu"] : []),
                  // La miniature importée du Reel d'une page, l'invitation de collaborateurs sur un profil
                  // (essais à blanc du 10 décembre 2026 au soir).
                  ...(pageFacebookParFenetre && cible.format === "REEL"
                    ? ["la couverture de la vidéo"]
                    : []),
                  // Sur le Reel d'une page restée reliée à Meta, Meta les invite juste après (contrat, section 73).
                  ...(profilFacebook || invitesApresCoup ? ["les collaborateurs"] : []),
                ]
              : [];
        if (facebookParFenetre) {
          const facebook = cible.options?.facebook ?? {};
          if (facebook.lieu && !facebook.lieu.nom) {
            resultat.avertissements.push(
              `« ${libelle} » publie par une fenêtre connectée, qui cherche le lieu par son nom. Ajoute le nom du lieu, sinon la publication partira sans.`,
            );
          }
          if (
            profilFacebook &&
            facebook.partagerEnStory &&
            (facebook.lieu?.nom ||
              facebook.humeur ||
              !estVide(facebook.personnes))
          ) {
            resultat.bloquants.push(
              `« ${libelle} » : sur un profil, Facebook ne partage pas en story une publication qui porte un lieu, une humeur ou une identification. Retire le partage en story, ou ces réglages.`,
            );
          }
          if (
            profilFacebook &&
            (facebook.collaborateurs?.length ?? 0) >
              COLLABORATEURS_PROFIL_FACEBOOK_MAX
          ) {
            resultat.bloquants.push(
              `« ${libelle} » : sur un profil, Facebook accepte ${COLLABORATEURS_PROFIL_FACEBOOK_MAX} collaborateurs au plus. Retires-en.`,
            );
          }
        }
        if (pageFacebookParFenetre) {
          const facebook = cible.options?.facebook ?? {};
          if (facebook.humeur && facebook.boutonMessages) {
            resultat.bloquants.push(
              `« ${libelle} » : Facebook n'accepte pas le bouton « Recevoir des messages » avec une humeur. Retire l'un des deux.`,
            );
          }
          if (
            cible.format === "PUBLICATION" &&
            !estVide(facebook.personnes) &&
            !entree.medias.some((media) => media.type === "IMAGE")
          ) {
            resultat.bloquants.push(
              `« ${libelle} » : identifier quelqu'un demande une photo. Ajoute une image ou retire les personnes identifiées.`,
            );
          }
        }
        const reglages = reglagesPropresAMeta(
          cible.reseau,
          cible.format,
          cible.options,
        ).filter(
          (nom) =>
            (!sansMusique || nom !== "la musique") &&
            !posesParLaFenetre.includes(nom),
        );
        if (reglages.length > 0) {
          const voie =
            fournisseur === "NAVIGATEUR"
              ? "publie par une fenêtre connectée, qui n'applique pas encore"
              : "ne publie pas par la connexion officielle Meta, la seule à appliquer pour l'instant";
          resultat.avertissements.push(
            `« ${libelle} » ${voie} ${enumerer(reglages)}. La publication partira sans.`,
          );
        }
      }
      // Recadrage : seule une fenêtre connectée le pose (la connexion Meta ne le propose pas).
      const propresInstagram =
        cible.reseau === "INSTAGRAM" &&
        fournisseur !== "NAVIGATEUR" &&
        fournisseur !== "SIMULATION"
          ? reglagesPropresALaFenetreInstagram(cible.format, cible.options)
          : [];
      if (propresInstagram.length > 0) {
        const horsFenetre = reglagesHorsFenetreInstagram(
          cible.format,
          cible.options,
        );
        resultat.avertissements.push(
          fournisseur === "META" && horsFenetre.length > 0
            ? `« ${libelle} » : une fenêtre ne pose pas ${enumerer(horsFenetre)}, et la connexion Meta ne pose pas ${enumerer(propresInstagram)}. La publication partira par Meta, sans.`
            : fournisseur === "META"
              ? `« ${libelle} » n'a pas de fenêtre Instagram connectée en complément de Meta (page « Connexions »), la seule voie qui pose ${enumerer(propresInstagram)}. La publication partira sans.`
              : `« ${libelle} » ne publie pas par une fenêtre connectée, la seule voie qui pose ${enumerer(propresInstagram)}. La publication partira sans.`,
        );
      }
      // Humeur, identification, bouton messages, story : seule une fenêtre connectée les pose.
      if (cible.reseau === "FACEBOOK" && fournisseur !== "SIMULATION") {
        const parFenetre = fournisseur === "NAVIGATEUR";
        const reglages = parFenetre
          ? []
          : reglagesPropresALaFenetreFacebook(cible.format, cible.options);
        if (reglages.length > 0) {
          resultat.avertissements.push(
            fournisseur === "META" && cible.canal.sousType !== "PROFIL"
              ? `« ${libelle} » : ${enumerer(reglages)} se ${reglages.length > 1 ? "posent" : "pose"} par une fenêtre Facebook connectée, et ce client n'en a pas de prête (aucune, ou plusieurs). La publication partira par Meta, sans.`
              : `« ${libelle} » ne publie pas par une fenêtre connectée, la seule voie qui pose ${enumerer(reglages)}. La publication partira sans.`,
          );
        }
        // Sur une publication, l'invitation ne se pose que dans la rédaction d'un profil : Meta ne la prend que pour un Reel.
        if (
          fournisseur === "META" &&
          cible.format === "PUBLICATION" &&
          !estVide(cible.options?.facebook?.collaborateurs)
        ) {
          resultat.avertissements.push(
            `« ${libelle} » : sur une publication, Facebook n'invite des collaborateurs que depuis un profil, par sa fenêtre connectée. La publication partira sans.`,
          );
        }
        // Musique, recadrage, texte, son : l'écran du Reel d'une page seulement.
        if (parFenetre && cible.canal.sousType === "PROFIL") {
          const montage = montageDuReelFacebook(cible.format, cible.options);
          if (montage.length > 0) {
            resultat.avertissements.push(
              `« ${libelle} » est un profil : ${enumerer(montage)} ne se ${montage.length > 1 ? "posent" : "pose"} que sur le Reel d'une page. La publication partira sans.`,
            );
          }
        }
        // Un profil n'a pas ce bouton : sa rédaction propose « Recevoir des appels ».
        if (
          parFenetre &&
          cible.canal.sousType === "PROFIL" &&
          cible.options?.facebook?.boutonMessages &&
          optionsDisponibles("FACEBOOK", cible.format).includes("fenetreFacebook")
        ) {
          resultat.avertissements.push(
            `« ${libelle} » est un profil : Facebook n'y propose pas le bouton « Recevoir des messages ». La publication partira sans.`,
          );
        }
        if (
          fournisseur === "META" &&
          cible.options?.facebook?.lieu &&
          !cible.options.facebook.lieu.id
        ) {
          resultat.avertissements.push(
            `« ${libelle} » publie par la connexion officielle Meta, qui demande l'identifiant de la page du lieu. Sans lui, la publication partira sans lieu.`,
          );
        }
      }
      if (fournisseur !== "YOUTUBE" && fournisseur !== "SIMULATION") {
        const reglages = reglagesPropresAYoutube(cible.reseau, cible.options);
        if (reglages.length > 0) {
          resultat.avertissements.push(
            `« ${libelle} » ne publie pas par la connexion officielle YouTube, la seule à appliquer ${enumerer(reglages)}. La vidéo partira sans.`,
          );
        }
      }
      if (fournisseur === "META" && cible.reseau === "FACEBOOK") {
        const video = entree.medias.find((media) => media.type === "VIDEO");
        // Pour une vidéo en publication, Meta ne prend pas de lieu.
        if (
          cible.format === "PUBLICATION" &&
          video &&
          cible.options?.facebook?.lieu
        ) {
          resultat.avertissements.push(
            `« ${libelle} » : Meta ne prend pas de lieu pour une vidéo en publication, il ne sera pas ajouté. Choisis le format Reel pour le garder.`,
          );
        }
        const duree = video?.dureeSecondes;
        if (
          voieReelsFacebook(cible.format, cible.options) &&
          typeof duree === "number" &&
          (duree < DUREE_REEL_FACEBOOK.min || duree > DUREE_REEL_FACEBOOK.max)
        ) {
          resultat.bloquants.push(
            `« ${libelle} » : avec la déclaration IA, un lieu ou des collaborateurs, un Reel Facebook dure de ${DUREE_REEL_FACEBOOK.min} à ${DUREE_REEL_FACEBOOK.max} secondes. Cette vidéo dure ${formatDuree(duree)}.`,
          );
        }
      }
      // Commentaires coupés et premier commentaire ne vont pas ensemble.
      if (
        cible.reseau === "INSTAGRAM" &&
        cible.options?.instagram?.commentaires === false &&
        optionsDisponibles(cible.reseau, cible.format).includes(
          "commentairesInstagram",
        ) &&
        (entree.premierCommentaire ?? "").trim() !== ""
      ) {
        resultat.avertissements.push(
          `« ${libelle} » : les commentaires sont coupés, le premier commentaire ne sera donc pas posté sur ce compte.`,
        );
      }
      // Par une fenêtre, le premier commentaire d'une page Facebook n'est pas encore posté (il devrait partir au nom de la page).
      if (
        fournisseur === "NAVIGATEUR" &&
        cible.reseau === "FACEBOOK" &&
        cible.canal.sousType !== "PROFIL" &&
        (entree.premierCommentaire ?? "").trim() !== ""
      ) {
        resultat.avertissements.push(
          `« ${libelle} » : le premier commentaire n'est pas posté par la fenêtre sur une page Facebook. La publication partira sans.`,
        );
      }
    }

    parCible[cible.canalId] = resultat;
    bloquants.push(...resultat.bloquants);
    avertissements.push(...resultat.avertissements);
  }

  const premierCommentaire = (entree.premierCommentaire ?? "").trim();
  if (premierCommentaire !== "" && entree.cibles.length > 0) {
    const sans = [
      ...new Set(
        entree.cibles
          .filter((c) => !RESEAUX[c.reseau].premierCommentaire)
          .map((c) => RESEAUX[c.reseau].sur),
      ),
    ];
    if (
      sans.length ===
      new Set(entree.cibles.map((c) => RESEAUX[c.reseau].sur)).size
    ) {
      avertissements.push(
        "Le premier commentaire ne sera publié sur aucun des réseaux choisis.",
      );
    } else if (sans.length > 0) {
      avertissements.push(
        `Le premier commentaire ne sera pas publié ${enumerer(sans)}.`,
      );
    }
  }

  return {
    parCible,
    bloquants: dedoublonner(bloquants),
    avertissements: dedoublonner(avertissements),
  };
}
