/**
 * Accord Google Ads de l'agence, et compte publicitaire de chaque client
 * (contrat, section 32).
 *
 * Un seul accord pour toute l'agence : le compte Google qui gère les campagnes
 * des clients le donne une fois. Ensuite, chaque client est relié à son compte
 * publicitaire, choisi dans la liste. Les deux se rangent dans la table
 * clé-valeur `Reglage`, sans changer le schéma Prisma :
 *
 *   google_ads:accord             l'accord, chiffré
 *   google_ads:compte:<marqueId>  le compte publicitaire du client
 *
 * Réservé aux administrateurs : la liste montre les comptes de tous les clients.
 * L'accord n'est jamais retiré chez Google depuis ici (cela retirerait aussi
 * YouTube et Search Console, donnés par le même compte).
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { chiffrer, dechiffrer, genererJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { comptesAds, ErreurAds, type CompteAds } from "@planner/lib/google-ads/api";
import {
  adresseAutorisation,
  configGoogle,
  echangerCode,
  ErreurGoogle,
  PORTEES_ADS,
  renouvelerAcces,
  type Requeteur,
} from "@planner/lib/google/oauth";
import { estAdmin, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

const CLE_ACCORD = "google_ads:accord";
const PREFIXE_COMPTE = "google_ads:compte:";
/** L'écran d'accord doit être terminé dans ce délai. */
const DUREE_AUTORISATION_MS = 10 * 60_000;
const RECOMMENCE = "Recommence depuis la fiche du client.";

function exigerAdmin(acteur: Acteur): asserts acteur is ActeurUtilisateur {
  if (!estAdmin(acteur)) throw new ErreurAcces("interdit", "La liaison à Google Ads est réservée aux administrateurs.");
}

// ───────────────────────── Accord de l'agence ─────────────────────────

const SchemaAccord = z.object({ jeton: z.string().min(1), connecteLe: z.string(), aRefaire: z.boolean().optional() });
type Accord = z.infer<typeof SchemaAccord>;

export type EtatAds = "RELIE" | "A_REFAIRE" | "NON_RELIE";

async function lireAccord(): Promise<Accord | null> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_ACCORD }, select: { valeur: true } });
  if (!ligne) return null;
  try {
    const lu = SchemaAccord.safeParse(JSON.parse(dechiffrer(ligne.valeur)));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

async function garderAccord(accord: Accord, parId?: string): Promise<void> {
  const valeur = chiffrer(JSON.stringify(accord));
  await prisma.reglage.upsert({
    where: { cle: CLE_ACCORD },
    create: { cle: CLE_ACCORD, valeur, majParId: parId },
    update: { valeur, ...(parId ? { majParId: parId } : {}) },
  });
}

export async function etatAds(): Promise<EtatAds> {
  const accord = await lireAccord();
  return !accord ? "NON_RELIE" : accord.aRefaire ? "A_REFAIRE" : "RELIE";
}

/** Le jeton d'accès, gardé en mémoire jusqu'à cinq minutes avant sa fin (il dure une heure). */
let enMemoire: { connecteLe: string; jeton: string; expire: number } | null = null;

export function oublierJetonAds(): void {
  enMemoire = null;
}

export class ErreurAccesAds extends Error {
  readonly code: "SANS_ACCORD" | "ACCORD_PERDU" | "PASSAGER";

  constructor(code: ErreurAccesAds["code"], message: string) {
    super(message);
    this.name = "ErreurAccesAds";
    this.code = code;
  }
}

const ACCORD_PERDU =
  "L'accord Google Ads n'est plus valable. Ouvre la fiche du client, onglet « Canaux », et clique sur « Redonner l'accord Google Ads ».";

/** Note que l'accord est à redonner, sauf s'il vient d'être renouvelé entre-temps. */
async function marquerPerdu(accord: Accord): Promise<void> {
  oublierJetonAds();
  const actuel = await lireAccord();
  if (actuel && actuel.connecteLe === accord.connecteLe) await garderAccord({ ...actuel, aRefaire: true });
}

async function jetonAcces(requeteur: Requeteur): Promise<{ jeton: string; accord: Accord }> {
  const config = configGoogle();
  const accord = await lireAccord();
  if (!config || !accord) throw new ErreurAccesAds("SANS_ACCORD", "Google Ads n'est pas encore relié au Planner.");
  if (accord.aRefaire) throw new ErreurAccesAds("ACCORD_PERDU", ACCORD_PERDU);
  if (enMemoire && enMemoire.connecteLe === accord.connecteLe && enMemoire.expire > Date.now()) {
    return { jeton: enMemoire.jeton, accord };
  }
  try {
    const { jetonAcces: jeton, dureeSecondes } = await renouvelerAcces(config, accord.jeton, requeteur);
    enMemoire = { connecteLe: accord.connecteLe, jeton, expire: Date.now() + Math.max(60, dureeSecondes - 300) * 1000 };
    return { jeton, accord };
  } catch (erreur) {
    if (erreur instanceof ErreurGoogle && erreur.code === "AUTORISATION_PERDUE") {
      await marquerPerdu(accord);
      throw new ErreurAccesAds("ACCORD_PERDU", ACCORD_PERDU);
    }
    throw new ErreurAccesAds("PASSAGER", "Google ne répond pas pour l'instant. Réessaie dans quelques minutes.");
  }
}

/** Lit quelque chose chez Google Ads. Un jeton d'accès refusé est redemandé une fois. */
export async function avecJetonAds<T>(lire: (jeton: string) => Promise<T>, requeteur: Requeteur = fetch): Promise<T> {
  const { jeton, accord } = await jetonAcces(requeteur);
  try {
    return await lire(jeton);
  } catch (erreur) {
    if (!(erreur instanceof ErreurAds) || erreur.code !== "ACCES_REFUSE") throw erreur;
    oublierJetonAds();
    const neuf = await jetonAcces(requeteur);
    try {
      return await lire(neuf.jeton);
    } catch (seconde) {
      if (!(seconde instanceof ErreurAds) || seconde.code !== "ACCES_REFUSE") throw seconde;
      await marquerPerdu(accord);
      throw new ErreurAccesAds("ACCORD_PERDU", ACCORD_PERDU);
    }
  }
}

/** Ce qu'il faut dire à l'équipe quand la lecture a échoué, en clair. */
export function messageAds(erreur: unknown): string {
  if (erreur instanceof ErreurAccesAds) return erreur.message;
  if (erreur instanceof ErreurAds) {
    switch (erreur.code) {
      case "NON_ACTIVEE":
        return "« Google Ads API » n'est pas activée dans le projet Google du Planner (docs/CONNEXION-GOOGLE-ADS.md, étape 1).";
      case "NIVEAU_TEST":
        return "Le projet Google du Planner n'a que l'accès « Test » : il faut demander l'accès « Explorer » (docs/CONNEXION-GOOGLE-ADS.md, étape 2).";
      case "SANS_DROIT":
        return "Le compte Google relié ne peut pas lire ce compte Google Ads : il n'y a plus accès, ou le compte est fermé.";
      case "QUOTA":
        return "La limite de lectures de Google Ads est atteinte. Les chiffres reviendront tout seuls, au plus tard dans 24 heures.";
      case "REFUS":
        return `Google Ads a refusé la demande${erreur.motif ? ` (${erreur.motif})` : ""}.`;
      default:
        return "Google Ads ne répond pas pour l'instant. Réessaie dans quelques minutes.";
    }
  }
  console.error("[google-ads]", erreur);
  return "Les chiffres Google Ads n'ont pas pu être lus. Réessaie dans quelques minutes.";
}

// ───────────────────────── Parcours d'accord ─────────────────────────

const SchemaEtat = z.object({
  /** Marque de ce parcours : le retour de Google est le même que pour YouTube et Search Console. */
  s: z.literal("ads"),
  /** Personne qui a lancé la liaison. */
  u: z.string().min(1),
  /** Témoin : le même que dans le cookie du navigateur. */
  n: z.string().min(20),
  /** Fin de validité (millisecondes). */
  e: z.number(),
});

function lireEtat(etat: string | null | undefined): z.infer<typeof SchemaEtat> | null {
  if (!etat) return null;
  try {
    const lu = SchemaEtat.safeParse(JSON.parse(dechiffrer(etat)));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

/** Vrai si ce retour de Google a été lancé pour Google Ads. */
export function estRetourAds(etat: string | null | undefined): boolean {
  return lireEtat(etat) !== null;
}

export async function preparerAccordAds(acteur: Acteur, maintenant: Date = new Date()): Promise<{ adresse: string; temoin: string }> {
  exigerAdmin(acteur);
  const config = configGoogle();
  if (!config) throw new ErreurMetier("La connexion Google n'est pas encore réglée sur ce Planner : il manque l'identifiant Google.");
  const temoin = genererJeton();
  const etat = chiffrer(JSON.stringify({ s: "ads", u: acteur.id, n: temoin, e: maintenant.getTime() + DUREE_AUTORISATION_MS }));
  return { adresse: adresseAutorisation(config, etat, PORTEES_ADS), temoin };
}

export interface RetourGoogleAds {
  code: string | null;
  etat: string | null;
  /** Valeur du cookie posé au départ. */
  temoin: string | null;
  erreur: string | null;
}

/**
 * Termine l'accord au retour de Google. Les comptes sont lus tout de suite : un
 * projet mal réglé (service non activé, accès « Test ») se voit ici, pas plus
 * tard. L'accord est gardé quand même, pour ne pas avoir à le redonner.
 */
export async function terminerAccordAds(
  acteur: Acteur,
  retour: RetourGoogleAds,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<{ comptes: number; probleme: string | null }> {
  exigerAdmin(acteur);
  if (retour.erreur) {
    throw new ErreurMetier(
      retour.erreur === "access_denied"
        ? "Tu as refusé l'accord sur l'écran de Google : Google Ads n'est pas relié."
        : `Google n'a pas donné l'accord. ${RECOMMENCE}`,
    );
  }
  const config = configGoogle();
  if (!config) throw new ErreurMetier("La connexion Google n'est pas réglée sur ce Planner.");
  const etat = lireEtat(retour.etat);
  if (!retour.code || !etat || !retour.temoin || retour.temoin !== etat.n || etat.u !== acteur.id) {
    throw new ErreurMetier(`Ce retour de Google ne correspond pas à une demande lancée depuis ce navigateur. ${RECOMMENCE}`);
  }
  if (etat.e < maintenant.getTime()) {
    throw new ErreurMetier(`L'écran de Google est resté ouvert trop longtemps (plus de dix minutes). ${RECOMMENCE}`);
  }

  let jetons: Awaited<ReturnType<typeof echangerCode>>;
  try {
    jetons = await echangerCode(config, retour.code, requeteur);
  } catch (erreur) {
    throw new ErreurMetier(
      erreur instanceof ErreurGoogle && erreur.code === "PASSAGER"
        ? `Google ne répond pas pour l'instant. ${RECOMMENCE}`
        : `Google a refusé de finir la liaison. ${RECOMMENCE}`,
    );
  }
  if (!jetons.jetonRenouvellement) throw new ErreurMetier(`Google n'a pas donné d'accord durable. ${RECOMMENCE}`);
  if (!PORTEES_ADS.every((portee) => jetons.portees.includes(portee))) {
    throw new ErreurMetier(`Sur l'écran de Google, l'autorisation Google Ads doit rester cochée. ${RECOMMENCE}`);
  }

  await garderAccord({ jeton: jetons.jetonRenouvellement, connecteLe: maintenant.toISOString() }, acteur.id);
  oublierJetonAds();
  await audit("google_ads.accord_donne", { userId: acteur.id, entite: "Reglage", entiteId: CLE_ACCORD });
  try {
    return { comptes: (await comptesAds(jetons.jetonAcces, requeteur)).length, probleme: null };
  } catch (erreur) {
    return { comptes: 0, probleme: messageAds(erreur) };
  }
}

// ───────────────────────── Compte publicitaire d'un client ─────────────────────────

const SchemaCompte = z.object({
  compteId: z.string().regex(/^\d{3,20}$/),
  administrateurId: z.string().regex(/^\d{3,20}$/).nullable(),
  nom: z.string().min(1),
});
export type CompteRelie = z.infer<typeof SchemaCompte>;

/** Les comptes publicitaires reliés, par client. L'appelant borne lui-même les clients à ceux que l'acteur voit. */
export async function comptesRelies(marqueIds: readonly string[]): Promise<Map<string, CompteRelie>> {
  const map = new Map<string, CompteRelie>();
  if (marqueIds.length === 0) return map;
  const lignes = await prisma.reglage.findMany({
    where: { cle: { in: marqueIds.map((id) => `${PREFIXE_COMPTE}${id}`) } },
    select: { cle: true, valeur: true },
  });
  for (const ligne of lignes) {
    try {
      const lu = SchemaCompte.safeParse(JSON.parse(ligne.valeur));
      if (lu.success) map.set(ligne.cle.slice(PREFIXE_COMPTE.length), lu.data);
    } catch {
      // ligne illisible : le client est vu comme non relié
    }
  }
  return map;
}

/** Les comptes publicitaires que l'agence peut relier. */
export async function listerComptesAds(acteur: Acteur, requeteur: Requeteur = fetch): Promise<CompteAds[]> {
  exigerAdmin(acteur);
  try {
    return await avecJetonAds((jeton) => comptesAds(jeton, requeteur), requeteur);
  } catch (erreur) {
    throw new ErreurMetier(messageAds(erreur));
  }
}

/** Relie un client à son compte publicitaire. Le compte est relu chez Google : le navigateur n'envoie qu'un numéro. */
export async function relierCompteAds(
  acteur: Acteur,
  marqueId: string,
  compteId: string,
  requeteur: Requeteur = fetch,
): Promise<CompteRelie> {
  exigerAdmin(acteur);
  await exigerAccesMarque(acteur, marqueId, "ecriture");
  const trouve = (await listerComptesAds(acteur, requeteur)).find((c) => c.compteId === compteId);
  if (!trouve) throw new ErreurMetier("Ce compte Google Ads n'est plus dans la liste. Rouvre la fenêtre et choisis-le à nouveau.");
  const compte: CompteRelie = { compteId: trouve.compteId, administrateurId: trouve.administrateurId, nom: trouve.nom };
  const cle = `${PREFIXE_COMPTE}${marqueId}`;
  const valeur = JSON.stringify(compte);
  await prisma.reglage.upsert({
    where: { cle },
    create: { cle, valeur, majParId: acteur.id },
    update: { valeur, majParId: acteur.id },
  });
  await audit("marque.google_ads_relie", {
    userId: acteur.id,
    entite: "Marque",
    entiteId: marqueId,
    metadata: { compteId, nom: compte.nom },
  });
  return compte;
}

/** Le client n'est plus relié à Google Ads. Rien ne change chez Google. */
export async function delierCompteAds(acteur: Acteur, marqueId: string): Promise<void> {
  exigerAdmin(acteur);
  await exigerAccesMarque(acteur, marqueId, "ecriture");
  await prisma.reglage.deleteMany({ where: { cle: `${PREFIXE_COMPTE}${marqueId}` } });
  await audit("marque.google_ads_delie", { userId: acteur.id, entite: "Marque", entiteId: marqueId });
}
