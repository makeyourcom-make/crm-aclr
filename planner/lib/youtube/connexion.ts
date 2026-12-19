/**
 * Connexion officielle d'une chaîne YouTube à un canal (contrat, section 15).
 *
 * Un accord Google vaut pour UNE chaîne (celle que la personne choisit sur
 * l'écran de Google). Il est rangé, chiffré, dans `Canal.configChiffree` : un
 * canal YouTube connecté publie par le fournisseur YOUTUBE.
 *
 *   preparerAutorisation   adresse de l'écran d'accord + témoin anti-détournement
 *   terminerAutorisation   retour de Google : vérifie la chaîne, range l'accord
 *   deconnecterYoutube     retire l'accord (chez Google aussi), repasse le canal à la main
 *   etatConnexionsYoutube  ce que montre l'écran « Connexions »
 *   chainesDeLEspace       ce que montre l'espace client (« Connecter ma chaîne YouTube »)
 *   jetonAccesDuCanal      jeton d'accès d'une heure, pour le fournisseur
 *
 * Le jeton de renouvellement ne sort jamais de ce module en clair, sauf vers Google.
 */
import type { StatutConnexion } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { chiffrer, dechiffrer, genererJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import {
  adresseAutorisation,
  adresseRetourGoogle,
  configGoogle,
  echangerCode,
  ErreurGoogle,
  PORTEE_YOUTUBE_COMMENTAIRES,
  PORTEES_YOUTUBE_OBLIGATOIRES,
  renouvelerAcces,
  revoquer,
  type Requeteur,
} from "@planner/lib/google/oauth";
import { estEquipe, exigerAccesMarque, whereMarques, type Acteur } from "@planner/lib/permissions";
import { chaineAutorisee, ErreurYoutube } from "@planner/lib/youtube/api";

/** L'écran d'accord doit être terminé dans ce délai. */
const DUREE_AUTORISATION_MS = 10 * 60_000;

// ───────────────────────── Accord rangé dans le canal ─────────────────────────

const SchemaConnexion = z.object({
  v: z.literal(1),
  type: z.literal("youtube"),
  /** Jeton de renouvellement Google. */
  jeton: z.string().min(10),
  chaineId: z.string().min(1),
  titre: z.string(),
  adresse: z.string().nullable(),
  /** Répondre aux commentaires : accordé à la connexion, ou non (section 52). */
  commentaires: z.boolean().default(false),
  /** ISO 8601. */
  connecteLe: z.string(),
});
export type ConnexionYoutube = z.infer<typeof SchemaConnexion>;

/** L'accord rangé dans un canal ; null s'il n'y en a pas ou s'il est illisible. */
export function lireConnexion(configChiffree: string | null | undefined): ConnexionYoutube | null {
  if (!configChiffree) return null;
  try {
    const lu = SchemaConnexion.safeParse(JSON.parse(dechiffrer(configChiffree)));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

// ───────────────────────── Jeton d'accès ─────────────────────────

export type CodeConnexionYoutube =
  | "GOOGLE_NON_REGLE"
  | "SANS_AUTORISATION"
  | "AUTORISATION_PERDUE"
  | "REGLAGE_REFUSE"
  | "PASSAGER";

export class ErreurConnexionYoutube extends Error {
  readonly code: CodeConnexionYoutube;

  constructor(code: CodeConnexionYoutube, message: string) {
    super(message);
    this.name = "ErreurConnexionYoutube";
    this.code = code;
  }
}

export const MESSAGE_AUTORISATION_PERDUE =
  "L'autorisation YouTube de cette chaîne n'est plus valable (retirée dans le compte Google, ou expirée). Ouvre la fiche du client et clique sur « Reconnecter ».";

/** Jetons d'accès gardés en mémoire jusqu'à cinq minutes avant leur fin (ils durent une heure). */
const jetonsEnMemoire = new Map<string, { jeton: string; expire: number }>();

export function oublierJetonsEnMemoire(canalId?: string): void {
  if (canalId) jetonsEnMemoire.delete(canalId);
  else jetonsEnMemoire.clear();
}

/** Le canal passe « à reconnecter » : l'accord n'est plus valable. */
export async function marquerAutorisationPerdue(canalId: string, maintenant: Date = new Date()): Promise<void> {
  oublierJetonsEnMemoire(canalId);
  await prisma.canal.updateMany({
    where: { id: canalId, fournisseur: "YOUTUBE" },
    data: { statutConnexion: "A_RECONNECTER", erreurConnexion: MESSAGE_AUTORISATION_PERDUE, derniereVerifLe: maintenant },
  });
}

/**
 * Un jeton d'accès valable pour la chaîne du canal. Lève `ErreurConnexionYoutube` ;
 * si l'accord est perdu, le canal est marqué « à reconnecter » au passage.
 */
export async function jetonAccesDuCanal(
  canalId: string,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<{ jeton: string; connexion: ConnexionYoutube }> {
  const config = configGoogle();
  if (!config) {
    throw new ErreurConnexionYoutube(
      "GOOGLE_NON_REGLE",
      "La connexion officielle YouTube n'est pas réglée sur ce Planner (identifiant Google absent).",
    );
  }
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: { configChiffree: true } });
  const connexion = lireConnexion(canal?.configChiffree);
  if (!connexion) {
    throw new ErreurConnexionYoutube(
      "SANS_AUTORISATION",
      "Cette chaîne YouTube n'est pas connectée. Ouvre la fiche du client et clique sur « Synchroniser ».",
    );
  }
  const garde = jetonsEnMemoire.get(canalId);
  if (garde && garde.expire > maintenant.getTime()) return { jeton: garde.jeton, connexion };

  try {
    const { jetonAcces, dureeSecondes } = await renouvelerAcces(config, connexion.jeton, requeteur);
    jetonsEnMemoire.set(canalId, { jeton: jetonAcces, expire: maintenant.getTime() + Math.max(60, dureeSecondes - 300) * 1000 });
    return { jeton: jetonAcces, connexion };
  } catch (erreur) {
    if (erreur instanceof ErreurGoogle && erreur.code === "AUTORISATION_PERDUE") {
      await marquerAutorisationPerdue(canalId, maintenant);
      throw new ErreurConnexionYoutube("AUTORISATION_PERDUE", MESSAGE_AUTORISATION_PERDUE);
    }
    if (erreur instanceof ErreurGoogle && erreur.code === "REFUS") {
      throw new ErreurConnexionYoutube(
        "REGLAGE_REFUSE",
        "Google refuse l'identifiant de l'application du Planner. Vérifie GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans les réglages du serveur.",
      );
    }
    throw new ErreurConnexionYoutube("PASSAGER", "Google ne répond pas pour l'instant.");
  }
}

// ───────────────────────── Écran « Connexions » ─────────────────────────

export interface CanalYoutubeVue {
  id: string;
  libelle: string;
  marqueNom: string;
  /** Identifiant de la chaîne attendue (UC…), s'il est connu. */
  chaineAttendue: string | null;
  connecte: boolean;
  statut: StatutConnexion;
  /** Nom de la chaîne tel que YouTube l'a donné à la connexion. */
  titreChaine: string | null;
  /** ISO 8601. */
  connecteLe: string | null;
  erreur: string | null;
  /** Essai en privé sur ce canal seul. */
  aBlanc: boolean;
}

export interface EtatConnexionsYoutube {
  /** Les deux variables Google sont renseignées. */
  regle: boolean;
  /** Adresse de retour à déclarer dans Google Cloud. */
  adresseRetour: string;
  canaux: CanalYoutubeVue[];
}

function exigerEquipe(acteur: Acteur): asserts acteur is Extract<Acteur, { type: "utilisateur" }> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Cette action est réservée à l'équipe.");
}

export async function etatConnexionsYoutube(acteur: Acteur): Promise<EtatConnexionsYoutube> {
  exigerEquipe(acteur);
  const canaux = await prisma.canal.findMany({
    where: {
      reseau: "YOUTUBE",
      actif: true,
      // Un canal de simulation ne sort jamais rien : il n'a pas à être connecté.
      fournisseur: { not: "SIMULATION" },
      marque: { AND: [whereMarques(acteur), { archive: false }] },
    },
    orderBy: [{ marque: { nom: "asc" } }, { libelle: "asc" }],
    select: {
      id: true,
      libelle: true,
      identifiantExterne: true,
      fournisseur: true,
      statutConnexion: true,
      erreurConnexion: true,
      configChiffree: true,
      aBlanc: true,
      marque: { select: { nom: true } },
    },
  });
  return {
    regle: configGoogle() !== null,
    adresseRetour: adresseRetourGoogle(),
    canaux: canaux.map((canal) => {
      const connexion = canal.fournisseur === "YOUTUBE" ? lireConnexion(canal.configChiffree) : null;
      return {
        id: canal.id,
        libelle: canal.libelle,
        marqueNom: canal.marque.nom,
        chaineAttendue: canal.identifiantExterne,
        connecte: connexion !== null,
        statut: connexion ? canal.statutConnexion : "NON_CONNECTE",
        titreChaine: connexion?.titre ?? null,
        connecteLe: connexion?.connecteLe ?? null,
        erreur: connexion ? canal.erreurConnexion : null,
        aBlanc: canal.aBlanc,
      };
    }),
  };
}

/**
 * Qui peut donner l'accord de Google pour un canal : l'équipe, ou un contact du
 * client qui a le droit de valider les publications de cette marque (demande du
 * propriétaire, 8 décembre 2026 : le client connecte lui-même sa chaîne depuis
 * son espace). Un lien de partage ne suffit pas : il faut un compte.
 */
async function exigerDroitDeConnecter(
  acteur: Acteur,
  canal: { marqueId: string; actif: boolean; fournisseur: string },
): Promise<Extract<Acteur, { type: "utilisateur" }>> {
  if (acteur.type !== "utilisateur") {
    throw new ErreurAcces("interdit", "Cette connexion demande un compte : un lien de partage ne suffit pas.");
  }
  if (estEquipe(acteur)) {
    await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
    return acteur;
  }
  await exigerAccesMarque(acteur, canal.marqueId, "validation");
  // Un contact ne voit que les chaînes en service de sa marque.
  if (!canal.actif || canal.fournisseur === "SIMULATION") {
    throw new ErreurAcces("introuvable", "Ce canal YouTube est introuvable.");
  }
  return acteur;
}

export type EtatChaineEspace = "CONNECTEE" | "A_RECONNECTER" | "A_CONNECTER";

export interface ChainesEspace {
  /**
   * Ce que la personne peut faire : `ok` (contact qui valide : il connecte),
   * `lecture` (contact en lecture seule), `apercu` (équipe qui regarde l'espace).
   */
  acces: "ok" | "lecture" | "apercu";
  chaines: { id: string; libelle: string; etat: EtatChaineEspace; titreChaine: string | null }[];
}

/**
 * Chaînes YouTube d'une marque, vues depuis l'espace client. Liste vide si la
 * connexion officielle n'est pas réglée sur ce Planner : rien à proposer.
 */
export async function chainesDeLEspace(acteur: Acteur, marqueId: string): Promise<ChainesEspace> {
  await exigerAccesMarque(acteur, marqueId, "lecture");
  const aUnCompte = acteur.type === "utilisateur";
  let acces: ChainesEspace["acces"] = "apercu";
  if (!estEquipe(acteur)) {
    const valide =
      aUnCompte &&
      (await exigerAccesMarque(acteur, marqueId, "validation").then(
        () => true,
        () => false,
      ));
    acces = valide ? "ok" : "lecture";
  }
  if (!configGoogle()) return { acces, chaines: [] };
  const canaux = await prisma.canal.findMany({
    where: { marqueId, reseau: "YOUTUBE", actif: true, fournisseur: { not: "SIMULATION" } },
    orderBy: [{ ordre: "asc" }, { libelle: "asc" }],
    select: { id: true, libelle: true, fournisseur: true, statutConnexion: true, configChiffree: true },
  });
  return {
    acces,
    chaines: canaux.map((canal) => {
      const connexion = canal.fournisseur === "YOUTUBE" ? lireConnexion(canal.configChiffree) : null;
      return {
        id: canal.id,
        libelle: canal.libelle,
        etat: !connexion ? "A_CONNECTER" : canal.statutConnexion === "CONNECTE" ? "CONNECTEE" : "A_RECONNECTER",
        titreChaine: connexion?.titre ?? null,
      };
    }),
  };
}

const SchemaEtat = z.object({
  /** Canal à connecter. */
  c: z.string().min(1),
  /** Personne qui a lancé la connexion. */
  u: z.string().min(1),
  /** Témoin : le même que dans le cookie du navigateur. */
  n: z.string().min(20),
  /** Fin de validité (millisecondes). */
  e: z.number(),
});

/**
 * Prépare l'écran d'accord de Google pour un canal YouTube. Le `temoin` est à
 * poser en cookie : il lie le retour de Google au navigateur qui a lancé la demande.
 */
export async function preparerAutorisation(
  acteur: Acteur,
  canalId: string,
  maintenant: Date = new Date(),
): Promise<{ adresse: string; temoin: string }> {
  const config = configGoogle();
  if (!config) {
    throw new ErreurMetier(
      estEquipe(acteur)
        ? "La connexion officielle YouTube n'est pas encore réglée : il manque l'identifiant Google du Planner (voir les étapes sur cette page)."
        : "La connexion de la chaîne YouTube n'est pas encore disponible. Prévenez l'agence.",
    );
  }
  const canal = await prisma.canal.findUnique({
    where: { id: canalId },
    select: { id: true, marqueId: true, reseau: true, actif: true, fournisseur: true },
  });
  if (!canal || canal.reseau !== "YOUTUBE") throw new ErreurAcces("introuvable", "Ce canal YouTube est introuvable.");
  const personne = await exigerDroitDeConnecter(acteur, canal);

  const temoin = genererJeton();
  const etat = chiffrer(
    JSON.stringify({ c: canal.id, u: personne.id, n: temoin, e: maintenant.getTime() + DUREE_AUTORISATION_MS }),
  );
  return { adresse: adresseAutorisation(config, etat), temoin };
}

export interface RetourGoogle {
  code: string | null;
  etat: string | null;
  /** Valeur du cookie posé au départ. */
  temoin: string | null;
  /** Erreur rendue par Google (ex. `access_denied`). */
  erreur: string | null;
}

const RECOMMENCE = "Recommence depuis la fiche du client.";
const RECOMMENCEZ = "Recommencez depuis votre espace.";

/**
 * Termine la connexion au retour de Google : vérifie que la demande vient bien
 * de ce navigateur et de cette personne, que la chaîne autorisée est celle du
 * canal, puis range l'accord. Lève `ErreurMetier` avec un message à afficher :
 * tutoiement pour l'équipe, vouvoiement pour un contact du client.
 */
export async function terminerAutorisation(
  acteur: Acteur,
  retour: RetourGoogle,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<{ canalId: string; libelle: string; chaine: string; essaiEnPrive: boolean }> {
  if (acteur.type !== "utilisateur") {
    throw new ErreurAcces("interdit", "Cette connexion demande un compte : un lien de partage ne suffit pas.");
  }
  const equipe = estEquipe(acteur);
  /** Le même message, pour l'équipe (tu) ou pour un contact du client (vous). */
  const dire = (tu: string, vous: string) => (equipe ? tu : vous);
  const recommence = dire(RECOMMENCE, RECOMMENCEZ);
  if (retour.erreur) {
    throw new ErreurMetier(
      retour.erreur === "access_denied"
        ? dire(
            "Tu as refusé l'accord sur l'écran de Google : la chaîne n'est pas connectée.",
            "Vous avez refusé l'accord sur l'écran de Google : la chaîne n'est pas connectée.",
          )
        : `Google n'a pas donné l'accord. ${recommence}`,
    );
  }
  const config = configGoogle();
  if (!config) throw new ErreurMetier("La connexion officielle YouTube n'est pas réglée sur ce Planner.");

  let etat: z.infer<typeof SchemaEtat> | null = null;
  try {
    const lu = SchemaEtat.safeParse(JSON.parse(dechiffrer(retour.etat ?? "")));
    etat = lu.success ? lu.data : null;
  } catch {
    etat = null;
  }
  if (!retour.code || !etat || !retour.temoin || retour.temoin !== etat.n || etat.u !== acteur.id) {
    throw new ErreurMetier(`Ce retour de Google ne correspond pas à une demande lancée depuis ce navigateur. ${recommence}`);
  }
  if (etat.e < maintenant.getTime()) {
    throw new ErreurMetier(`L'écran de Google est resté ouvert trop longtemps (plus de dix minutes). ${recommence}`);
  }

  const canal = await prisma.canal.findUnique({
    where: { id: etat.c },
    select: { id: true, marqueId: true, reseau: true, libelle: true, identifiantExterne: true, urlPublique: true, configChiffree: true, fournisseur: true, actif: true },
  });
  if (!canal || canal.reseau !== "YOUTUBE") throw new ErreurAcces("introuvable", "Ce canal YouTube est introuvable.");
  await exigerDroitDeConnecter(acteur, canal);

  let jetons: Awaited<ReturnType<typeof echangerCode>>;
  try {
    jetons = await echangerCode(config, retour.code, requeteur);
  } catch (erreur) {
    if (erreur instanceof ErreurGoogle && erreur.code === "PASSAGER") {
      throw new ErreurMetier(`Google ne répond pas pour l'instant. ${recommence}`);
    }
    throw new ErreurMetier(
      dire(
        `Google a refusé de finir la connexion. Vérifie que l'identifiant et le secret du Planner sont bien ceux du projet Google, et que l'adresse de retour ${config.retour} y est déclarée.`,
        "Google a refusé de finir la connexion : rien n'a été enregistré. Prévenez l'agence.",
      ),
    );
  }
  // Un accord refusé ci-dessous n'est pas rangé, mais il n'est PAS révoqué non plus : chez Google,
  // une révocation vaut pour tout le projet et toute l'identité. Se tromper de ligne couperait donc
  // la chaîne déjà reliée à l'identité choisie par erreur. Le jeton, jamais rangé, est perdu.

  if (!jetons.jetonRenouvellement) {
    throw new ErreurMetier(`Google n'a pas donné d'accord durable. ${recommence}`);
  }
  const manquantes = PORTEES_YOUTUBE_OBLIGATOIRES.filter((portee) => !jetons.portees.includes(portee));
  if (manquantes.length > 0) {
    throw new ErreurMetier(
      `Sur l'écran de Google, les cases doivent être cochées (« Tout sélectionner ») : envoyer des vidéos, voir la chaîne. ${recommence}`,
    );
  }

  let chaine: Awaited<ReturnType<typeof chaineAutorisee>>;
  try {
    chaine = await chaineAutorisee(jetons.jetonAcces, requeteur);
  } catch (erreur) {
    // Cas le plus courant quand un compte Google porte plusieurs chaînes (comptes de marque) :
    // l'identité choisie n'a pas de chaîne à elle. YouTube répond `youtubeSignupRequired`.
    if (erreur instanceof ErreurYoutube && erreur.motif === "youtubeSignupRequired") {
      throw new ErreurMetier(
        dire(
          `Le compte Google choisi n'a pas de chaîne YouTube à lui. Sur l'écran de Google, choisis l'identité (le compte de marque) qui porte « ${canal.libelle} », pas ton compte Google personnel : clique sur « Reconnecter » et sélectionne la bonne chaîne.`,
          `Le compte Google choisi n'a pas de chaîne YouTube. Recommencez et choisissez l'identité qui porte vos vidéos.`,
        ),
      );
    }
    throw new ErreurMetier(
      erreur instanceof ErreurYoutube && erreur.code === "REFUS"
        ? dire(
            `YouTube a refusé de dire quelle chaîne a été autorisée${erreur.motif ? ` (raison : ${erreur.motif})` : ""}. Vérifie que « YouTube Data API v3 » est activée dans le projet Google du Planner.`,
            "YouTube a refusé de dire quelle chaîne a été autorisée : rien n'a été enregistré. Prévenez l'agence.",
          )
        : `YouTube ne répond pas pour l'instant. ${recommence}`,
    );
  }
  if (!chaine) {
    throw new ErreurMetier(
      dire(
        "Le compte Google choisi n'a pas de chaîne YouTube. Recommence et choisis le compte (ou la chaîne) qui porte les vidéos.",
        "Le compte Google choisi n'a pas de chaîne YouTube. Recommencez et choisissez le compte (ou la chaîne) qui porte vos vidéos.",
      ),
    );
  }
  if (canal.identifiantExterne && canal.identifiantExterne !== chaine.id) {
    throw new ErreurMetier(
      dire(
        `Tu as autorisé la chaîne « ${chaine.titre} », alors que le canal « ${canal.libelle} » correspond à une autre chaîne. Rien n'a été enregistré. Recommence et choisis la bonne chaîne sur l'écran de Google. Si son nom n'y est pas, c'est la chaîne principale d'un compte Google : elle porte le nom de la personne, sur la première ligne.`,
        `Vous avez autorisé la chaîne « ${chaine.titre} », alors que nous attendions une autre chaîne pour « ${canal.libelle} ». Rien n'a été enregistré. Recommencez et choisissez la bonne chaîne sur l'écran de Google.`,
      ),
    );
  }

  // L'ancien accord est remplacé, jamais révoqué : le révoquer couperait aussi le nouveau.
  const ancien = canal.fournisseur === "YOUTUBE" ? lireConnexion(canal.configChiffree) : null;
  const connexion: ConnexionYoutube = {
    v: 1,
    type: "youtube",
    jeton: jetons.jetonRenouvellement,
    chaineId: chaine.id,
    titre: chaine.titre,
    adresse: chaine.adresse,
    commentaires: jetons.portees.includes(PORTEE_YOUTUBE_COMMENTAIRES),
    connecteLe: maintenant.toISOString(),
  };
  await prisma.canal.update({
    where: { id: canal.id },
    data: {
      configChiffree: chiffrer(JSON.stringify(connexion)),
      fournisseur: "YOUTUBE",
      sessionId: null,
      metricoolBlogId: null,
      identifiantExterne: chaine.id,
      urlPublique: canal.urlPublique ?? chaine.adresse,
      statutConnexion: "CONNECTE",
      erreurConnexion: null,
      derniereVerifLe: maintenant,
      jetonExpireLe: null,
      // Une chaîne connectée pour la première fois commence en « essai en privé » : rien de
      // public ne part tant que la personne n'a pas décoché la case dans la fiche du canal.
      // Une reconnexion garde le réglage en place.
      ...(ancien ? {} : { aBlanc: true }),
    },
  });
  oublierJetonsEnMemoire(canal.id);
  // Commentaires accordés : leur suivi s'allume (lecture seule ; les gestes automatiques restent éteints).
  if (connexion.commentaires) {
    const avant = await prisma.canal.findUnique({ where: { id: canal.id }, select: { suiviActivite: true } });
    const suivi = (avant?.suiviActivite ?? {}) as Record<string, unknown>;
    if (suivi.actif !== true) await prisma.canal.update({ where: { id: canal.id }, data: { suiviActivite: { ...suivi, actif: true } } });
  }
  await audit("canal.youtube_connecte", {
    userId: acteur.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle, chaineId: chaine.id, chaine: chaine.titre, parLeClient: !equipe },
  });
  return { canalId: canal.id, libelle: canal.libelle, chaine: chaine.titre, essaiEnPrive: !ancien };
}

/** Retire l'accord (chez Google aussi) : le canal repasse en publication à la main. */
export async function deconnecterYoutube(acteur: Acteur, canalId: string, requeteur: Requeteur = fetch): Promise<void> {
  exigerEquipe(acteur);
  const canal = await prisma.canal.findUnique({
    where: { id: canalId },
    select: { id: true, marqueId: true, reseau: true, libelle: true, fournisseur: true, configChiffree: true },
  });
  if (!canal || canal.reseau !== "YOUTUBE") throw new ErreurAcces("introuvable", "Ce canal YouTube est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  if (canal.fournisseur !== "YOUTUBE") return;

  const enCours = await prisma.envoiYoutube.count({
    where: { statut: "EN_COURS", cibleId: { in: (await prisma.cible.findMany({ where: { canalId }, select: { id: true } })).map((c) => c.id) } },
  });
  if (enCours > 0) {
    throw new ErreurMetier("Une vidéo est en cours d'envoi sur cette chaîne. Attends la fin de l'envoi, ou annule la publication, puis déconnecte.");
  }
  const connexion = lireConnexion(canal.configChiffree);
  await prisma.canal.update({
    where: { id: canalId },
    data: { configChiffree: null, fournisseur: "MANUEL", statutConnexion: "NON_CONNECTE", erreurConnexion: null, aBlanc: false },
  });
  oublierJetonsEnMemoire(canalId);
  if (connexion) await revoquer(connexion.jeton, requeteur);
  await audit("canal.youtube_deconnecte", {
    userId: acteur.id,
    entite: "Canal",
    entiteId: canalId,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle },
  });
}
