/**
 * Connexion officielle d'une page Facebook ou d'un compte Instagram à un canal
 * (contrat, section 17).
 *
 * Meta contrôle de près les fenêtres pilotées ; ce contrôle n'est pas contourné.
 * Une page Facebook, ou un compte Instagram professionnel relié à une page, peut
 * donc publier par le service officiel de Meta : la personne donne son accord sur
 * l'écran de Meta, choisit ses pages, et le Planner garde, chiffré, le jeton de la
 * page dans `Canal.configChiffree`. Un canal connecté ainsi publie par le
 * fournisseur META.
 *
 *   preparerAutorisationMeta   adresse de l'écran d'accord + témoin anti-détournement
 *   terminerAutorisationMeta   retour de Meta : retrouve la page ou le compte du canal, range l'accord
 *   deconnecterMeta            retire l'accord du canal, qui repasse à la main
 *   etatConnexionsMeta         ce que montre l'écran « Connexions »
 *   jetonPageDuCanal           jeton de la page, pour le fournisseur
 *
 * Le jeton ne sort jamais de ce module en clair, sauf vers Meta.
 */
import type { Fournisseur, Reseau, StatutConnexion } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { chiffrer, dechiffrer, genererJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import {
  accordStatistiquesPossible,
  adresseAutorisation,
  adresseRetourMeta,
  allongerJeton,
  autorisationsAccordees,
  configMeta,
  echangerCode,
  ErreurMeta,
  pagesAccordees,
  PORTEES_INSTAGRAM_OBLIGATOIRES,
  PORTEES_META_OBLIGATOIRES,
  type ConfigMeta,
  type PageAccordee,
  type Requeteur,
} from "@planner/lib/meta/api";
import { estEquipe, exigerAccesMarque, whereMarques, type Acteur } from "@planner/lib/permissions";

/** L'écran d'accord doit être terminé dans ce délai. */
const DUREE_AUTORISATION_MS = 10 * 60_000;

// ───────────────────────── Accord rangé dans le canal ─────────────────────────

const SchemaConnexion = z.object({
  v: z.literal(1),
  type: z.literal("meta"),
  /** Jeton de la page (sans date de fin, tant que l'accord tient). */
  jeton: z.string().min(10),
  /** La page Facebook : celle du canal, ou celle à laquelle le compte Instagram est relié. */
  pageId: z.string().min(1),
  nom: z.string(),
  adresse: z.string().nullable(),
  /** Canal Instagram : le compte professionnel relié à la page. */
  instagram: z.object({ id: z.string().min(1), nom: z.string() }).nullable().optional(),
  /** Le premier commentaire demande une autorisation de plus : accordée ou non. */
  commentaires: z.boolean(),
  /** ISO 8601. */
  connecteLe: z.string(),
});
export type ConnexionMeta = z.infer<typeof SchemaConnexion>;

/** L'accord rangé dans un canal ; null s'il n'y en a pas ou s'il est illisible. */
export function lireConnexionMeta(configChiffree: string | null | undefined): ConnexionMeta | null {
  if (!configChiffree) return null;
  try {
    const lu = SchemaConnexion.safeParse(JSON.parse(dechiffrer(configChiffree)));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

// ───────────────────────── Jeton de la page ─────────────────────────

export type CodeConnexionMeta = "META_NON_REGLE" | "SANS_AUTORISATION";

export class ErreurConnexionMeta extends Error {
  readonly code: CodeConnexionMeta;

  constructor(code: CodeConnexionMeta, message: string) {
    super(message);
    this.name = "ErreurConnexionMeta";
    this.code = code;
  }
}

export const MESSAGE_AUTORISATION_PERDUE_META =
  "L'accord Meta de ce compte n'est plus valable (retiré dans Facebook, mot de passe changé, ou rôle perdu sur la page). Ouvre la fiche du client et clique sur « Reconnecter ».";

/** Le canal passe « à reconnecter » : l'accord n'est plus valable. */
export async function marquerAutorisationPerdueMeta(canalId: string, maintenant: Date = new Date()): Promise<void> {
  await prisma.canal.updateMany({
    where: { id: canalId, fournisseur: "META" },
    data: { statutConnexion: "A_RECONNECTER", erreurConnexion: MESSAGE_AUTORISATION_PERDUE_META, derniereVerifLe: maintenant },
  });
}

/** L'accord du canal, avec le jeton de la page. Lève `ErreurConnexionMeta`. */
export async function jetonPageDuCanal(canalId: string): Promise<ConnexionMeta> {
  if (!configMeta()) {
    throw new ErreurConnexionMeta(
      "META_NON_REGLE",
      "La connexion officielle Meta n'est pas réglée sur ce Planner (identifiant de l'application absent).",
    );
  }
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: { configChiffree: true, fournisseur: true } });
  const connexion = canal?.fournisseur === "META" ? lireConnexionMeta(canal.configChiffree) : null;
  if (!connexion) {
    throw new ErreurConnexionMeta("SANS_AUTORISATION", "Ce compte n'est pas connecté à Meta. Ouvre la fiche du client et clique sur « Synchroniser ».");
  }
  return connexion;
}

// ───────────────────────── Écran « Connexions » ─────────────────────────

export interface CanalMetaVue {
  id: string;
  reseau: "FACEBOOK" | "INSTAGRAM";
  libelle: string;
  marqueNom: string;
  connecte: boolean;
  statut: StatutConnexion;
  /** Nom de la page, ou du compte Instagram (avec son @), tel que Meta l'a donné à la connexion. */
  nomCompte: string | null;
  /** ISO 8601. */
  connecteLe: string | null;
  erreur: string | null;
  /** Essai sans rien publier, sur ce canal seul. */
  aBlanc: boolean;
  /** Le canal publie aujourd'hui par une fenêtre connectée. */
  parFenetre: boolean;
  /** Le premier commentaire peut être posté (autorisation accordée). */
  commentaires: boolean;
}

export interface EtatConnexionsMeta {
  /** L'identifiant et le secret de l'application sont renseignés. */
  regle: boolean;
  /** Adresse de retour à déclarer dans l'application Meta. */
  adresseRetour: string;
  canaux: CanalMetaVue[];
  /** Canaux encore à la main, que « Tout relier » essaierait de relier. */
  aRelier: number;
  /** Le dernier « Tout relier » de la personne, s'il date de moins d'une semaine. */
  bilan: BilanToutRelier | null;
}

function exigerEquipe(acteur: Acteur): asserts acteur is Extract<Acteur, { type: "utilisateur" }> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Cette action est réservée à l'équipe.");
}

/**
 * Canaux concernés : les pages Facebook (un profil personnel n'a pas de connexion
 * officielle) et les comptes Instagram. Un canal Facebook sans type précisé est une
 * page ; « différent de PROFIL » seul l'écarterait, la base ne comparant pas une
 * valeur absente.
 */
const CANAUX_META = {
  OR: [
    { reseau: "FACEBOOK" as const, OR: [{ sousType: null }, { sousType: { not: "PROFIL" } }] },
    { reseau: "INSTAGRAM" as const },
  ],
};

function nomDuCompte(connexion: ConnexionMeta | null): string | null {
  if (!connexion) return null;
  return connexion.instagram ? `@${connexion.instagram.nom}` : connexion.nom;
}

export async function etatConnexionsMeta(acteur: Acteur, maintenant: Date = new Date()): Promise<EtatConnexionsMeta> {
  exigerEquipe(acteur);
  const canaux = await prisma.canal.findMany({
    where: {
      ...CANAUX_META,
      actif: true,
      // Un canal de simulation ne sort jamais rien : il n'a pas à être connecté.
      fournisseur: { not: "SIMULATION" },
      marque: { AND: [whereMarques(acteur), { archive: false }] },
    },
    orderBy: [{ marque: { nom: "asc" } }, { reseau: "asc" }, { libelle: "asc" }],
    select: {
      id: true,
      reseau: true,
      libelle: true,
      fournisseur: true,
      statutConnexion: true,
      erreurConnexion: true,
      configChiffree: true,
      aBlanc: true,
      marque: { select: { nom: true } },
    },
  });
  return {
    regle: configMeta() !== null,
    adresseRetour: adresseRetourMeta(),
    aRelier: canaux.filter((canal) => canal.fournisseur === "MANUEL").length,
    bilan: await dernierBilan(acteur.id, maintenant),
    canaux: canaux.map((canal) => {
      const connexion = canal.fournisseur === "META" ? lireConnexionMeta(canal.configChiffree) : null;
      return {
        id: canal.id,
        reseau: canal.reseau === "INSTAGRAM" ? "INSTAGRAM" : "FACEBOOK",
        libelle: canal.libelle,
        marqueNom: canal.marque.nom,
        connecte: connexion !== null,
        statut: connexion ? canal.statutConnexion : "NON_CONNECTE",
        nomCompte: nomDuCompte(connexion),
        connecteLe: connexion?.connecteLe ?? null,
        erreur: connexion ? canal.erreurConnexion : null,
        aBlanc: canal.aBlanc,
        parFenetre: canal.fournisseur === "NAVIGATEUR",
        commentaires: connexion?.commentaires ?? false,
      };
    }),
  };
}

/** Dans l'état chiffré, à la place d'un canal : tous les canaux encore à la main (« Tout relier »). */
const TOUS = "*";

const MESSAGE_NON_REGLE =
  "La connexion officielle Meta n'est pas encore réglée : il manque l'identifiant ou le secret de l'application (voir les étapes sur cette page).";

const SchemaEtat = z.object({
  /** Canal à connecter, ou `TOUS`. */
  c: z.string().min(1),
  /** Personne qui a lancé la connexion. */
  u: z.string().min(1),
  /** Témoin : le même que dans le cookie du navigateur. */
  n: z.string().min(20),
  /** Fin de validité (millisecondes). */
  e: z.number(),
});

async function canalMeta(canalId: string) {
  const canal = await prisma.canal.findUnique({
    where: { id: canalId },
    select: {
      id: true,
      marqueId: true,
      reseau: true,
      sousType: true,
      libelle: true,
      identifiantExterne: true,
      urlPublique: true,
      configChiffree: true,
      fournisseur: true,
    },
  });
  const page = canal?.reseau === "FACEBOOK" && canal.sousType !== "PROFIL";
  if (!canal || !(page || canal.reseau === "INSTAGRAM")) {
    throw new ErreurAcces("introuvable", "Ce compte Facebook ou Instagram est introuvable.");
  }
  return canal;
}

/**
 * Prépare l'écran d'accord de Meta pour un canal (page Facebook ou compte
 * Instagram). Le `temoin` est à poser en cookie : il lie le retour de Meta au
 * navigateur qui a lancé la demande.
 */
export async function preparerAutorisationMeta(
  acteur: Acteur,
  canalId: string,
  maintenant: Date = new Date(),
): Promise<{ adresse: string; temoin: string }> {
  exigerEquipe(acteur);
  const config = configMeta();
  if (!config) throw new ErreurMetier(MESSAGE_NON_REGLE);
  const canal = await canalMeta(canalId);
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");

  const temoin = genererJeton();
  const etat = chiffrer(JSON.stringify({ c: canal.id, u: acteur.id, n: temoin, e: maintenant.getTime() + DUREE_AUTORISATION_MS }));
  return { adresse: adresseAutorisation(config, etat), temoin };
}

export interface RetourDeMeta {
  code: string | null;
  etat: string | null;
  /** Valeur du cookie posé au départ. */
  temoin: string | null;
  /** Erreur rendue par Meta (ex. `access_denied`). */
  erreur: string | null;
}

const RECOMMENCE = "Recommence depuis la fiche du client.";

/** Ce que rend un retour de Meta reconnu : la demande vient de ce navigateur, de cette personne, et n'a pas expiré. */
function validerRetour(
  acteur: Extract<Acteur, { type: "utilisateur" }>,
  retour: RetourDeMeta,
  maintenant: Date,
): { config: ConfigMeta; etat: z.infer<typeof SchemaEtat>; code: string } {
  if (retour.erreur) {
    throw new ErreurMetier(
      retour.erreur === "access_denied"
        ? "Tu as refusé l'accord sur l'écran de Meta : rien n'a été connecté."
        : `Meta n'a pas donné l'accord. ${RECOMMENCE}`,
    );
  }
  const config = configMeta();
  if (!config) throw new ErreurMetier("La connexion officielle Meta n'est pas réglée sur ce Planner.");

  let etat: z.infer<typeof SchemaEtat> | null = null;
  try {
    const lu = SchemaEtat.safeParse(JSON.parse(dechiffrer(retour.etat ?? "")));
    etat = lu.success ? lu.data : null;
  } catch {
    etat = null;
  }
  if (!retour.code || !etat || !retour.temoin || retour.temoin !== etat.n || etat.u !== acteur.id) {
    throw new ErreurMetier(`Ce retour de Meta ne correspond pas à une demande lancée depuis ce navigateur. ${RECOMMENCE}`);
  }
  if (etat.e < maintenant.getTime()) {
    throw new ErreurMetier(`L'écran de Meta est resté ouvert trop longtemps (plus de dix minutes). ${RECOMMENCE}`);
  }
  return { config, etat, code: retour.code };
}

/** Échange le code rendu par Meta contre les autorisations accordées et les pages ouvertes (avec leur jeton). */
async function ouvrirAccord(config: ConfigMeta, code: string, requeteur: Requeteur): Promise<{ pages: PageAccordee[]; accordees: string[] }> {
  try {
    const court = await echangerCode(config, code, requeteur);
    const durable = await allongerJeton(config, court, requeteur);
    const accordees = await autorisationsAccordees(durable, requeteur);
    const pages = await pagesAccordees(durable, requeteur);
    return { pages, accordees };
  } catch (erreur) {
    if (erreur instanceof ErreurMeta && (erreur.code === "PASSAGER" || erreur.code === "LIMITE" || erreur.code === "INCERTAIN")) {
      throw new ErreurMetier(`Meta ne répond pas pour l'instant. ${RECOMMENCE}`);
    }
    throw new ErreurMetier(
      `Meta a refusé de finir la connexion. Vérifie que l'identifiant et le secret du Planner sont bien ceux de l'application Meta, et que l'adresse de retour ${config.retour} y est déclarée.`,
    );
  }
}

/** Nom comparable : sans accents, sans casse, sans ponctuation ni précision entre parenthèses. */
export function nomComparable(nom: string): string {
  return nom
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function adresseComparable(adresse: string | null | undefined): string {
  return (adresse ?? "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^(www|m|web)\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
}

type CanalARelier = { libelle: string; identifiantExterne: string | null; urlPublique: string | null };

/**
 * La page qui correspond au canal, parmi celles que la personne a ouvertes :
 * même identifiant, même adresse publique, ou même nom. Jamais « la seule
 * proposée » : un canal ne doit pas se retrouver relié à la page d'un autre.
 */
export function pageDuCanal(canal: CanalARelier, pages: readonly PageAccordee[]): PageAccordee | null {
  if (canal.identifiantExterne) {
    const parId = pages.find((page) => page.id === canal.identifiantExterne);
    if (parId) return parId;
  }
  const adresse = adresseComparable(canal.urlPublique);
  if (adresse) {
    const parAdresse = pages.filter((page) => adresseComparable(page.adresse) === adresse || adresse.endsWith(`/${page.id}`));
    if (parAdresse.length === 1) return parAdresse[0];
  }
  const nom = nomComparable(canal.libelle);
  const parNom = nom ? pages.filter((page) => nomComparable(page.nom) === nom) : [];
  return parNom.length === 1 ? parNom[0] : null;
}

/** Nom d'utilisateur Instagram comparable : sans @, sans casse, tel qu'Instagram l'écrit. */
export function compteComparable(nom: string): string {
  return nom.trim().replace(/^@+/, "").toLowerCase();
}

/**
 * La page dont le compte Instagram relié correspond au canal : même
 * identifiant, même adresse `instagram.com/<nom>`, ou même nom d'utilisateur.
 */
export function pageDuCompteInstagram(canal: CanalARelier, pages: readonly PageAccordee[]): PageAccordee | null {
  const avecCompte = pages.filter((page) => page.instagram !== null);
  if (canal.identifiantExterne) {
    const parId = avecCompte.find((page) => page.instagram?.id === canal.identifiantExterne);
    if (parId) return parId;
  }
  const adresse = adresseComparable(canal.urlPublique);
  const dansAdresse = adresse.startsWith("instagram.com/") ? adresse.slice("instagram.com/".length).split("/")[0] : "";
  for (const voulu of [dansAdresse, compteComparable(canal.libelle)]) {
    if (!voulu) continue;
    const trouves = avecCompte.filter((page) => compteComparable(page.instagram?.nom ?? "") === voulu);
    if (trouves.length === 1) return trouves[0];
  }
  return null;
}

function citer(noms: string[]): string {
  if (noms.length === 0) return "aucun";
  const cites = noms.slice(0, 8).map((nom) => `« ${nom} »`);
  return noms.length > 8 ? `${cites.join(", ")} et ${noms.length - 8} autre(s)` : cites.join(", ");
}

export interface ConnexionFaite {
  canalId: string;
  reseau: "FACEBOOK" | "INSTAGRAM";
  libelle: string;
  /** Nom de la page, ou du compte Instagram avec son @. */
  compte: string;
  premiereFois: boolean;
  /** Le compte publiait par une fenêtre : elle reste rattachée, en complément de Meta. */
  gardeFenetre: boolean;
  commentaires: boolean;
}

/**
 * Termine la connexion au retour de Meta : vérifie que la demande vient bien de
 * ce navigateur et de cette personne, retrouve la page (ou le compte Instagram)
 * du canal parmi ce qui a été ouvert, puis range l'accord. Lève `ErreurMetier`
 * avec un message à afficher.
 */
export async function terminerAutorisationMeta(
  acteur: Acteur,
  retour: RetourDeMeta,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<ConnexionFaite> {
  exigerEquipe(acteur);
  const { config, etat, code } = validerRetour(acteur, retour, maintenant);
  if (etat.c === TOUS) {
    throw new ErreurMetier(`Ce retour de Meta répond à une demande « Tout relier », pas à la connexion d'un canal. ${RECOMMENCE}`);
  }

  const canal = await canalMeta(etat.c);
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  const instagram = canal.reseau === "INSTAGRAM";
  const { pages, accordees } = await ouvrirAccord(config, code, requeteur);

  const obligatoires: readonly string[] = instagram ? PORTEES_INSTAGRAM_OBLIGATOIRES : PORTEES_META_OBLIGATOIRES;
  if (obligatoires.some((portee) => !accordees.includes(portee))) {
    throw new ErreurMetier(
      instagram
        ? `Sur l'écran de Meta, les autorisations de voir tes pages, de voir le compte Instagram et d'y publier doivent rester accordées. Rien n'a été enregistré. ${RECOMMENCE}`
        : `Sur l'écran de Meta, les autorisations de voir tes pages et d'y publier doivent rester accordées. Rien n'a été enregistré. ${RECOMMENCE}`,
    );
  }
  if (pages.length === 0) {
    throw new ErreurMetier(
      "Meta ne montre aucune page pour cet accord. Recommence, choisis « Modifier l'accès » sur l'écran de Meta, puis coche le portefeuille professionnel et la page à relier.",
    );
  }

  let page: PageAccordee | null;
  if (instagram) {
    page = pageDuCompteInstagram(canal, pages);
    if (!page) {
      const comptes = pages.flatMap((p) => (p.instagram ? [`@${p.instagram.nom}`] : []));
      throw new ErreurMetier(
        `Aucun compte Instagram ouvert au Planner ne correspond au canal « ${canal.libelle} ». Comptes Instagram trouvés : ${citer(comptes)}. Rien n'a été enregistré. Le compte doit être professionnel et relié à une page Facebook que tu as cochée sur l'écran de Meta (« Modifier l'accès ») ; le canal doit porter son nom d'utilisateur, avec ou sans @.`,
      );
    }
  } else {
    page = pageDuCanal(canal, pages);
    if (!page) {
      throw new ErreurMetier(
        `Aucune des pages ouvertes au Planner ne correspond au canal « ${canal.libelle} ». Pages ouvertes : ${citer(pages.map((p) => p.nom))}. Rien n'a été enregistré. Si la page manque, recommence et coche-la sur l'écran de Meta (« Modifier l'accès ») ; si elle y est sous un autre nom, donne ce nom au canal dans la fiche du client, puis recommence.`,
      );
    }
  }
  if (!page.taches.includes("CREATE_CONTENT")) {
    throw new ErreurMetier(
      `Ton compte Facebook n'a pas le droit de publier sur la page « ${page.nom} » (il faut au moins le rôle qui crée du contenu). Rien n'a été enregistré. Fais-toi donner ce rôle sur la page, puis recommence.`,
    );
  }
  const compte = instagram ? page.instagram : null;
  const nomAffiche = compte ? `@${compte.nom}` : page.nom;

  // Un même compte ne se relie qu'à un canal : deux canaux qui publieraient au même endroit feraient des doublons.
  const autres = await prisma.canal.findMany({
    where: { fournisseur: "META", reseau: canal.reseau, id: { not: canal.id } },
    select: { id: true, libelle: true, configChiffree: true, marque: { select: { nom: true } } },
  });
  const deja = autres.find((autre) => {
    const liee = lireConnexionMeta(autre.configChiffree);
    return compte ? liee?.instagram?.id === compte.id : liee?.pageId === page.id;
  });
  if (deja) {
    throw new ErreurMetier(
      `${compte ? "Le compte" : "La page"} « ${nomAffiche} » est déjà relié${compte ? "" : "e"} au canal « ${deja.libelle} » (${deja.marque.nom}). Rien n'a été enregistré. Déconnecte d'abord cet autre canal si c'est une erreur.`,
    );
  }

  return rangerAccord(acteur, canal, page, accordees, maintenant);
}

type CanalARanger = CanalARelier & { id: string; marqueId: string; reseau: Reseau; configChiffree: string | null; fournisseur: Fournisseur };

/** Range l'accord dans le canal, qui publie dès lors par Meta. Les vérifications sont faites avant. */
async function rangerAccord(
  acteur: Extract<Acteur, { type: "utilisateur" }>,
  canal: CanalARanger,
  page: PageAccordee,
  accordees: readonly string[],
  maintenant: Date,
): Promise<ConnexionFaite> {
  const instagram = canal.reseau === "INSTAGRAM";
  const compte = instagram ? page.instagram : null;
  const nomAffiche = compte ? `@${compte.nom}` : page.nom;
  const ancien = canal.fournisseur === "META" ? lireConnexionMeta(canal.configChiffree) : null;
  const commentaires = accordees.includes(instagram ? "instagram_manage_comments" : "pages_manage_engagement");
  const connexion: ConnexionMeta = {
    v: 1,
    type: "meta",
    jeton: page.jeton,
    pageId: page.id,
    nom: page.nom,
    adresse: page.adresse,
    instagram: compte,
    commentaires,
    connecteLe: maintenant.toISOString(),
  };
  await prisma.canal.update({
    where: { id: canal.id },
    data: {
      configChiffree: chiffrer(JSON.stringify(connexion)),
      fournisseur: "META",
      // La fenêtre du compte reste rattachée : elle devient son complément (lib/poste/relais.ts), et pose
      // les réglages que Meta ne propose pas. Rien à faire non plus à une reconnexion.
      metricoolBlogId: null,
      identifiantExterne: compte ? compte.id : page.id,
      urlPublique: canal.urlPublique ?? (compte ? `https://www.instagram.com/${compte.nom}/` : page.adresse),
      statutConnexion: "CONNECTE",
      erreurConnexion: null,
      derniereVerifLe: maintenant,
      jetonExpireLe: null,
      // Un compte connecté pour la première fois commence « à l'essai » : rien ne part tant que la
      // personne n'a pas décoché la case dans la fiche du canal. Une reconnexion garde le réglage.
      // Un compte qui publiait déjà par sa fenêtre garde aussi son réglage : il ne retombe pas « à l'essai ».
      ...(ancien || canal.fournisseur === "NAVIGATEUR" ? {} : { aBlanc: true }),
    },
  });
  await audit("canal.meta_connecte", {
    userId: acteur.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle, pageId: page.id, page: page.nom, instagram: compte?.nom ?? null },
  });
  return {
    canalId: canal.id,
    reseau: instagram ? "INSTAGRAM" : "FACEBOOK",
    libelle: canal.libelle,
    compte: nomAffiche,
    premiereFois: !ancien,
    gardeFenetre: canal.fournisseur === "NAVIGATEUR",
    commentaires,
  };
}

// ───────────────────────── Tout relier en un seul accord ─────────────────────────

const SchemaLigneBilan = z.object({
  reseau: z.enum(["FACEBOOK", "INSTAGRAM"]),
  libelle: z.string(),
  marque: z.string(),
  /** Page ou compte Instagram (avec son @) relié. */
  compte: z.string().optional(),
  /** Pourquoi le canal n'a pas été relié. */
  motif: z.string().optional(),
});
const SchemaBilan = z.object({
  /** ISO 8601. */
  faitLe: z.string(),
  /** Reliés pour la première fois : ils commencent « à l'essai ». */
  relies: z.array(SchemaLigneBilan),
  /** Déjà reliés : leur accord a été renouvelé, leurs réglages gardés. */
  renouveles: z.array(SchemaLigneBilan),
  nonRelies: z.array(SchemaLigneBilan),
  /** Ouverts par Meta, mais qu'aucun canal ne porte : noms à donner aux canaux. */
  pagesSansCanal: z.array(z.string()),
  comptesSansCanal: z.array(z.string()),
});
export type BilanToutRelier = z.infer<typeof SchemaBilan>;

const ACTION_TOUT_RELIER = "meta.tout_relie";
/** Le dernier bilan reste affiché une semaine. */
const DUREE_BILAN_MS = 7 * 24 * 3600_000;

/** Le dernier « Tout relier » de cette personne, s'il est récent. */
async function dernierBilan(userId: string, maintenant: Date): Promise<BilanToutRelier | null> {
  const trace = await prisma.auditLog.findFirst({
    where: { action: ACTION_TOUT_RELIER, userId, createdAt: { gte: new Date(maintenant.getTime() - DUREE_BILAN_MS) } },
    orderBy: { createdAt: "desc" },
    select: { metadata: true },
  });
  const lu = SchemaBilan.safeParse(trace?.metadata);
  return lu.success ? lu.data : null;
}

/**
 * Prépare l'écran d'accord de Meta pour « Tout relier » : un seul accord, puis
 * chaque canal encore à la main est relié à la page ou au compte de même nom.
 */
export async function preparerToutRelierMeta(
  acteur: Acteur,
  maintenant: Date = new Date(),
  /** `statistiques` : demander en plus de lire les vues et la portée (accord étendu). */
  options: { statistiques?: boolean } = {},
): Promise<{ adresse: string; temoin: string }> {
  exigerEquipe(acteur);
  const config = configMeta();
  if (!config) throw new ErreurMetier(MESSAGE_NON_REGLE);
  if (options.statistiques && !accordStatistiquesPossible(config)) {
    throw new ErreurMetier(
      "Le Planner passe par une configuration « Facebook Login for Business » : pour les vues et la portée, il en faut une seconde, qui porte en plus read_insights et instagram_manage_insights, et son numéro dans META_CONFIG_STATS_ID.",
    );
  }
  const temoin = genererJeton();
  const etat = chiffrer(JSON.stringify({ c: TOUS, u: acteur.id, n: temoin, e: maintenant.getTime() + DUREE_AUTORISATION_MS }));
  return { adresse: adresseAutorisation(config, etat, options), temoin };
}

/** Le retour de Meta répond-il à une demande « Tout relier » ? (L'état est vérifié ensuite, pas ici.) */
export function demandeGroupeeMeta(etatRecu: string | null): boolean {
  try {
    const lu = SchemaEtat.safeParse(JSON.parse(dechiffrer(etatRecu ?? "")));
    return lu.success && lu.data.c === TOUS;
  } catch {
    return false;
  }
}

/**
 * Termine « Tout relier » au retour de Meta. Chaque canal encore à la main (page
 * Facebook ou compte Instagram) que la personne peut modifier est relié à la page
 * ou au compte de même nom, « à l'essai » ; un canal déjà relié voit son accord
 * renouvelé. Un canal sans correspondance sûre n'est pas touché, et le bilan dit
 * pourquoi. Les canaux qui publient par une fenêtre ne sont pas concernés.
 */
export async function terminerToutRelierMeta(
  acteur: Acteur,
  retour: RetourDeMeta,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<BilanToutRelier> {
  exigerEquipe(acteur);
  const { config, etat, code } = validerRetour(acteur, retour, maintenant);
  if (etat.c !== TOUS) {
    throw new ErreurMetier(`Ce retour de Meta ne répond pas à une demande « Tout relier ». ${RECOMMENCE}`);
  }
  const { pages, accordees } = await ouvrirAccord(config, code, requeteur);
  if (PORTEES_META_OBLIGATOIRES.some((portee) => !accordees.includes(portee))) {
    throw new ErreurMetier(
      `Sur l'écran de Meta, les autorisations de voir tes pages et d'y publier doivent rester accordées. Rien n'a été enregistré. ${RECOMMENCE}`,
    );
  }
  if (pages.length === 0) {
    throw new ErreurMetier(
      "Meta ne montre aucune page pour cet accord. Recommence, choisis « Modifier l'accès » sur l'écran de Meta, puis coche les portefeuilles professionnels et les pages à relier.",
    );
  }
  const instagramAccorde = PORTEES_INSTAGRAM_OBLIGATOIRES.every((portee) => accordees.includes(portee));

  const candidats = await prisma.canal.findMany({
    where: {
      ...CANAUX_META,
      actif: true,
      fournisseur: { in: ["MANUEL", "META"] },
      marque: { AND: [whereMarques(acteur), { archive: false }] },
    },
    orderBy: [{ marque: { nom: "asc" } }, { reseau: "asc" }, { libelle: "asc" }],
    select: {
      id: true,
      marqueId: true,
      reseau: true,
      libelle: true,
      identifiantExterne: true,
      urlPublique: true,
      configChiffree: true,
      fournisseur: true,
      marque: { select: { nom: true } },
    },
  });
  const modifiable = new Map<string, boolean>();
  for (const marqueId of new Set(candidats.map((canal) => canal.marqueId))) {
    modifiable.set(
      marqueId,
      await exigerAccesMarque(acteur, marqueId, "ecriture").then(
        () => true,
        () => false,
      ),
    );
  }

  // Ce qui est déjà relié, chez tous les clients : une page ou un compte ne se relie qu'à un canal.
  const prisPages = new Map<string, { id: string; libelle: string }>();
  const prisComptes = new Map<string, { id: string; libelle: string }>();
  const lies = await prisma.canal.findMany({
    where: { fournisseur: "META" },
    select: { id: true, reseau: true, libelle: true, configChiffree: true },
  });
  for (const lie of lies) {
    const connexion = lireConnexionMeta(lie.configChiffree);
    if (!connexion) continue;
    if (lie.reseau === "INSTAGRAM") {
      if (connexion.instagram) prisComptes.set(connexion.instagram.id, lie);
    } else {
      prisPages.set(connexion.pageId, lie);
    }
  }

  const bilan: BilanToutRelier = {
    faitLe: maintenant.toISOString(),
    relies: [],
    renouveles: [],
    nonRelies: [],
    pagesSansCanal: [],
    comptesSansCanal: [],
  };
  // Les canaux déjà reliés d'abord : ils gardent leur page avant que les autres ne se servent.
  const ordonnes = [...candidats].sort((a, b) => Number(b.fournisseur === "META") - Number(a.fournisseur === "META"));
  for (const canal of ordonnes) {
    const instagram = canal.reseau === "INSTAGRAM";
    const ligne = { reseau: instagram ? ("INSTAGRAM" as const) : ("FACEBOOK" as const), libelle: canal.libelle, marque: canal.marque.nom };
    const dejaRelie = canal.fournisseur === "META" && lireConnexionMeta(canal.configChiffree) !== null;
    // Un canal déjà relié qu'on ne retrouve pas cette fois reste tel quel : son accord tient peut-être encore.
    const ecarter = (motif: string) => {
      if (!dejaRelie) bilan.nonRelies.push({ ...ligne, motif });
    };

    if (!modifiable.get(canal.marqueId)) {
      ecarter("tu n'as pas le droit de modifier ce client");
      continue;
    }
    if (instagram && !instagramAccorde) {
      ecarter("les autorisations Instagram n'ont pas été accordées sur l'écran de Meta");
      continue;
    }
    const page = instagram ? pageDuCompteInstagram(canal, pages) : pageDuCanal(canal, pages);
    if (!page) {
      ecarter(instagram ? "aucun compte Instagram ouvert par Meta ne porte ce nom d'utilisateur" : "aucune page ouverte par Meta ne porte ce nom");
      continue;
    }
    if (!page.taches.includes("CREATE_CONTENT")) {
      ecarter(`ton compte Facebook n'a pas le droit de publier sur la page « ${page.nom} »`);
      continue;
    }
    const pris = instagram ? prisComptes : prisPages;
    const cle = instagram ? (page.instagram?.id ?? "") : page.id;
    const autre = pris.get(cle);
    if (autre && autre.id !== canal.id) {
      ecarter(`${instagram ? "ce compte est déjà relié" : "cette page est déjà reliée"} au canal « ${autre.libelle} »`);
      continue;
    }

    const fait = await rangerAccord(acteur, canal, page, accordees, maintenant);
    pris.set(cle, { id: canal.id, libelle: canal.libelle });
    (fait.premiereFois ? bilan.relies : bilan.renouveles).push({ ...ligne, compte: fait.compte });
  }

  bilan.pagesSansCanal = pages.filter((page) => !prisPages.has(page.id)).map((page) => page.nom);
  bilan.comptesSansCanal = pages.flatMap((page) => (page.instagram && !prisComptes.has(page.instagram.id) ? [`@${page.instagram.nom}`] : []));

  await audit(ACTION_TOUT_RELIER, { userId: acteur.id, metadata: bilan });
  return bilan;
}

/**
 * Retire l'accord du canal : il repasse en publication à la main. L'accord
 * donné à l'application chez Meta reste en place (il peut servir à d'autres
 * comptes) ; il se retire dans Facebook, « Paramètres » puis « Intégrations professionnelles ».
 */
export async function deconnecterMeta(acteur: Acteur, canalId: string): Promise<void> {
  exigerEquipe(acteur);
  const canal = await canalMeta(canalId);
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  if (canal.fournisseur !== "META") return;
  // Un compte qui garde une fenêtre en complément retombe sur elle : il continue de publier, par la fenêtre.
  const lien = await prisma.canal.findUnique({ where: { id: canalId }, select: { session: { select: { statut: true, incident: true } } } });
  const fenetre = lien?.session ?? null;
  await prisma.canal.update({
    where: { id: canalId },
    data: fenetre
      ? { configChiffree: null, fournisseur: "NAVIGATEUR", statutConnexion: fenetre.statut, erreurConnexion: fenetre.statut === "A_RECONNECTER" ? fenetre.incident : null }
      : { configChiffree: null, fournisseur: "MANUEL", sessionId: null, statutConnexion: "NON_CONNECTE", erreurConnexion: null, aBlanc: false },
  });
  await audit("canal.meta_deconnecte", {
    userId: acteur.id,
    entite: "Canal",
    entiteId: canalId,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle, retourFenetre: Boolean(fenetre) },
  });
}
