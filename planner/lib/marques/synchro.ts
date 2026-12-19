/**
 * Synchronisation d'un canal, telle que la montre la fiche d'un client : le
 * Planner publie-t-il lui-même sur ce compte, et sinon par quel chemin l'y relier.
 *
 * Fichier pur : lisible côté serveur comme dans le navigateur.
 */
import type { Fournisseur, Reseau, StatutConnexion } from "@myc/planner-prisma";

/**
 * Chemin par lequel un canal se synchronise :
 *   META     accord donné sur l'écran de Meta (page Facebook, compte Instagram) ;
 *   GOOGLE   accord donné sur l'écran de Google (chaîne YouTube) ;
 *   FENETRE  fenêtre de navigateur connectée, sur l'ordinateur du poste ;
 *   AUCUNE   pas de publication automatique pour ce réseau (fiche Google, site).
 */
export type VoieSynchro = "META" | "GOOGLE" | "FENETRE" | "AUCUNE";

export type EtatSynchro =
  /** Le Planner publie lui-même sur ce compte. */
  | "SYNCHRONISE"
  /** Il le faisait, mais l'accord ou la session est à refaire. */
  | "A_RECONNECTER"
  /** Rattaché à une fenêtre dans laquelle personne ne s'est encore connecté. */
  | "FENETRE_A_CONNECTER"
  /** Publié à la main pour l'instant, alors qu'un chemin existe. */
  | "PAS_SYNCHRONISE"
  /** Publié à la main, sans chemin automatique pour ce réseau. */
  | "SANS_SYNCHRO";

export interface CanalPourSynchro {
  reseau: Reseau;
  sousType: string | null;
  fournisseur: Fournisseur | null;
  statutConnexion: StatutConnexion | null;
  /** Site relié à Search Console : le Planner relève ses chiffres chaque jour (contrat section 27). */
  rechercheReliee?: boolean;
  /** Site présent dans le compte Bing Webmaster : le Planner relève aussi ses chiffres Bing (contrat section 31). */
  bingPresent?: boolean;
}

/** Façons de publier où le Planner publie lui-même, et le chemin de chacune. */
const VOIE_DU_FOURNISSEUR: Partial<Record<Fournisseur, VoieSynchro>> = {
  META: "META",
  YOUTUBE: "GOOGLE",
  NAVIGATEUR: "FENETRE",
};

/** Chemin proposé pour synchroniser un canal encore publié à la main. */
export function voieProposee(canal: Pick<CanalPourSynchro, "reseau" | "sousType">): VoieSynchro {
  switch (canal.reseau) {
    case "FACEBOOK":
      // Meta n'ouvre que les pages : un profil personnel passe par une fenêtre.
      return canal.sousType === "PROFIL" ? "FENETRE" : "META";
    case "INSTAGRAM":
      return "META";
    case "YOUTUBE":
      return "GOOGLE";
    case "LINKEDIN":
    case "TIKTOK":
      return "FENETRE";
    default:
      return "AUCUNE";
  }
}

/** Chemin d'un canal : celui qu'il utilise déjà, sinon celui qu'on lui propose. */
export function voieSynchro(canal: CanalPourSynchro): VoieSynchro {
  return (canal.fournisseur && VOIE_DU_FOURNISSEUR[canal.fournisseur]) ?? voieProposee(canal);
}

export function etatSynchro(canal: CanalPourSynchro): EtatSynchro {
  // Un site dont le blog est réglé : le Planner met les articles en ligne lui-même, sans connexion à tenir.
  if (canal.fournisseur === "SITE") return "SYNCHRONISE";
  // Un site relié à Search Console, ou présent dans le compte Bing : le Planner relève ses chiffres
  // chaque nuit (contrat sections 27 et 31).
  if (canal.reseau === "SITE_WEB" && (canal.rechercheReliee || canal.bingPresent)) return "SYNCHRONISE";
  if (canal.fournisseur && VOIE_DU_FOURNISSEUR[canal.fournisseur]) {
    if (canal.statutConnexion === "CONNECTE") return "SYNCHRONISE";
    if (canal.statutConnexion === "A_RECONNECTER") return "A_RECONNECTER";
    return canal.fournisseur === "NAVIGATEUR" ? "FENETRE_A_CONNECTER" : "PAS_SYNCHRONISE";
  }
  return voieProposee(canal) === "AUCUNE" ? "SANS_SYNCHRO" : "PAS_SYNCHRONISE";
}

/**
 * Réseaux sans publication automatique où la personne peut quand même essayer de
 * se connecter dans une fenêtre (fiche Google : refusée le 3 décembre 2026, essai
 * rouvert le 8 à la demande du propriétaire). L'essai ne rattache aucun canal.
 */
export function essaiParFenetre(canal: CanalPourSynchro): boolean {
  return canal.reseau === "GBP" && etatSynchro(canal) === "SANS_SYNCHRO";
}

/**
 * Canal à synchroniser où la personne choisit son chemin : la connexion
 * officielle de Meta, ou une fenêtre où elle se connecte elle-même avec les
 * identifiants du compte (demande du propriétaire, 8 décembre 2026). Le poste
 * sait publier par une fenêtre sur Instagram et sur une page Facebook.
 */
export function choixDeVoie(canal: CanalPourSynchro): boolean {
  return voieProposee(canal) === "META" && etatSynchro(canal) === "PAS_SYNCHRONISE";
}

export interface BilanSynchro {
  /** Canaux sur lesquels le Planner publie lui-même. */
  synchronises: number;
  /** Canaux qui attendent un geste : à synchroniser, à reconnecter, fenêtre à connecter. */
  aFaire: number;
  /** Canaux publiés à la main faute de chemin automatique. */
  sansSynchro: number;
}

/** Compte des canaux par état, pour l'en-tête d'une fiche ou la carte d'un client. */
export function bilanSynchro(canaux: readonly CanalPourSynchro[]): BilanSynchro {
  const bilan: BilanSynchro = { synchronises: 0, aFaire: 0, sansSynchro: 0 };
  for (const canal of canaux) {
    const etat = etatSynchro(canal);
    if (etat === "SYNCHRONISE") bilan.synchronises += 1;
    else if (etat === "SANS_SYNCHRO") bilan.sansSynchro += 1;
    else bilan.aFaire += 1;
  }
  return bilan;
}

/** Adresse de départ vers l'écran d'accord (Meta ou Google), avec retour sur la fiche du client. */
export function adresseAccord(voie: "META" | "GOOGLE", canalId: string, marqueId: string): string {
  const service = voie === "META" ? "meta" : "google";
  return `/api/${service}/connexion?canal=${encodeURIComponent(canalId)}&client=${encodeURIComponent(marqueId)}`;
}
