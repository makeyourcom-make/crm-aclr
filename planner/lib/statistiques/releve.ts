/**
 * Relevé des chiffres des comptes (contrat, section 19).
 *
 * Une fois par jour (app/api/cron/statistiques), ou à la demande depuis l'écran
 * « Statistiques », le Planner lit les chiffres des comptes reliés par une
 * connexion officielle et les range dans `ReleveCanal` : un relevé par compte
 * et par jour, celui du jour remplace le précédent.
 *
 *   YouTube (accord Google)      : abonnés, vues totales, nombre de vidéos, interactions,
 *                                  et les vues jour par jour (YouTube Analytics).
 *   Facebook, Instagram (Meta)   : abonnés, nombre de contenus (Instagram), interactions,
 *                                  et, avec l'accord étendu, les vues et la portée jour par jour.
 *   LinkedIn, TikTok             : le nombre d'abonnés est lu dans la fenêtre connectée du
 *                                  compte ; le relevé met la lecture dans la file du poste
 *                                  (lib/statistiques/fenetres.ts).
 *   Les autres comptes           : pas de source ; l'équipe peut saisir le nombre d'abonnés
 *                                  à la main (`enregistrerReleveManuel`).
 *
 * Les vues et la portée sont un plus : si la plateforme les refuse (accord étendu
 * pas encore donné, YouTube Analytics pas activé), le reste du relevé est gardé et
 * le motif est rendu dans le résumé.
 *
 * Elles sont aussi reprises en arrière, pour que les vues sur 180 et 365 jours
 * ne soient pas vides : à chaque relevé, une tranche plus ancienne est demandée
 * pour chaque compte, jusqu'à la profondeur de `HISTORIQUE`.
 *
 * Le relevé ne fait que lire. Il ne change jamais l'état de connexion d'un compte
 * à partir d'un refus de Meta : une autorisation manquante pour un chiffre ne doit
 * pas faire passer « à reconnecter » un compte qui publie très bien.
 */
import type { Canal, Reseau } from "@myc/planner-prisma";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurMetier } from "@planner/lib/erreurs";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { localVersUtc } from "@planner/lib/dates";
import {
  abonnesPage,
  chiffresInstagram,
  datesContenusInstagram,
  datesPublicationsPage,
  ErreurMeta,
  interactionsInstagram,
  interactionsPage,
  porteeInstagram,
  vuesEtPorteePage,
  vuesInstagram,
} from "@planner/lib/meta/api";
import { jetonPageDuCanal } from "@planner/lib/meta/connexion";
import { releverMomentsInstagram } from "@planner/lib/moments";
import { releverContenus } from "@planner/lib/resultats/releve";
import { marquesSuivies } from "@planner/lib/resultats/stockage";
import { enParallele } from "@planner/lib/parallele";
import { exigerAccesMarque, whereMarques, type Acteur } from "@planner/lib/permissions";
import { cleDeDate, cleDuJour, decalerJour, FENETRE_INTERACTIONS_JOURS } from "@planner/lib/statistiques/calcul";
import { demanderLectures, type DemandeLectures } from "@planner/lib/statistiques/fenetres";
import { JOURS_PARUTIONS, rangerParutions, type DatesLues } from "@planner/lib/statistiques/parutions";
import { ranger, rangerParJour, SANS_CHIFFRES, type Chiffres, type ChiffresDuJour } from "@planner/lib/statistiques/rangement";
import { releverRechercheSites } from "@planner/lib/statistiques/recherche-site";
import { releverBing } from "@planner/lib/bing/releve";
import { chiffresChaine, datesVideos, ErreurYoutube, interactionsVideosRecentes, vuesParJour } from "@planner/lib/youtube/api";
import { jetonAccesDuCanal } from "@planner/lib/youtube/connexion";

export type Requeteur = typeof fetch;
export type { Chiffres, SourceReleve } from "@planner/lib/statistiques/rangement";

/** Source officielle (connexion Google ou Meta) d'un relevé. */
export type SourceOfficielle = "YOUTUBE" | "META";

type CanalSource = Pick<Canal, "fournisseur" | "reseau" | "statutConnexion" | "actif">;

/** La source officielle qui donne les chiffres de ce compte, s'il est relié et en état de marche. */
export function sourceAutomatique(canal: CanalSource): SourceOfficielle | null {
  if (!canal.actif || canal.statutConnexion !== "CONNECTE") return null;
  if (canal.fournisseur === "YOUTUBE" && canal.reseau === "YOUTUBE") return "YOUTUBE";
  if (canal.fournisseur === "META" && (canal.reseau === "FACEBOOK" || canal.reseau === "INSTAGRAM")) return "META";
  return null;
}

/** Réseaux pour lesquels une connexion officielle sait donner les chiffres. */
export const RESEAUX_RELEVABLES: readonly Reseau[] = ["YOUTUBE", "FACEBOOK", "INSTAGRAM"];

/** Les interactions sont un plus : si leur lecture échoue, le reste du relevé est gardé. */
async function sansBloquer(lecture: () => Promise<number>): Promise<number | null> {
  try {
    return await lecture();
  } catch {
    return null;
  }
}

/** Lit les chiffres d'un compte chez YouTube ou Meta. Lève si le compte ne répond pas. */
export async function lireChiffres(
  canal: Pick<Canal, "id" | "reseau">,
  source: SourceOfficielle,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<Chiffres> {
  const depuis = new Date(maintenant.getTime() - FENETRE_INTERACTIONS_JOURS * 86_400_000);

  if (source === "YOUTUBE") {
    const { jeton } = await jetonAccesDuCanal(canal.id, requeteur, maintenant);
    const chaine = await chiffresChaine(jeton, requeteur);
    if (!chaine) throw new ErreurMetier("Le compte Google relié n'a pas de chaîne YouTube.");
    const liste = chaine.listeEnvois;
    return {
      abonnes: chaine.abonnes,
      vuesTotales: chaine.vuesTotales,
      contenus: chaine.videos,
      interactions: liste ? await sansBloquer(() => interactionsVideosRecentes(jeton, liste, depuis, requeteur)) : null,
    };
  }

  const connexion = await jetonPageDuCanal(canal.id);
  if (canal.reseau === "INSTAGRAM") {
    const compte = connexion.instagram?.id;
    if (!compte) throw new ErreurMetier("Aucun compte Instagram professionnel n'est relié à cette page.");
    const chiffres = await chiffresInstagram(compte, connexion.jeton, requeteur);
    return {
      abonnes: chiffres.abonnes,
      vuesTotales: null,
      contenus: chiffres.contenus,
      interactions: await sansBloquer(() => interactionsInstagram(compte, connexion.jeton, depuis, requeteur)),
    };
  }
  return {
    abonnes: await abonnesPage(connexion.pageId, connexion.jeton, requeteur),
    vuesTotales: null,
    contenus: null,
    interactions: await sansBloquer(() => interactionsPage(connexion.pageId, connexion.jeton, depuis, requeteur)),
  };
}

/** Dates des contenus parus sur le compte ces derniers mois, d'où qu'ils viennent (contrat, section 39). */
export async function lireParutions(
  canal: Pick<Canal, "id" | "reseau">,
  source: SourceOfficielle,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<DatesLues | null> {
  const premier = decalerJour(cleDuJour(maintenant), -(JOURS_PARUTIONS - 1));
  const depuis = localVersUtc(`${premier}T00:00`, FUSEAU_PAR_DEFAUT);
  if (source === "YOUTUBE") {
    const { jeton } = await jetonAccesDuCanal(canal.id, requeteur, maintenant);
    const liste = (await chiffresChaine(jeton, requeteur))?.listeEnvois;
    return liste ? datesVideos(jeton, liste, depuis, requeteur) : null;
  }
  const connexion = await jetonPageDuCanal(canal.id);
  if (canal.reseau !== "INSTAGRAM") return datesPublicationsPage(connexion.pageId, connexion.jeton, depuis, requeteur);
  const compte = connexion.instagram?.id;
  return compte ? datesContenusInstagram(compte, connexion.jeton, depuis, requeteur) : null;
}

/** Jours passés relus à chaque relevé : les plateformes corrigent leurs chiffres pendant quelques jours. */
export const JOURS_RELUS = 28;
/** Instagram ne donne ses vues qu'en total : un appel par jour, pour les derniers jours seulement. */
export const JOURS_VUES_INSTAGRAM = 3;

/** Pourquoi une plateforme n'a pas donné ses vues : en clair, sans jeton. */
function motifSansVues(erreur: unknown): string {
  if (erreur instanceof ErreurMeta) {
    if (erreur.code === "REFUS") return "Meta ne donne pas encore les vues et la portée de ce compte : l'accord étendu n'est pas donné. Renouvelle l'accord Meta, en gardant tout coché.";
    return "Meta n'a pas répondu pour les vues et la portée.";
  }
  if (erreur instanceof ErreurYoutube) {
    if (erreur.code === "REFUS" || erreur.code === "ACCES_REFUSE") {
      return "YouTube ne donne pas encore les vues par jour : « YouTube Analytics API » n'est pas activée, ou l'accord ne la couvre pas.";
    }
    return "YouTube n'a pas répondu pour les vues par jour.";
  }
  return erreur instanceof Error ? erreur.message : "Erreur inconnue.";
}

/**
 * Lit les vues et la portée jour par jour, sur les `JOURS_RELUS` derniers jours.
 * Lève si la plateforme refuse (accord étendu manquant, par exemple).
 */
export async function lireParJour(
  canal: Pick<Canal, "id" | "reseau">,
  source: SourceOfficielle,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<Map<string, ChiffresDuJour>> {
  const aujourdhui = cleDuJour(maintenant);
  const debut = decalerJour(aujourdhui, -JOURS_RELUS);

  if (source === "YOUTUBE") {
    const { jeton } = await jetonAccesDuCanal(canal.id, requeteur, maintenant);
    const vues = await vuesParJour(jeton, debut, aujourdhui, requeteur);
    return new Map([...vues].map(([jour, nombre]) => [jour, { vues: nombre }]));
  }

  const connexion = await jetonPageDuCanal(canal.id);
  if (canal.reseau !== "INSTAGRAM") {
    return vuesEtPorteePage(connexion.pageId, connexion.jeton, debut, aujourdhui, requeteur);
  }
  const compte = connexion.instagram?.id;
  if (!compte) throw new ErreurMetier("Aucun compte Instagram professionnel n'est relié à cette page.");
  const minuit = (jour: string) => localVersUtc(`${jour}T00:00`, FUSEAU_PAR_DEFAUT);
  const parJour = new Map<string, ChiffresDuJour>(await porteeInstagram(compte, connexion.jeton, minuit(debut), minuit(aujourdhui), requeteur));
  // Les vues, un jour à la fois : les derniers jours complets.
  for (let recul = JOURS_VUES_INSTAGRAM; recul >= 1; recul--) {
    const jour = decalerJour(aujourdhui, -recul);
    const vues = await vuesInstagram(compte, connexion.jeton, minuit(jour), new Date(minuit(decalerJour(jour, 1)).getTime() - 1000), requeteur);
    if (vues !== null) parJour.set(jour, { ...parJour.get(jour), vues });
  }
  return parJour;
}

/**
 * Jusqu'où les vues et la portée sont reprises en arrière (en jours), et par
 * tranches de combien : YouTube rend un an d'un coup, Meta 90 jours au plus pour
 * une page et 30 pour un compte Instagram. Les vues d'Instagram ne se demandent
 * qu'un jour à la fois : elles ne sont pas reprises.
 */
export const HISTORIQUE: Record<"YOUTUBE" | "FACEBOOK" | "INSTAGRAM", { profondeur: number; tranche: number }> = {
  YOUTUBE: { profondeur: 365, tranche: 365 },
  FACEBOOK: { profondeur: 365, tranche: 90 },
  INSTAGRAM: { profondeur: 90, tranche: 30 },
};

/**
 * La tranche de jours anciens qui manque encore à ce compte : celle qui précède
 * son plus ancien chiffre par jour. null quand l'historique est complet, ou
 * quand le compte n'a encore aucun chiffre par jour.
 */
export async function trancheManquante(
  canal: Pick<Canal, "id" | "reseau">,
  maintenant: Date = new Date(),
): Promise<{ debut: string; fin: string } | null> {
  const regle = HISTORIQUE[canal.reseau as keyof typeof HISTORIQUE];
  if (!regle) return null;
  const plusAncien = await prisma.releveCanal.findFirst({
    where: { canalId: canal.id, OR: [{ vuesJour: { not: null } }, { portee: { not: null } }] },
    orderBy: { jour: "asc" },
    select: { jour: true },
  });
  if (!plusAncien) return null;
  const limite = decalerJour(cleDuJour(maintenant), -regle.profondeur);
  const fin = decalerJour(cleDeDate(plusAncien.jour), -1);
  if (fin < limite) return null;
  const debut = decalerJour(fin, -(regle.tranche - 1));
  return { debut: debut < limite ? limite : debut, fin };
}

/** Lit les vues et la portée d'une tranche de jours passés, du jour `debut` au jour `fin` compris. */
export async function lireHistorique(
  canal: Pick<Canal, "id" | "reseau">,
  source: SourceOfficielle,
  tranche: { debut: string; fin: string },
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<Map<string, ChiffresDuJour>> {
  const lendemain = decalerJour(tranche.fin, 1);
  let lus: Map<string, ChiffresDuJour>;
  if (source === "YOUTUBE") {
    const { jeton } = await jetonAccesDuCanal(canal.id, requeteur, maintenant);
    const vues = await vuesParJour(jeton, tranche.debut, tranche.fin, requeteur);
    lus = new Map([...vues].map(([jour, nombre]) => [jour, { vues: nombre }]));
  } else {
    const connexion = await jetonPageDuCanal(canal.id);
    if (canal.reseau !== "INSTAGRAM") {
      lus = await vuesEtPorteePage(connexion.pageId, connexion.jeton, tranche.debut, lendemain, requeteur);
    } else {
      const compte = connexion.instagram?.id;
      if (!compte) throw new ErreurMetier("Aucun compte Instagram professionnel n'est relié à cette page.");
      const minuit = (jour: string) => localVersUtc(`${jour}T00:00`, FUSEAU_PAR_DEFAUT);
      lus = await porteeInstagram(compte, connexion.jeton, minuit(tranche.debut), minuit(lendemain), requeteur);
    }
  }
  // Seuls les jours de la tranche sont gardés : les jours récents ont leur propre lecture.
  return new Map([...lus].filter(([jour]) => jour >= tranche.debut && jour <= tranche.fin));
}

/**
 * Reprend une tranche d'historique pour ce compte, s'il lui en manque une.
 * Rend le nombre de jours écrits. Une tranche par relevé : l'historique d'un
 * compte se complète en quelques relevés, sans allonger celui du jour.
 */
export async function reprendreHistorique(
  canal: Pick<Canal, "id" | "reseau">,
  source: SourceOfficielle,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<number> {
  const tranche = await trancheManquante(canal, maintenant);
  if (!tranche) return 0;
  return rangerParJour(canal.id, source, await lireHistorique(canal, source, tranche, requeteur, maintenant), maintenant);
}

export interface ResumeReleve {
  jour: string;
  /** Comptes dont les chiffres ont été relevés. */
  releves: number;
  /** Comptes reliés qui n'ont pas répondu, avec le motif (jamais de jeton). */
  echecs: { canalId: string; libelle: string; motif: string }[];
  /** Comptes relevés dont la plateforme n'a pas donné les vues et la portée, avec le motif. */
  sansVues: { canalId: string; libelle: string; motif: string }[];
  /** Jours passés ajoutés à l'historique des vues et de la portée. */
  historique: number;
  /** Lectures demandées au poste des fenêtres (LinkedIn, TikTok). */
  fenetres: DemandeLectures;
}

export interface OptionsReleve {
  /** Relevé demandé par une personne : limité à ses clients, et noté au journal. */
  acteur?: Acteur;
  marqueId?: string | null;
  maintenant?: Date;
  requeteur?: Requeteur;
}

const EN_PARALLELE = 4;

/**
 * Relève tous les comptes reliés par une connexion officielle, et demande au
 * poste la lecture des comptes reliés par une fenêtre. Un compte en panne
 * n'arrête pas les autres.
 */
export async function releverTout(options: OptionsReleve = {}): Promise<ResumeReleve> {
  const maintenant = options.maintenant ?? new Date();
  const requeteur = options.requeteur ?? fetch;
  const jour = cleDuJour(maintenant);

  const canaux = await prisma.canal.findMany({
    where: {
      actif: true,
      statutConnexion: "CONNECTE",
      fournisseur: { in: ["YOUTUBE", "META"] },
      ...(options.marqueId ? { marqueId: options.marqueId } : {}),
      marque: { AND: [{ archive: false }, options.acteur ? whereMarques(options.acteur, maintenant) : {}] },
    },
    select: { id: true, marqueId: true, libelle: true, reseau: true, fournisseur: true, statutConnexion: true, actif: true },
    orderBy: { createdAt: "asc" },
  });

  const resume: ResumeReleve = {
    jour,
    releves: 0,
    echecs: [],
    sansVues: [],
    historique: 0,
    fenetres: { comptes: 0, demandees: 0, enAttente: 0, posteAJour: false, posteEnLigne: false },
  };
  try {
    // En premier : c'est une simple mise en file. Placée après les sites, elle sautait quand la nuit était trop longue (17 décembre 2026).
    resume.fenetres = await demanderLectures({ acteur: options.acteur, marqueId: options.marqueId, maintenant });
  } catch (erreur) {
    console.error("[statistiques] lectures par les fenêtres non demandées", erreur);
  }

  const suivies = await marquesSuivies();
  await enParallele(canaux, EN_PARALLELE, async (canal) => {
    const source = sourceAutomatique(canal);
    if (!source) return;
    try {
      const chiffres = await lireChiffres(canal, source, requeteur, maintenant);
      if (Object.values(chiffres).every((v) => v === null)) throw new ErreurMetier("Aucun chiffre n'a été rendu.");
      await ranger(canal.id, jour, source, chiffres, maintenant);
      resume.releves++;
      if (source === "META" && canal.reseau === "INSTAGRAM") {
        // Meilleurs moments (section 26) : un plus, qui ne fait jamais échouer le relevé du compte.
        try {
          await releverMomentsInstagram(canal, requeteur, maintenant);
        } catch (erreur) {
          console.error("[statistiques] heures d'audience Instagram non lues", erreur instanceof Error ? erreur.message : erreur);
        }
      }
    } catch (erreur) {
      const motif = erreur instanceof Error ? erreur.message : "Erreur inconnue.";
      resume.echecs.push({ canalId: canal.id, libelle: canal.libelle, motif });
      return;
    }
    try {
      const parutions = await lireParutions(canal, source, requeteur, maintenant);
      if (parutions) await rangerParutions(canal.id, parutions, maintenant);
    } catch (erreur) {
      // Un plus : sans lui, l'écran ne compte que les publications du Planner, et le dit.
      console.error("[statistiques] publications parues non lues", erreur instanceof Error ? erreur.message : erreur);
    }
    if (suivies.has(canal.marqueId)) {
      try {
        await releverContenus(canal, source, requeteur, maintenant);
      } catch (erreur) {
        // Résultats post par post (section 41) : un plus, qui ne fait jamais échouer le relevé du compte.
        console.error("[statistiques] résultats des publications non lus", erreur instanceof Error ? erreur.message : erreur);
      }
    }
    try {
      await rangerParJour(canal.id, source, await lireParJour(canal, source, requeteur, maintenant), maintenant);
    } catch (erreur) {
      resume.sansVues.push({ canalId: canal.id, libelle: canal.libelle, motif: motifSansVues(erreur) });
      return;
    }
    try {
      // Le compte attend avant d'additionner : plusieurs comptes sont relevés en même temps.
      const ajoutes = await reprendreHistorique(canal, source, requeteur, maintenant);
      resume.historique += ajoutes;
    } catch {
      // L'historique est un plus : la tranche sera redemandée au prochain relevé.
    }
  });

  try {
    // Sites web reliés à Search Console (section 27) : un plus, qui ne fait jamais échouer le reste.
    const sites = await releverRechercheSites({ acteur: options.acteur, marqueId: options.marqueId }, jour, requeteur, maintenant);
    resume.releves += sites.releves;
    resume.echecs.push(...sites.echecs);
  } catch (erreur) {
    console.error("[statistiques] sites Search Console non relevés", erreur);
  }

  try {
    // Sites présents dans le compte Bing Webmaster (section 28) : un plus, qui ne fait jamais échouer le reste.
    const bing = await releverBing({ acteur: options.acteur, marqueId: options.marqueId }, requeteur, maintenant);
    resume.releves += bing.releves;
    resume.echecs.push(...bing.echecs.filter((e) => e.canalId !== ""));
  } catch (erreur) {
    console.error("[statistiques] sites Bing non relevés", erreur);
  }

  if (options.acteur?.type === "utilisateur") {
    await audit("statistiques.releve", {
      userId: options.acteur.id,
      metadata: {
        jour,
        releves: resume.releves,
        echecs: resume.echecs.length,
        sansVues: resume.sansVues.length,
        historique: resume.historique,
        fenetres: resume.fenetres.demandees,
        marqueId: options.marqueId ?? null,
      },
    });
  }
  return resume;
}

/** Plus grand nombre d'abonnés accepté à la saisie (garde-fou contre une faute de frappe). */
export const ABONNES_MAX = 2_000_000_000;

/**
 * Chiffre saisi par l'équipe pour un compte sans source officielle (LinkedIn,
 * TikTok, fiche Google, compte relié par une fenêtre…). Il vaut pour aujourd'hui.
 */
export async function enregistrerReleveManuel(
  acteur: Acteur,
  saisie: { canalId: string; abonnes: number },
  maintenant: Date = new Date(),
): Promise<{ jour: string }> {
  const canal = await prisma.canal.findUnique({
    where: { id: saisie.canalId },
    select: { id: true, marqueId: true, libelle: true, fournisseur: true, reseau: true, statutConnexion: true, actif: true },
  });
  if (!canal) throw new ErreurMetier("Ce compte n'existe plus. Recharge la page.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  if (sourceAutomatique(canal)) {
    throw new ErreurMetier("Les chiffres de ce compte sont relevés tout seuls : il n'y a rien à saisir.");
  }
  if (!Number.isInteger(saisie.abonnes) || saisie.abonnes < 0 || saisie.abonnes > ABONNES_MAX) {
    throw new ErreurMetier("Le nombre d'abonnés doit être un nombre entier, sans virgule.");
  }
  const jour = cleDuJour(maintenant);
  await ranger(canal.id, jour, "MANUEL", { ...SANS_CHIFFRES, abonnes: saisie.abonnes }, maintenant);
  if (acteur.type === "utilisateur") {
    await audit("statistiques.saisie", { userId: acteur.id, entite: "Canal", entiteId: canal.id, metadata: { jour, abonnes: saisie.abonnes } });
  }
  return { jour };
}
