/**
 * Suivi des activités d'un compte (contrat, section 25) : la forme du réglage
 * rangé dans `Canal.suiviActivite`, et la règle de réponse programmée.
 *
 * Ce fichier ne touche pas à la base : l'écran, les actions et le connecteur
 * s'en servent tous les trois.
 */
import type { Reseau } from "@myc/planner-prisma";
import { z } from "zod";

/** Réseaux dont le passage de suivi est écrit (parcours `travaux.SUIVRE_ACTIVITE` du poste). */
/** YouTube : par l'API de la chaîne seulement (section 52), jamais par une fenêtre. */
/** Fiche Google : ses avis, lus et répondus par l'extension Chrome (section 61), jamais par une fenêtre. */
export const RESEAUX_SUIVIS: readonly Reseau[] = ["TIKTOK", "LINKEDIN", "INSTAGRAM", "FACEBOOK", "YOUTUBE", "GBP"];

/**
 * Réseaux où un « J'aime » posé depuis la fenêtre n'est pas gardé : il n'est ni proposé, ni réglé, ni tenté.
 * TikTok (11 décembre 2026) : le clic du poste comme le clic à la main dans la fenêtre disparaissent après rechargement.
 */
export const AIME_HORS_FENETRE: Partial<Record<Reseau, string>> = {
  TIKTOK: "TikTok ne garde pas les « J'aime » posés depuis la fenêtre du Planner, même cliqués à la main : ils se posent dans l'application TikTok.",
  GBP: "Un avis Google ne s'aime pas : on y répond.",
};

/** Pourquoi le « J'aime » ne peut pas partir du Planner sur ce réseau, ou `null` s'il le peut. */
export function aimeHorsFenetre(reseau: Reseau): string | null {
  return AIME_HORS_FENETRE[reseau] ?? null;
}

/**
 * TikTok (30 décembre 2026) : il répond « d'accord » à l'abonnement posé depuis la fenêtre, l'affiche, puis l'efface
 * en silence. Le robot ne clique donc plus : l'abonné reste dans la liste, avec le lien vers son profil, et le relevé
 * du lendemain retire tout seul ceux que la personne a suivis dans l'application.
 */
export const SUIVI_HORS_FENETRE: Partial<Record<Reseau, string>> = {
  TIKTOK: "TikTok efface les abonnements posés depuis un ordinateur : ils se font dans l'application, avec le bouton « Ouvrir dans TikTok » de la liste.",
};

/** Pourquoi l'abonnement en retour se fait à la main sur ce réseau, ou `null` si le Planner le pose. */
export function suiviHorsFenetre(reseau: Reseau): string | null {
  return SUIVI_HORS_FENETRE[reseau] ?? null;
}

/** Un abonné à suivre à la main quitte la liste après ces jours : elle reste courte. */
export const JOURS_ABONNE_A_LA_MAIN = 7;

/**
 * Comptes qui ne peuvent pas s'abonner en retour : une page LinkedIn ne suit pas une personne,
 * et le geste n'est pas écrit pour Facebook. Leurs nouveaux abonnés sont listés pour
 * information (rangés hors de « À traiter »).
 */
export function suiviEnRetourImpossible(reseau: Reseau, sousType: string | null | undefined): string | null {
  if (reseau === "LINKEDIN" && sousType !== "PROFIL") {
    return "Une page LinkedIn ne peut pas s'abonner à une personne : ses nouveaux abonnés sont listés pour information.";
  }
  if (reseau === "GBP") return "Une fiche Google n'a pas d'abonnés : seuls ses avis sont suivis.";
  if (reseau === "FACEBOOK") return "L'abonnement en retour n'est pas encore écrit pour Facebook : les nouveaux abonnés sont listés pour information.";
  return null;
}

/** Longueur d'une réponse à un commentaire, par réseau (TikTok : 150 caractères ; LinkedIn : la longueur par défaut). */
export const REPONSE_MAX: Partial<Record<Reseau, number>> = { TIKTOK: 150, GBP: 4000 };
export const REPONSE_MAX_DEFAUT = 500;

export function reponseMax(reseau: Reseau): number {
  return REPONSE_MAX[reseau] ?? REPONSE_MAX_DEFAUT;
}

export const REGLES_REPONSE_MAX = 20;
export const GESTES_PAR_JOUR_DEFAUT = 30;
export const GESTES_PAR_JOUR_MAX = 100;

/** Heures des passages de lecture, à l'heure de Zurich. */
// 6 h 30 : relevé avant le passage de l'agent (7 h), qui répond aux commentaires de la nuit.
export const HEURES_PASSAGE: Record<1 | 2, readonly string[]> = { 1: ["06:30"], 2: ["06:30", "17:00"] };

/** « Si le commentaire contient l'un de ces mots, répondre ceci. » */
export const SchemaRegleReponse = z.object({
  mots: z.array(z.string().trim().min(2).max(60)).min(1).max(10),
  reponse: z.string().trim().min(1).max(REPONSE_MAX_DEFAUT),
});
export type RegleReponse = z.infer<typeof SchemaRegleReponse>;

export const SchemaSuiviActivite = z.object({
  /** Le suivi est-il allumé pour ce compte ? Éteint : aucun passage. Allumé d'office (demande d'Arthur, 18.12) : tout compte prêt est suivi. */
  actif: z.boolean().default(true),
  passagesParJour: z.union([z.literal(1), z.literal(2)]).default(1),
  /** Aimer chaque nouveau commentaire reçu. */
  aimerCommentaires: z.boolean().default(false),
  /** S'abonner en retour à chaque nouvel abonné. */
  suivreEnRetour: z.boolean().default(false),
  /** Réponses programmées : la première règle qui correspond l'emporte. */
  reponses: z.array(SchemaRegleReponse).max(REGLES_REPONSE_MAX).default([]),
  /** Gestes (j'aime, réponses, abonnements) par jour, au plus. */
  gestesParJour: z.number().int().min(1).max(GESTES_PAR_JOUR_MAX).default(GESTES_PAR_JOUR_DEFAUT),
});
export type SuiviActivite = z.infer<typeof SchemaSuiviActivite>;

export const SUIVI_PAR_DEFAUT: SuiviActivite = SchemaSuiviActivite.parse({});

/** Le réglage rangé sur le compte ; absent ou illisible : suivi éteint. */
export function lireSuivi(brut: unknown): SuiviActivite {
  const lu = SchemaSuiviActivite.safeParse(brut ?? {});
  return lu.success ? lu.data : SUIVI_PAR_DEFAUT;
}

function sansAccents(texte: string): string {
  return texte.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** La réponse programmée pour ce commentaire, ou `null` si aucune règle ne correspond. */
export function reponsePour(texte: string | null | undefined, regles: readonly RegleReponse[], reseau: Reseau): string | null {
  const lu = sansAccents(texte ?? "");
  if (!lu.trim()) return null;
  for (const regle of regles) {
    if (regle.mots.some((mot) => lu.includes(sansAccents(mot)))) return regle.reponse.slice(0, reponseMax(reseau));
  }
  return null;
}

/** Une activité telle que l'écran et le connecteur la reçoivent. */
export interface ActiviteVue {
  id: string;
  type: "COMMENTAIRE" | "ABONNE";
  canalId: string;
  auteur: string;
  auteurUrl: string | null;
  texte: string | null;
  publication: string | null;
  vueLe: string;
  aAimer: boolean;
  aimeLe: string | null;
  reponse: string | null;
  reponduLe: string | null;
  aSuivre: boolean;
  suiviLe: string | null;
  demandePar: string | null;
  incident: string | null;
  classeeLe: string | null;
  /** Texte préparé par un agent, à valider (écrans de l'équipe seulement, section 101). */
  reponseProposee?: string;
}

/** Réseaux sociaux montrés dans l'espace « Engagement » d'un client (ni Google Business, ni le site web). */
export const RESEAUX_SOCIAUX: readonly Reseau[] = ["FACEBOOK", "INSTAGRAM", "LINKEDIN", "TIKTOK", "YOUTUBE"];

/** Réseaux de l'espace « Engagement » : les réseaux sociaux, plus les avis des fiches Google (section 61). */
export const RESEAUX_ENGAGEMENT: readonly Reseau[] = [...RESEAUX_SOCIAUX, "GBP"];

/** Un avis Google est rangé comme un commentaire ; sa note est dans `publication` : « Avis Google · 4/5 ». */
/** Recommandations d'une page Facebook (section 63) : rangées comme des commentaires, leur sens dans `publication`. */
export const RECOMMANDATION_FACEBOOK = { oui: "Recommandation Facebook", non: "Ne recommande pas · Facebook" } as const;
export function recommandationFacebook(publication: string | null | undefined): "oui" | "non" | null {
  if (publication === RECOMMANDATION_FACEBOOK.oui) return "oui";
  if (publication === RECOMMANDATION_FACEBOOK.non) return "non";
  return null;
}
export const AIME_RECOMMANDATION = "Une recommandation Facebook ne s'aime pas : on y répond.";

export const noteAvis = (n: number) => `Avis Google · ${n}/5`;
export function etoilesAvis(publication: string | null | undefined): number | null {
  const n = /^Avis Google · ([1-5])\/5$/.exec(publication ?? "")?.[1];
  return n ? Number(n) : null;
}

/**
 * Le texte d'un avis Google. Un avis laissé sans commentaire a été relevé avec une mention
 * de la fiche à la place (profil de l'auteur, mois de la visite, questions de Google) :
 * ce n'est pas un texte, l'avis est rendu comme une note seule.
 */
const MENTIONS_GOOGLE: readonly RegExp[] = [
  /^(Local Guide ?• ?)?\d[\d ]* (avis|photos?)( ?• ?\d[\d ]* photos?)?$/i,
  /^Local Guide$/i,
  /^Visité en \p{L}+( \d{4})?$/iu,
  /^\d+(\W\d+)? personnes?(, \d+(\W\d+)? personnes?)*$/i,
  /^(Peu|Moyennement|Assez|Très) élevé \(.*\)$/i,
  /^Réservations? (recommandées?|obligatoires?|non (requises?|nécessaires?|obligatoires?))$/i,
  /^Stationnement .*trouver$/i,
  /^Espace repas (intérieur|extérieur)$/i,
  /^Durée de l'intervention$/i,
];
export function texteAvis(texte: string | null): string | null {
  // Google met des espaces insécables entre le nombre et son mot.
  const lu = texte?.replace(/\s+/g, " ").trim() ?? "";
  return lu && !MENTIONS_GOOGLE.some((m) => m.test(lu)) ? texte : null;
}

/** Reste-t-il quelque chose à faire sur cette activité ? Même règle que la liste « À traiter » de `listerActivites`. */
/**
 * Trois colonnes dans « À traiter » (demande d'Arthur, 18.12) : les avis (fiches Google,
 * recommandations Facebook), les commentaires des réseaux, les nouveaux abonnés.
 */
export type FamilleActivite = "avis" | "commentaires" | "abonnes";
export const FAMILLES_ACTIVITE: readonly FamilleActivite[] = ["avis", "commentaires", "abonnes"];
export function familleActivite(a: Pick<ActiviteVue, "type" | "publication">, reseau: Reseau | null | undefined): FamilleActivite {
  if (a.type === "ABONNE") return "abonnes";
  return reseau === "GBP" || recommandationFacebook(a.publication) !== null ? "avis" : "commentaires";
}

export function resteATraiter(a: ActiviteVue): boolean {
  if (a.classeeLe) return false;
  if (a.type === "ABONNE") return !a.suiviLe;
  return !a.reponduLe && (!a.aimeLe || Boolean(a.reponse) || Boolean(a.incident));
}

/** Un compte dont les activités peuvent être suivies, avec son réglage et son dernier passage. */
export interface CompteSuivi {
  canalId: string;
  reseau: Reseau;
  libelle: string;
  marqueId: string;
  marque: string;
  /** Le compte est relié à une fenêtre connectée : un passage peut se faire. */
  pret: boolean;
  /** Pourquoi un passage ne peut pas se faire, en clair. */
  motif: string | null;
  /** Pourquoi ce compte ne peut pas s'abonner en retour (page LinkedIn), ou `null` s'il le peut. */
  sansSuiviEnRetour: string | null;
  /** Pourquoi un commentaire de ce compte ne peut pas être aimé d'ici, ou `null` s'il le peut. */
  sansAime: string | null;
  /** Essai à blanc sur ce compte : les gestes sont trouvés, rien n'est cliqué. */
  aBlanc: boolean;
  suivi: SuiviActivite;
  dernierPassage: { le: string; statut: string; message: string | null } | null;
  /** Gestes en attente du prochain passage. */
  enAttente: number;
}

/** « Suivre en retour automatiquement » se propose : le compte peut être lu, est suivi, et sait s'abonner. */
export function suiviEnRetourReglable(compte: Pick<CompteSuivi, "pret" | "sansSuiviEnRetour" | "suivi">): boolean {
  return compte.pret && compte.suivi.actif && !compte.sansSuiviEnRetour;
}
