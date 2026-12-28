/**
 * Chiffres lus dans les fenêtres connectées (contrat, section 19).
 *
 * LinkedIn et TikTok n'ont pas de connexion officielle dans le Planner : leurs
 * comptes publient par une fenêtre connectée (section 14). Le nombre d'abonnés
 * est lu au même endroit : le poste ouvre la page du compte dans sa fenêtre,
 * lit le chiffre affiché, et le rend ici. Il ne clique sur rien et ne remplit rien.
 *
 * Limites convenues avec le propriétaire (8 décembre 2026) :
 *   - LinkedIn et TikTok seulement ;
 *   - une lecture par compte et par jour, trois essais au plus si une personne
 *     relance à la main ;
 *   - devant un écran de connexion ou de contrôle : arrêt, et plus aucune lecture
 *     dans cette fenêtre ce jour-là (aucun contournement, aucun essai à l'aveugle) ;
 *   - un contrôle rencontré pendant une lecture ne change pas l'état d'une fenêtre
 *     qui publie.
 */
import type { Canal, Prisma, Reseau } from "@myc/planner-prisma";

import { integrerPassage } from "@planner/lib/activites";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { localVersUtc } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { rangerFicheBing } from "@planner/lib/bing-places/releve";
import { lireFicheBing } from "@planner/lib/bing-places/stockage";
import { ErreurMetier } from "@planner/lib/erreurs";
import { lireEtablissements } from "@planner/lib/fiches-google/chrome";
import { rangerMomentsTikTok } from "@planner/lib/moments";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import { etatPoste, rendreResultat, VERSION_POSTE_STATISTIQUES, type ChargeStatistiques, type SaisieResultat } from "@planner/lib/poste";
import { integrerRetrait } from "@planner/lib/poste/retrait";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { integrerMontage } from "@planner/lib/agent";
import { integrerCreation } from "@planner/lib/creation";
import { integrerRegard } from "@planner/lib/tendances/regards";
import { marquesSuivies, rangerPostsTikTok } from "@planner/lib/resultats/stockage";
import { ranger, SANS_CHIFFRES } from "@planner/lib/statistiques/rangement";

/**
 * Réseaux dont les chiffres sont lus dans la fenêtre connectée. GBP (fiche Google)
 * y est pour sa fiche Bing Places repliée (contrat, section 31) : la même fenêtre
 * connectée est aussi connectée à bingplaces.com, et la lecture d'un canal GBP y
 * relève la fiche Bing (synchronisé, infos manquantes, vues, interactions).
 */
export const RESEAUX_PAR_FENETRE: readonly Reseau[] = ["LINKEDIN", "TIKTOK", "GBP"];

/** Essais par compte et par jour quand une personne relance à la main (le relevé de la nuit n'en fait qu'un). */
export const ESSAIS_PAR_JOUR = 3;

type CanalFenetre = Pick<Canal, "actif" | "fournisseur" | "reseau" | "statutConnexion" | "sessionId">;

/** Ce compte a-t-il ses chiffres lus dans sa fenêtre connectée ? */
export function lectureParFenetre(canal: CanalFenetre): boolean {
  return (
    canal.actif &&
    canal.fournisseur === "NAVIGATEUR" &&
    canal.sessionId !== null &&
    canal.statutConnexion === "CONNECTE" &&
    RESEAUX_PAR_FENETRE.includes(canal.reseau)
  );
}

export interface DemandeLectures {
  /** Comptes dont les chiffres se lisent par une fenêtre. */
  comptes: number;
  /** Lectures mises dans la file du poste à l'instant. */
  demandees: number;
  /** Lectures qui attendaient déjà le poste. */
  enAttente: number;
  /** Le poste qui tourne sait-il lire les chiffres ? (false : il est à relancer.) */
  posteAJour: boolean;
  posteEnLigne: boolean;
}

function debutDuJour(maintenant: Date): Date {
  return localVersUtc(`${cleDuJour(maintenant)}T00:00`, FUSEAU_PAR_DEFAUT);
}

/**
 * Met dans la file du poste la lecture des chiffres des comptes reliés par une
 * fenêtre. Sans `acteur`, c'est le relevé de la nuit : un seul essai par jour.
 */
export async function demanderLectures(
  options: { acteur?: Acteur; marqueId?: string | null; maintenant?: Date } = {},
): Promise<DemandeLectures> {
  const maintenant = options.maintenant ?? new Date();
  const canaux = await prisma.canal.findMany({
    where: {
      actif: true,
      fournisseur: "NAVIGATEUR",
      statutConnexion: "CONNECTE",
      sessionId: { not: null },
      reseau: { in: [...RESEAUX_PAR_FENETRE] },
      ...(options.marqueId ? { marqueId: options.marqueId } : {}),
      marque: { AND: [{ archive: false }, options.acteur ? whereMarques(options.acteur, maintenant) : {}] },
    },
    select: { id: true, marqueId: true, reseau: true, libelle: true, sousType: true, identifiantExterne: true, urlPublique: true, sessionId: true },
    orderBy: { createdAt: "asc" },
  });

  const poste = await etatPoste(maintenant);
  const bilan: DemandeLectures = {
    comptes: canaux.length,
    demandees: 0,
    enAttente: 0,
    posteAJour: Number(poste.version) >= VERSION_POSTE_STATISTIQUES,
    posteEnLigne: poste.enLigne,
  };
  if (canaux.length === 0 || !bilan.posteAJour) return bilan;

  const sessionIds = [...new Set(canaux.map((c) => c.sessionId as string))];
  const duJour = await prisma.travailPoste.findMany({
    where: {
      type: "LIRE_STATISTIQUES",
      sessionId: { in: sessionIds },
      OR: [{ createdAt: { gte: debutDuJour(maintenant) } }, { statut: { in: ["EN_ATTENTE", "EN_COURS"] } }],
    },
    select: { canalId: true, sessionId: true, statut: true, issue: true, charge: true },
  });
  // Un contrôle rencontré aujourd'hui dans une fenêtre : plus aucune lecture dans cette fenêtre aujourd'hui.
  const fenetresArretees = new Set(duJour.filter((t) => t.issue === "intervention").map((t) => t.sessionId));
  const suivies = await marquesSuivies();
  const essaisPermis = options.acteur ? ESSAIS_PAR_JOUR : 1;

  for (const canal of canaux) {
    const sessionId = canal.sessionId as string;
    const lesSiens = duJour.filter((t) => t.canalId === canal.id);
    if (lesSiens.some((t) => t.statut === "EN_ATTENTE" || t.statut === "EN_COURS")) {
      bilan.enAttente++;
      continue;
    }
    if (fenetresArretees.has(sessionId)) continue;
    const avecResultats = canal.reseau === "TIKTOK" && suivies.has(canal.marqueId);
    // Client suivi depuis tout à l'heure : la lecture déjà faite aujourd'hui n'a pas pris ses vidéos.
    const complete = (t: (typeof lesSiens)[number]) => t.issue === "fait" && (!avecResultats || (t.charge as ChargeStatistiques | null)?.resultats === true);
    if (lesSiens.some(complete) || lesSiens.length >= essaisPermis) continue;

    const charge: ChargeStatistiques = {
      canalId: canal.id,
      compte: {
        libelle: canal.libelle,
        identifiant: canal.identifiantExterne,
        url: canal.urlPublique,
        sousType: canal.sousType,
      },
      ...(avecResultats ? { resultats: true } : {}),
    };
    await prisma.travailPoste.create({
      data: {
        type: "LIRE_STATISTIQUES",
        sessionId,
        canalId: canal.id,
        // Rien n'est envoyé nulle part : la lecture ne fait que regarder la page.
        aBlanc: true,
        charge: charge as unknown as Prisma.InputJsonValue,
        // L'heure de l'application, la même que celle qui borne « aujourd'hui » plus haut.
        createdAt: maintenant,
      },
    });
    bilan.demandees++;
  }
  return bilan;
}

/**
 * Enregistre le résultat rendu par le poste. Pour une lecture de chiffres réussie,
 * le nombre d'abonnés est rangé au relevé du jour ; arrêtée par un contrôle, les
 * autres lectures en attente dans la même fenêtre sont abandonnées.
 */
export async function rendreResultatPoste(saisie: SaisieResultat, maintenant: Date = new Date()): Promise<boolean> {
  const pris = await rendreResultat(saisie, maintenant);
  if (!pris) return false;

  const travail = await prisma.travailPoste.findUnique({
    where: { id: saisie.travailId.trim() },
    select: { type: true, issue: true, canalId: true, sessionId: true, session: { select: { reseau: true } } },
  });
  if (travail?.type === "SUIVRE_ACTIVITE") {
    // Commentaires et abonnés lus, ou gestes faits : rangés tout de suite (contrat, section 25).
    await integrerPassage(saisie.travailId.trim(), maintenant);
    // Ou vidéo virale regardée (section 46).
    await integrerRegard(saisie.travailId.trim(), maintenant);
    // Ou vidéo montée pour une proposition (section 47).
    await integrerMontage(saisie.travailId.trim());
    // Ou visuels d'une création avec Claude (section 94).
    await integrerCreation(saisie.travailId.trim());
    // Ou vidéo programmée supprimée chez TikTok avant une annulation (section 49).
    await integrerRetrait(saisie.travailId.trim(), maintenant);
    return true;
  }
  if (!travail || travail.type !== "LIRE_STATISTIQUES") return true;

  if (travail.issue === "intervention") {
    await prisma.travailPoste.updateMany({
      where: { type: "LIRE_STATISTIQUES", sessionId: travail.sessionId, statut: "EN_ATTENTE" },
      data: {
        statut: "ECHEC",
        termineLe: maintenant,
        issue: "erreur",
        message: "Lecture abandonnée : le réseau a demandé une vérification dans cette fenêtre aujourd'hui.",
      },
    });
    return true;
  }

  if (travail.issue !== "fait" || !travail.canalId) return true;

  const abonnes = saisie.chiffres?.abonnes;
  if (typeof abonnes === "number") {
    const canal = await prisma.canal.findUnique({ where: { id: travail.canalId }, select: { id: true } });
    if (canal) await ranger(canal.id, cleDuJour(maintenant), "FENETRE", { ...SANS_CHIFFRES, abonnes }, maintenant);
  }
  // Heures d'activité des abonnés, lues au passage dans la fenêtre TikTok (contrat, section 26).
  // En bonus : un échec ou une grille mal formée ne touche en rien au reste du relevé.
  if (travail.session.reseau === "TIKTOK" && saisie.donnees) {
    await rangerMomentsTikTok(travail.canalId, saisie.donnees, maintenant).catch(() => undefined);
    const { posts } = saisie.donnees as { posts?: unknown };
    if (posts) {
      await rangerPostsTikTok(travail.canalId, posts, maintenant).catch((erreur: unknown) => console.error("[statistiques] vidéos TikTok non rangées", erreur));
    }
  }
  // Fiche Bing Places repliée sous la fiche Google, lue dans la même fenêtre (contrat, section 31).
  // Une lecture illisible ou une fiche absente ne touche pas au reste du relevé.
  if (travail.session.reseau === "GBP") {
    await rangerFicheBing(travail.canalId, (saisie.donnees as { ficheBing?: unknown } | null | undefined)?.ficheBing, maintenant).catch(() => undefined);
  }
  return true;
}

export interface LectureFenetre {
  /** Instant du dernier essai (fin, ou mise en file s'il attend encore). */
  le: Date;
  /** « attente » : le poste ne l'a pas encore prise. */
  etat: "attente" | "lue" | "controle" | "echec";
  message: string | null;
}

/** Le dernier essai de lecture d'un compte dans sa fenêtre, pour l'écran du compte. */
export async function derniereLecture(canalId: string): Promise<LectureFenetre | null> {
  const travail = await prisma.travailPoste.findFirst({
    where: { type: "LIRE_STATISTIQUES", canalId },
    orderBy: { createdAt: "desc" },
    select: { statut: true, issue: true, message: true, termineLe: true, createdAt: true },
  });
  if (!travail) return null;
  if (travail.statut === "EN_ATTENTE" || travail.statut === "EN_COURS") {
    return { le: travail.createdAt, etat: "attente", message: null };
  }
  const etat = travail.issue === "fait" ? "lue" : travail.issue === "intervention" ? "controle" : "echec";
  return { le: travail.termineLe ?? travail.createdAt, etat, message: travail.message };
}

// ───────────────────────── Fiche Bing Places, au bouton ─────────────────────────

/** `demandee` faux : la fenêtre est d'abord à ouvrir et à connecter par la personne. */
export type DemandeFicheBing = { demandee: true } | { demandee: false; message: string };

async function ficheGoogle(acteur: Acteur, vise: { marqueId: string; canalId: string }, maintenant: Date) {
  const canal = await prisma.canal.findFirst({
    where: {
      id: vise.canalId,
      marqueId: vise.marqueId,
      reseau: "GBP",
      actif: true,
      marque: { AND: [{ archive: false }, whereMarques(acteur, maintenant)] },
    },
    select: { id: true, libelle: true, sousType: true, identifiantExterne: true, urlPublique: true, sessionId: true },
  });
  if (!canal) throw new ErreurMetier("Cette fiche Google n'est pas active, ou tu n'y as pas accès.");
  return canal;
}

/**
 * Le nom de l'établissement, celui que Bing Places reprend de Google. Le nom du
 * canal (souvent « Fiche Google ») ne permet pas de le retrouver chez Bing.
 */
async function nomChezGoogle(canal: { libelle: string; identifiantExterne: string | null }): Promise<string> {
  const liste = canal.identifiantExterne ? await lireEtablissements() : null;
  return liste?.fiches.find((f) => f.id === canal.identifiantExterne)?.nom ?? canal.libelle;
}

/**
 * Bouton « Synchroniser » d'une fiche (onglet Canaux, contrat section 31 bis). Le
 * canal n'a pas besoin d'être rattaché à une fenêtre : la fenêtre « Fiche Google »
 * est connectée au compte Bing Places de l'agence, qui contient toutes les fiches.
 * La connexion vit dans l'onglet : fenêtre fermée, on ne demande rien (le poste
 * tomberait sur l'écran de connexion). Les limites convenues restent les mêmes.
 */
export async function demanderFicheBing(
  acteur: Acteur,
  vise: { marqueId: string; canalId: string },
  maintenant: Date = new Date(),
): Promise<DemandeFicheBing> {
  const canal = await ficheGoogle(acteur, vise, maintenant);
  const poste = await etatPoste(maintenant);
  if (!poste.enLigne) {
    throw new ErreurMetier("Le poste des fenêtres ne répond pas : allume l'ordinateur et lance-le, puis clique de nouveau.");
  }
  if (Number(poste.version) < VERSION_POSTE_STATISTIQUES) {
    throw new ErreurMetier("Le poste des fenêtres est à relancer avant de pouvoir lire Bing Places.");
  }
  const fenetres = await prisma.sessionNavigateur.findMany({
    where: { reseau: "GBP", fenetreOuverte: true },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  const fenetre = fenetres.find((f) => f.id === canal.sessionId) ?? fenetres[0];
  if (!fenetre) {
    return {
      demandee: false,
      message:
        "Bing Places se lit dans une fenêtre à part, « Fiche Google », et elle n'est pas ouverte (ton Chrome habituel ne compte pas). Ouvre-la, connecte-toi à Bing Places avec ton compte Microsoft, laisse-la ouverte, puis clique de nouveau sur « Synchroniser ».",
    };
  }

  const duJour = await prisma.travailPoste.findMany({
    where: {
      type: "LIRE_STATISTIQUES",
      AND: [
        { OR: [{ sessionId: fenetre.id }, { canalId: canal.id }] },
        { OR: [{ createdAt: { gte: debutDuJour(maintenant) } }, { statut: { in: ["EN_ATTENTE", "EN_COURS"] } }] },
      ],
    },
    select: { canalId: true, sessionId: true, statut: true, issue: true },
  });
  const lesSiens = duJour.filter((t) => t.canalId === canal.id);
  if (lesSiens.some((t) => t.statut === "EN_ATTENTE" || t.statut === "EN_COURS")) return { demandee: true };
  if (duJour.some((t) => t.sessionId === fenetre.id && t.issue === "intervention")) {
    throw new ErreurMetier(
      "Bing Places a demandé une connexion aujourd'hui dans cette fenêtre : le Planner n'y fait plus de lecture avant demain. Connecte-toi dans la fenêtre d'ici là.",
    );
  }
  if (lesSiens.length >= ESSAIS_PAR_JOUR) {
    throw new ErreurMetier(`Cette fiche a déjà été lue ${ESSAIS_PAR_JOUR} fois aujourd'hui : réessaie demain.`);
  }

  const charge: ChargeStatistiques = {
    canalId: canal.id,
    compte: { libelle: await nomChezGoogle(canal), identifiant: canal.identifiantExterne, url: canal.urlPublique, sousType: canal.sousType },
  };
  await prisma.travailPoste.create({
    data: {
      type: "LIRE_STATISTIQUES",
      sessionId: fenetre.id,
      canalId: canal.id,
      aBlanc: true,
      charge: charge as unknown as Prisma.InputJsonValue,
      createdAt: maintenant,
    },
  });
  return { demandee: true };
}

export type EtatFicheBing =
  | { etat: "attente" | "synchronisee" }
  | { etat: "absente" | "controle" | "echec"; message: string };

/** Où en est la dernière lecture de la fiche Bing Places, pour l'écran qui attend. */
export async function etatFicheBing(
  acteur: Acteur,
  vise: { marqueId: string; canalId: string },
  maintenant: Date = new Date(),
): Promise<EtatFicheBing> {
  const canal = await ficheGoogle(acteur, vise, maintenant);
  const lecture = await derniereLecture(canal.id);
  if (lecture?.etat === "attente") return { etat: "attente" };
  if (lecture?.etat === "lue") {
    if (await lireFicheBing(canal.id)) return { etat: "synchronisee" };
    return {
      etat: "absente",
      message: `Aucune fiche au nom de « ${canal.libelle} » n'a été trouvée dans ton compte Bing Places. Vérifie qu'elle y est, sous le même nom, puis clique de nouveau.`,
    };
  }
  return {
    etat: lecture?.etat === "controle" ? "controle" : "echec",
    message: lecture?.message ?? "La fiche n'a pas pu être lue.",
  };
}
