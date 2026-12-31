/**
 * Agent d'un client (contrat, section 44) : formes et limites. Sans base :
 * utilisable dans le navigateur comme sur le serveur.
 */
import type { FormatCible, Reseau } from "@myc/planner-prisma";
import { z } from "zod";

import { SchemaBande } from "@planner/lib/agent/bande";

import { optionsParDefaut, RESEAUX, type OptionsCible } from "@planner/lib/reseaux";

/** Propositions déposées par jour et par client, pas une de plus. */
export const PROPOSITIONS_PAR_JOUR = 3;
/** Une proposition vise les sept jours à venir au plus. */
export const HORIZON_JOURS = 7;
export const PROPOSITIONS_GARDEES = 60;
export const TEXTE_PROPOSE_MAX = 2200;

/** Le montage automatique (section 47) : 24 plans d'un temps de musique chacun, de trois à six vidéos. */
export const MONTAGE_PASSAGES = 24;
export const MONTAGE_VOITURES = { min: 3, max: 6 } as const;

/**
 * Les façons de monter (section 54). Pour varier : un format n'est jamais repris dans le
 * montage suivant, et un son repris attend six montages avant de revenir.
 */
export const FORMATS_MONTAGE = {
  rafale: { voitures: [3, 6], passages: [24, 24], parcours: 0.6, description: "3 à 6 voitures, 24 plans très courts, une voiture après l'autre (le format d'origine)." },
  duel: { voitures: [2, 2], passages: [12, 16], parcours: 1.2, description: "2 voitures en alternance, marquées A et B, autant de plans chacune (12 à 16 en tout), puis l'écran partagé « A or B? »." },
  trio: { voitures: [3, 3], passages: [12, 18], parcours: 1.2, description: "3 voitures l'une après l'autre, numérotées 1, 2, 3, autant de plans chacune (12 à 18 en tout), puis les trois ensemble « 1, 2 or 3? »." },
  solo: { voitures: [1, 1], passages: [6, 9], parcours: 1.2, description: "1 seule voiture, 6 à 9 plans au ralenti, deux temps chacun : pour une voiture qui se suffit." },
  details: { voitures: [1, 1], passages: [7, 9], parcours: 1, description: "1 seule voiture : des gros plans de détails, puis les trois derniers plans la révèlent entière (7 à 9 plans, deux temps chacun)." },
  clip: { voitures: [1, 1], passages: [2, 2], parcours: 0, description: "1 seule vidéo, un passage d'un seul tenant avec son son d'origine : passages = [début, fin], de 5 à 40 secondes, et une accroche en haut de l'écran (champ accroche). Sans son repris. Peut revenir à chaque montage." },
  livre: { voitures: [0, 0], passages: [0, 0], parcours: 0, description: "Reel « bande-annonce » créé à partir des images de la médiathèque du client (couvertures, photos) : 3 à 6 planches (champ planches), chacune avec sa phrase, musique douce créée ici, 12 à 20 secondes. Pour les clients qui créent leurs propres contenus. Peut revenir à chaque montage." },
  bande_annonce: { voitures: [0, 0], passages: [0, 0], parcours: 0, description: "Reel monté plan par plan (champ bande) sur le modèle d'une vidéo donnée en exemple : 3 à 14 plans courts pris dans les images et les vidéos du client ou dans une matière dessinée, grandes phrases qui frappent, nom tapé à la machine, silence, puis l'objet (livre, produit) en relief ; bande-son créée ici (angoisse, mystère, épique ou douceur). 10 à 45 secondes." },
  lecture: { voitures: [0, 0], passages: [0, 0], parcours: 0, description: "Reel « lecture » : un extrait du livre qui s'écrit phrase après phrase sur sa couverture floutée, comme une page qu'on lit, musique douce, 20 à 60 secondes (champ planches : la couverture puis 3 à 8 phrases de l'extrait, sans image après la première). Peut revenir à chaque montage." },
  carrousel: { voitures: [0, 0], passages: [0, 0], parcours: 0, description: "Carrousel d'images créé ici (1080x1350) : 3 à 8 planches, la première accroche, la dernière invite à agir. Instagram et Facebook seulement." },
  visuel: { voitures: [0, 0], passages: [0, 0], parcours: 0, description: "Une seule image créée ici (1080x1350) : une planche. Instagram, Facebook et fiche Google." },
  story: { voitures: [0, 0], passages: [0, 0], parcours: 0, description: "Une story verticale créée ici (1080x1920) : une planche. Instagram et Facebook seulement, publiée en story." },
} as const satisfies Record<string, { voitures: readonly [number, number]; passages: readonly [number, number]; parcours: number; description: string }>;
export type FormatMontage = keyof typeof FORMATS_MONTAGE;
export const LISTE_FORMATS = Object.keys(FORMATS_MONTAGE) as [FormatMontage, ...FormatMontage[]];
/**
 * Un format ne revient pas dans le montage suivant (sauf ceux de `FORMATS_LIBRES`).
 * 1 et non 2 (20.12, demande d'Arthur) : avec quatre formats permis (trio écarté),
 * un repos de 2 n'en laissait que deux, et les trois vidéos du jour étaient impossibles.
 */
export const FORMAT_REPOS = 1;
/** Formats qui échappent à la rotation : « clip » (comptes de séquences) et les créations à partir des images du client. */
export const FORMATS_LIBRES: readonly FormatMontage[] = ["clip", "bande_annonce", "livre", "lecture", "carrousel", "visuel", "story"];
/** Créés à partir des images de la médiathèque du client (champ `planches`), sans vidéo reprise. */
export const FORMATS_CREES: readonly FormatMontage[] = ["bande_annonce", "livre", "lecture", "carrousel", "visuel", "story"];
/** Ce que rend le poste : une vidéo et sa couverture, ou des images. */
export const FORMATS_IMAGES: readonly FormatMontage[] = ["carrousel", "visuel", "story"];
/** Nombre de planches par format créé. */
export const PLANCHES: Partial<Record<FormatMontage, readonly [number, number]>> = { livre: [3, 6], lecture: [4, 9], carrousel: [3, 8], visuel: [1, 1], story: [1, 1] };
/** Un son repris ne revient pas avant ce nombre de montages. */
export const SON_REPOS = 6;
/** Ce que chaque plan parcourt dans la vidéo d'origine, en secondes. */
export const MONTAGE_PARCOURS = 0.6;

/** Publier tout seul (section 50) : le temps qu'il faut à la fenêtre pour programmer chez le réseau. */
export const SEUL_AVANCE_MINUTES = 15;
/** Début du titre des publications programmées par l'agent : c'est ainsi que le calendrier les montre. */
export const TITRE_AGENT = "Agent · ";
/** Début du titre des stories automatiques (section 77) : leur échec ne coupe pas « Publier tout seul ». */
export const TITRE_STORY = "Story · ";
/** La story part ce temps après la vidéo parue ; une vidéo parue depuis plus longtemps que la fenêtre n'en a plus. */
export const STORY_DELAI_MINUTES = 10;
export const STORY_FENETRE_HEURES = 3;
/** Une story vidéo dure 60 secondes au plus ; au-delà, c'est la couverture qui part. */
export const STORY_VIDEO_MAX_SECONDES = 60;

const couleur = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Une couleur s'écrit #RRVVBB.");
/** Mise en page « affiche » (section 79) : panneau de couleur, photo encadrée, grand titre, planches numérotées, fin foncée. */
export const SchemaPresentation = z.object({
  couleurs: z.object({ principale: couleur, fond: couleur, encre: couleur, etiquette: couleur }),
  etiquette: z.string().trim().max(24, "L'étiquette : 24 caractères au plus.").default(""),
  surtitre: z.string().trim().max(40, "Le surtitre : 40 caractères au plus.").default(""),
  devise: z.string().trim().max(40, "La devise de fin : 40 caractères au plus.").default(""),
});
/** Formats qui acceptent une présentation. */
export const FORMATS_PRESENTATION: readonly FormatMontage[] = ["carrousel", "visuel", "story"];

/** Écart de clarté entre deux couleurs (WCAG) : 4,5 au moins pour qu'un texte se lise. */
export function contraste(a: string, b: string): number {
  const clarte = (h: string) => {
    const [r, v, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * v + 0.0722 * bl;
  };
  const [haut, bas] = [clarte(a), clarte(b)].sort((x, y) => y - x);
  return (haut + 0.05) / (bas + 0.05);
}

/** Les liens écrits dans une demande : le robot les ouvre avant de refaire (section 79). */
export { liensDe } from "@planner/lib/exemples/regles";

export const SchemaPlanMontage = z.object({
  /** Absent dans les montages d'avant la section 54 : « rafale ». */
  format: z.enum(["rafale", "duel", "trio", "solo", "details", "clip", "bande_annonce", "livre", "lecture", "carrousel", "visuel", "story"]).default("rafale"),
  titre: z.string(),
  sousTitre: z.string(),
  position: z.enum(["haut", "bas"]),
  /** Duel et trio : le nom écrit à l'écran (une marque, une couleur) au lieu de A, B ou 1, 2, 3. */
  voitures: z.array(z.object({ videoId: z.string(), passages: z.array(z.number()), nom: z.string().optional() })),
  /** Duel et trio : la question de l'écran de fin, au lieu de « A OR B? ». */
  question: z.string().optional(),
  /** Clip : la phrase d'accroche écrite en haut de l'écran pendant toute la vidéo. */
  accroche: z.string().optional(),
  /** Clip : la bande de la vidéo d'origine où se trouve le jeu (part de la hauteur), sans le texte ni le visage autour. */
  zone: z.object({ haut: z.number(), bas: z.number() }).optional(),
  couverture: z.object({ videoId: z.string(), instant: z.number() }),
  /** Formats créés (section 58) : les planches, chacune une image de la médiathèque (facultative après la première) et sa phrase. */
  planches: z.array(z.object({ mediaId: z.string().nullable(), texte: z.string(), titre: z.string().optional() })).optional(),
  /** Bande-annonce (section 99) : les plans, la couleur des phrases, l'ambiance du son et l'objet de la fin. */
  bande: SchemaBande.optional(),
  /** Carrousel, visuel, story : la mise en page « affiche » (section 79) ; absente : la présentation d'origine. */
  presentation: SchemaPresentation.optional(),
  /** La vidéo virale dont le son est repris (section 48) ; null : musique fabriquée pour la vidéo. */
  son: z.object({ videoId: z.string() }).nullable().default(null),
});
export type PlanMontage = z.infer<typeof SchemaPlanMontage>;

export const SchemaPropositionAgent = z.object({
  id: z.string(),
  creeLe: z.string(),
  /** Jour du dépôt, dans le fuseau du client. */
  jour: z.string(),
  /** Le sujet, en quelques mots. */
  idee: z.string(),
  /** Pourquoi cette idée, avec les chiffres ou la consigne qui la soutiennent. */
  pourquoi: z.string(),
  /** La vidéo à monter ou à choisir. */
  video: z.string(),
  texte: z.string(),
  /** Le texte adapté à chaque compte (par canalId), même ceux qui ne sont pas cochés ; absent : `texte`. Section 60. */
  textes: z.record(z.string(), z.string()).default({}),
  heureLocale: z.string(),
  /** L'heure de chaque compte (par canalId) quand elle diffère de `heureLocale` : un post par réseau, à son heure. Section 62. */
  heures: z.record(z.string(), z.string()).default({}),
  canalIds: z.array(z.string()),
  mediaIds: z.array(z.string()),
  /** Vidéo montée sur le poste : le plan, puis la couverture quand elle est prête (la vidéo arrive dans `mediaIds`). */
  montage: z
    .object({ plan: SchemaPlanMontage, sonRepris: z.string().nullable().default(null), auteurs: z.array(z.string()), travailId: z.string().nullable(), couvertureId: z.string().nullable() })
    .nullable()
    .default(null),
  /**
   * a_retoucher : la personne a demandé une modification, l'agent refait la proposition ;
   * retouchee : remplacée par sa nouvelle version (`remplaceePar`). Section 59.
   */
  statut: z.enum(["a_decider", "acceptee", "refusee", "a_retoucher", "retouchee"]),
  decideLe: z.string().nullable(),
  decidePar: z.string().nullable(),
  /** Texte retenu quand la personne l'a corrigé ; null sinon. */
  texteCorrige: z.string().nullable(),
  /** Par compte : le texte que la personne a préféré à celui de l'agent. */
  textesCorriges: z.record(z.string(), z.string()).nullable().default(null),
  motif: z.string().nullable(),
  publicationId: z.string().nullable(),
  /** Toutes les publications créées à l'acceptation (une par heure différente) ; la première est aussi dans `publicationId`. */
  publicationIds: z.array(z.string()).default([]),
  /** Publier tout seul : pourquoi l'agent l'a laissée à l'équipe ; null sinon. */
  seul: z.string().nullable().default(null),
  /** Réglages YouTube choisis par l'agent (catégorie, mots-clés), posés sur la vidéo YouTube à l'acceptation. */
  youtube: z.object({ categorie: z.string().optional(), motsCles: z.array(z.string()).optional() }).nullable().default(null),
  /** La modification demandée : sur la proposition à refaire, puis recopiée sur sa nouvelle version. */
  /** canalId : la modification ne porte que sur le texte de ce compte ; absent : sur tout (visuel, idée, tous les réseaux). Section 62. */
  retouche: z.object({ demande: z.string(), parNom: z.string(), le: z.string(), canalId: z.string().nullable().default(null), /** Pourquoi l'agent n'a pas pu la faire (lien illisible…), montré sur la carte ; null : en cours. Section 79. */ blocage: z.string().nullable().default(null) }).nullable().default(null),
  /** Nouvelle version : la proposition qu'elle remplace, et son numéro (1 pour la première). */
  versionDe: z.string().nullable().default(null),
  version: z.number().int().positive().default(1),
  remplaceePar: z.string().nullable().default(null),
  /** Les lignes de « Matière du jour » sur lesquelles l'idée s'appuie (section 65). */
  matiereIds: z.array(z.string()).default([]),
  /** La story Instagram qui a suivi la vidéo (section 77) ; `raison` : pourquoi il n'y en a pas eu. */
  story: z.object({ publicationId: z.string().nullable(), raison: z.string().nullable() }).nullable().default(null),
});
export type PropositionAgent = z.infer<typeof SchemaPropositionAgent>;

export const SchemaAgent = z.object({
  actif: z.boolean(),
  changeLe: z.string(),
  changePar: z.string(),
  /** Publier tout seul (section 50). `arret` : la raison d'un arrêt de sécurité. */
  autonome: z
    .object({ actif: z.boolean(), parId: z.string(), parNom: z.string(), changeLe: z.string(), arret: z.string().nullable() })
    .nullable()
    .default(null),
  /** Story Instagram après chaque vidéo parue (section 77). */
  stories: z.object({ actif: z.boolean(), parId: z.string(), parNom: z.string(), changeLe: z.string() }).nullable().default(null),
  /** Les robots créés pour ce client, en une phrase ; null : les robots communs s'en chargent (section 77). */
  robots: z.string().nullable().default(null),
  propositions: z.array(SchemaPropositionAgent),
});
export type Agent = z.infer<typeof SchemaAgent>;

/** Heure passée sans décision : la proposition ne se valide plus. */
/** Le texte d'une proposition pour un compte : le sien, sinon le texte commun. */
export const texteDuCompte = (p: Pick<PropositionAgent, "texte" | "textes">, canalId: string) => p.textes[canalId] ?? p.texte;
/** L'heure de sortie d'un compte (section 62) ; absente : l'heure de la proposition. */
export const heureDuCompte = (p: Pick<PropositionAgent, "heureLocale" | "heures">, canalId: string) => p.heures[canalId] ?? p.heureLocale;

/** Le format de publication d'une proposition sur un réseau : images créées ou vidéo courte. */
export function formatDeProposition(p: Pick<PropositionAgent, "montage">, reseau: Reseau): FormatCible {
  const format = p.montage?.plan.format;
  if (format === "story") return "STORY";
  if (format === "visuel") return reseau === "GBP" ? "GBP_ACTUALITE" : "PUBLICATION";
  if (format === "carrousel") return reseau === "INSTAGRAM" ? "CARROUSEL" : reseau === "GBP" ? "GBP_ACTUALITE" : "PUBLICATION";
  const formats: readonly FormatCible[] = RESEAUX[reseau].formats;
  return (["REEL", "SHORT", "VIDEO"] as const).find((f) => formats.includes(f)) ?? RESEAUX[reseau].formatParDefaut;
}

/** YouTube veut un titre : la première phrase du texte, sans hashtag. */
export const titreYoutube = (texte: string) => texte.split("\n")[0].replace(/#\S+/g, "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 100);

/** La couverture du montage, là où le réseau en prend une. */
function avecCouverture(options: OptionsCible, reseau: Reseau, mediaId: string): OptionsCible {
  const couverture = { mediaId };
  if (reseau === "TIKTOK" && options.tiktok) return { ...options, tiktok: { ...options.tiktok, couverture } };
  if (reseau === "INSTAGRAM" && options.instagram) return { ...options, instagram: { ...options.instagram, couverture } };
  if (reseau === "YOUTUBE" && options.youtube) return { ...options, youtube: { ...options.youtube, miniature: couverture } };
  if (reseau === "FACEBOOK") return { ...options, facebook: { ...options.facebook, couverture } };
  return options;
}

/** Le post de départ d'un compte (section 62) : format, titre et réglages du réseau, tels que l'agent les a voulus. */
export function postDeDepart(
  p: Pick<PropositionAgent, "montage" | "youtube" | "texte" | "textes">,
  compte: { id: string; reseau: Reseau },
): { format: FormatCible; titre: string; options: OptionsCible } {
  const format = formatDeProposition(p, compte.reseau);
  let options = optionsParDefaut(compte.reseau, format);
  if (options.youtube && p.youtube) options = { ...options, youtube: { ...options.youtube, ...p.youtube } };
  if (p.montage?.couvertureId) options = avecCouverture(options, compte.reseau, p.montage.couvertureId);
  return { format, titre: compte.reseau === "YOUTUBE" ? titreYoutube(texteDuCompte(p, compte.id)) : "", options };
}

/** Longueur d'une demande de modification. */
export const RETOUCHE_MAX = 600;

/** Le bout de message du poste (`poste/parcours/_monter.mjs`) quand la vidéo ou la musique reprise n'existe plus. */
export const SOURCE_DISPARUE = "n'est plus disponible";

/** Ne prend plus de place dans les propositions du jour : refusée, ou remplacée par sa nouvelle version. */
/** Section 89 : jours où l'on cherche un dépôt passé, pour savoir que le robot de ce client travaille d'habitude. */
export const SECOURS_JOURS = 7;

/**
 * Le robot de ce client n'a rien déposé aujourd'hui alors qu'il le fait d'habitude (section 89). Une proposition
 * du jour, même refusée, montre que son robot est passé. Réservé aux clients en « Publier tout seul ».
 */
export function robotEnPanne(agent: Agent, aujourdhui: string): boolean {
  if (!agent.actif || agent.robots === null || !agent.autonome?.actif) return false;
  const debut = new Date(Date.parse(`${aujourdhui}T00:00:00Z`) - SECOURS_JOURS * 86_400_000).toISOString().slice(0, 10);
  return !agent.propositions.some((p) => p.jour === aujourdhui) && agent.propositions.some((p) => p.jour >= debut && p.jour < aujourdhui);
}

export const estEcartee = (p: Pick<PropositionAgent, "statut">) => p.statut === "refusee" || p.statut === "retouchee";

export const estPerimee = (p: Pick<PropositionAgent, "statut" | "heureLocale">, maintenantLocal: string) =>
  p.statut === "a_decider" && p.heureLocale <= maintenantLocal;

/**
 * Section 105 : le jour dans lequel compte chaque nouvelle proposition. D'abord les trois places d'aujourd'hui ;
 * une fois prises, une proposition datée d'un jour suivant compte dans les trois de ce jour-là, qui est alors prêt
 * d'avance. `null` : plus de place. `comptent` : les propositions déjà là, sans les refusées ni les annulées.
 */
export function joursDesPropositions(comptent: readonly Pick<PropositionAgent, "jour" | "heureLocale">[], heures: readonly string[], aujourdhui: string): (string | null)[] {
  const deja = comptent.map((p) => ({ jour: p.jour, date: p.heureLocale.slice(0, 10) }));
  return heures.map((heure) => {
    const date = heure.slice(0, 10);
    const jour =
      deja.filter((p) => p.jour === aujourdhui).length < PROPOSITIONS_PAR_JOUR
        ? aujourdhui
        : date > aujourdhui && deja.filter((p) => p.jour === date || p.date === date).length < PROPOSITIONS_PAR_JOUR
          ? date
          : null;
    if (jour) deja.push({ jour, date });
    return jour;
  });
}

export interface EtatMontage {
  etat: "en_cours" | "pret" | "rate";
  message: string | null;
}

/** Le texte pour un autre réseau que TikTok : même nom, peut-être une autre personne ; l'auteur y est cité sans être tagué. */
export const sansMentions = (texte: string, auteurs: readonly string[]) =>
  auteurs.reduce((t, a) => t.replaceAll(`@${a}`, a), texte);
