/**
 * Liaison d'un canal « site web » à sa propriété Google Search Console
 * (contrat, section 23).
 *
 * La personne donne son accord sur l'écran de Google, en lecture seule. Le
 * Planner cherche alors, parmi les sites que ce compte Google suit dans Search
 * Console, celui qui porte le même nom de domaine que le canal, et range
 * l'accord, chiffré, dans le canal (lib/site/config.ts).
 *
 *   preparerAccordRecherche   adresse de l'écran d'accord + témoin anti-détournement
 *   estRetourRecherche        le retour de Google concerne-t-il Search Console ?
 *   terminerAccordRecherche   retour de Google : trouve la propriété, range l'accord
 *   delierRecherche           oublie l'accord (rien n'est gardé : les chiffres se lisent chez Google)
 *   jetonAccesRecherche       jeton d'accès d'une heure, pour la lecture
 *   etatRecherche             ce que montre la fiche du client
 *
 * L'accord n'est jamais retiré chez Google depuis ici : chez Google, retirer un
 * accord retire tous ceux que le même compte a donnés au Planner (ses autres
 * sites, ses chaînes YouTube). La personne peut le retirer elle-même dans son
 * compte Google (« Applications tierces »).
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { chiffrer, dechiffrer, genererJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import {
  adresseAutorisation,
  configGoogle,
  echangerCode,
  ErreurGoogle,
  PORTEES_RECHERCHE,
  renouvelerAcces,
  type Requeteur,
} from "@planner/lib/google/oauth";
import { avecSecondEssai } from "@planner/lib/google/second-essai";
import { estEquipe, exigerAccesMarque, type Acteur } from "@planner/lib/permissions";
import { domaineDe, ErreurRecherche, proprietes, proprieteDuSite } from "@planner/lib/recherche/api";
import { lireConfigSite, modifierConfigSite, type AccordRecherche } from "@planner/lib/site/config";

/** L'écran d'accord doit être terminé dans ce délai. */
const DUREE_AUTORISATION_MS = 10 * 60_000;

export const MESSAGE_ACCORD_PERDU =
  "L'accord Google de ce site n'est plus valable (retiré dans le compte Google, ou expiré). Ouvre la fiche du client et clique sur « Relier à Search Console ».";

function exigerEquipe(acteur: Acteur): asserts acteur is Extract<Acteur, { type: "utilisateur" }> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Cette action est réservée à l'équipe.");
}

// ───────────────────────── État pour la fiche du client ─────────────────────────

export type EtatRecherche =
  /** Les chiffres de recherche du site se lisent chez Google, à l'ouverture de l'écran. */
  | "RELIE"
  /** Relié, mais Google demande de redonner l'accord. */
  | "A_REFAIRE"
  | "NON_RELIE";

export interface RechercheDuCanal {
  etat: EtatRecherche;
  /** Propriété Search Console, en clair : « exemple.ch » ou « https://www.exemple.ch/ ». */
  propriete: string | null;
}

/** Nom lisible d'une propriété : le domaine seul pour une propriété « domaine ». */
export function nomPropriete(propriete: string): string {
  return propriete.startsWith("sc-domain:") ? propriete.slice("sc-domain:".length) : propriete;
}

export function etatRecherche(configChiffree: string | null | undefined): RechercheDuCanal {
  const accord = lireConfigSite(configChiffree).recherche;
  if (!accord) return { etat: "NON_RELIE", propriete: null };
  return { etat: accord.aRefaire ? "A_REFAIRE" : "RELIE", propriete: nomPropriete(accord.propriete) };
}

// ───────────────────────── Jeton d'accès ─────────────────────────

export type CodeAccesRecherche = "GOOGLE_NON_REGLE" | "SANS_ACCORD" | "ACCORD_PERDU" | "REGLAGE_REFUSE" | "PASSAGER";

export class ErreurAccesRecherche extends Error {
  readonly code: CodeAccesRecherche;

  constructor(code: CodeAccesRecherche, message: string) {
    super(message);
    this.name = "ErreurAccesRecherche";
    this.code = code;
  }
}

/** Jetons d'accès gardés en mémoire jusqu'à cinq minutes avant leur fin (ils durent une heure). */
const jetonsEnMemoire = new Map<string, { jeton: string; expire: number }>();

export function oublierJetonsRecherche(canalId?: string): void {
  if (canalId) jetonsEnMemoire.delete(canalId);
  else jetonsEnMemoire.clear();
}

/** Note dans le canal que l'accord est à redonner. */
export async function marquerAccordPerdu(canalId: string): Promise<void> {
  oublierJetonsRecherche(canalId);
  await modifierConfigSite(canalId, (config) =>
    config.recherche ? { ...config, recherche: { ...config.recherche, aRefaire: true } } : config,
  );
}

/**
 * Un jeton d'accès valable pour lire le Search Console du site. Lève
 * `ErreurAccesRecherche` ; si l'accord est perdu, le canal le note au passage.
 */
export async function jetonAccesRecherche(
  canalId: string,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<{ jeton: string; accord: AccordRecherche }> {
  const config = configGoogle();
  if (!config) {
    throw new ErreurAccesRecherche("GOOGLE_NON_REGLE", "La connexion Google n'est pas réglée sur ce Planner (identifiant Google absent).");
  }
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: { reseau: true, configChiffree: true } });
  const accord = canal?.reseau === "SITE_WEB" ? lireConfigSite(canal.configChiffree).recherche : undefined;
  if (!accord) {
    throw new ErreurAccesRecherche("SANS_ACCORD", "Ce site n'est pas relié à Search Console. Ouvre la fiche du client et clique sur « Relier à Search Console ».");
  }
  if (accord.aRefaire) throw new ErreurAccesRecherche("ACCORD_PERDU", MESSAGE_ACCORD_PERDU);

  const garde = jetonsEnMemoire.get(canalId);
  if (garde && garde.expire > maintenant.getTime()) return { jeton: garde.jeton, accord };
  try {
    const { jetonAcces, dureeSecondes } = await renouvelerAcces(config, accord.jeton, avecSecondEssai(requeteur));
    jetonsEnMemoire.set(canalId, { jeton: jetonAcces, expire: maintenant.getTime() + Math.max(60, dureeSecondes - 300) * 1000 });
    return { jeton: jetonAcces, accord };
  } catch (erreur) {
    if (erreur instanceof ErreurGoogle && erreur.code === "AUTORISATION_PERDUE") {
      await marquerAccordPerdu(canalId);
      throw new ErreurAccesRecherche("ACCORD_PERDU", MESSAGE_ACCORD_PERDU);
    }
    if (erreur instanceof ErreurGoogle && erreur.code === "REFUS") {
      throw new ErreurAccesRecherche(
        "REGLAGE_REFUSE",
        "Google refuse l'identifiant de l'application du Planner. Vérifie GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans les réglages du serveur.",
      );
    }
    throw new ErreurAccesRecherche("PASSAGER", "Google ne répond pas pour l'instant.");
  }
}

// ───────────────────────── Accord ─────────────────────────

const SchemaEtat = z.object({
  /** Marque de ce parcours : le retour de Google est le même que pour YouTube. */
  s: z.literal("recherche"),
  /** Canal « site web » à relier. */
  c: z.string().min(1),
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

/** Vrai si ce retour de Google a été lancé pour Search Console (et non pour YouTube). */
export function estRetourRecherche(etat: string | null | undefined): boolean {
  return lireEtat(etat) !== null;
}

/** Le site que désigne un canal : son adresse, sinon celle du client, sinon son libellé. */
function siteDuCanal(canal: { urlPublique: string | null; libelle: string; marque: { siteWeb: string | null } }): string | null {
  for (const valeur of [canal.urlPublique, canal.marque.siteWeb, canal.libelle]) {
    if (domaineDe(valeur)) return valeur;
  }
  return null;
}

const SELECTION = {
  id: true,
  marqueId: true,
  reseau: true,
  libelle: true,
  urlPublique: true,
  configChiffree: true,
  marque: { select: { siteWeb: true } },
} as const;

/**
 * Prépare l'écran d'accord de Google pour un canal « site web » (équipe
 * seulement). Le `temoin` est à poser en cookie : il lie le retour de Google au
 * navigateur qui a lancé la demande.
 */
export async function preparerAccordRecherche(
  acteur: Acteur,
  canalId: string,
  maintenant: Date = new Date(),
): Promise<{ adresse: string; temoin: string }> {
  exigerEquipe(acteur);
  const config = configGoogle();
  if (!config) {
    throw new ErreurMetier(
      "La connexion Google n'est pas encore réglée sur ce Planner : il manque l'identifiant Google (voir docs/CONNEXION-SEARCH-CONSOLE.md).",
    );
  }
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: SELECTION });
  if (!canal || canal.reseau !== "SITE_WEB") throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  if (!siteDuCanal(canal)) {
    throw new ErreurMetier(
      `Le canal « ${canal.libelle} » n'a pas d'adresse de site. Ouvre le canal, remplis son adresse (par exemple https://exemple.ch), puis recommence.`,
    );
  }
  const temoin = genererJeton();
  const etat = chiffrer(
    JSON.stringify({ s: "recherche", c: canal.id, u: acteur.id, n: temoin, e: maintenant.getTime() + DUREE_AUTORISATION_MS }),
  );
  return { adresse: adresseAutorisation(config, etat, PORTEES_RECHERCHE), temoin };
}

export interface RetourGoogleRecherche {
  code: string | null;
  etat: string | null;
  /** Valeur du cookie posé au départ. */
  temoin: string | null;
  /** Erreur rendue par Google (ex. `access_denied`). */
  erreur: string | null;
}

const RECOMMENCE = "Recommence depuis la fiche du client.";

/**
 * Termine la liaison au retour de Google : vérifie que la demande vient bien de
 * ce navigateur et de cette personne, cherche la propriété Search Console du
 * site, puis range l'accord. Lève `ErreurMetier` avec un message à afficher.
 */
export async function terminerAccordRecherche(
  acteur: Acteur,
  retour: RetourGoogleRecherche,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<{ canalId: string; marqueId: string; libelle: string; propriete: string; autres: string[] }> {
  exigerEquipe(acteur);
  if (retour.erreur) {
    throw new ErreurMetier(
      retour.erreur === "access_denied"
        ? "Tu as refusé l'accord sur l'écran de Google : le site n'est pas relié à Search Console."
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

  const canal = await prisma.canal.findUnique({ where: { id: etat.c }, select: SELECTION });
  if (!canal || canal.reseau !== "SITE_WEB") throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  const site = siteDuCanal(canal);
  const domaine = domaineDe(site);
  if (!site || !domaine) throw new ErreurMetier(`Le canal « ${canal.libelle} » n'a pas d'adresse de site. ${RECOMMENCE}`);

  let jetons: Awaited<ReturnType<typeof echangerCode>>;
  try {
    jetons = await echangerCode(config, retour.code, requeteur);
  } catch (erreur) {
    if (erreur instanceof ErreurGoogle && erreur.code === "PASSAGER") {
      throw new ErreurMetier(`Google ne répond pas pour l'instant. ${RECOMMENCE}`);
    }
    throw new ErreurMetier(
      `Google a refusé de finir la liaison. Vérifie que l'identifiant et le secret du Planner sont bien ceux du projet Google, et que l'adresse de retour ${config.retour} y est déclarée.`,
    );
  }
  if (!jetons.jetonRenouvellement) {
    throw new ErreurMetier(`Google n'a pas donné d'accord durable. ${RECOMMENCE}`);
  }
  if (!PORTEES_RECHERCHE.every((portee) => jetons.portees.includes(portee))) {
    throw new ErreurMetier(
      `Sur l'écran de Google, l'autorisation « Afficher les données Search Console » doit rester cochée. ${RECOMMENCE}`,
    );
  }

  let liste: Awaited<ReturnType<typeof proprietes>>;
  try {
    liste = await proprietes(jetons.jetonAcces, requeteur);
  } catch (erreur) {
    throw new ErreurMetier(
      erreur instanceof ErreurRecherche && erreur.code === "REFUS"
        ? "Google a refusé de donner la liste des sites. Vérifie que « Google Search Console API » est activée dans le projet Google du Planner (docs/CONNEXION-SEARCH-CONSOLE.md, étape 1)."
        : `Google ne répond pas pour l'instant. ${RECOMMENCE}`,
    );
  }
  const propriete = proprieteDuSite(liste, site);
  if (!propriete) {
    const lisibles = liste.filter((p) => p.lisible).length;
    throw new ErreurMetier(
      lisibles === 0
        ? `Le compte Google choisi ne suit aucun site dans Search Console. Recommence avec le compte Google qui a accès à ${domaine}, ou ajoute d'abord ${domaine} dans Search Console.`
        : `Le compte Google choisi suit ${lisibles} site${lisibles > 1 ? "s" : ""} dans Search Console, mais pas ${domaine}. Rien n'a été enregistré. Recommence avec le compte qui a accès à ${domaine}, ou fais-toi ajouter comme utilisateur de ce site dans Search Console.`,
    );
  }

  const accord: AccordRecherche = {
    jeton: jetons.jetonRenouvellement,
    propriete: propriete.adresse,
    connecteLe: maintenant.toISOString(),
  };
  const ecrit = await modifierConfigSite(canal.id, (config) => ({ ...config, recherche: accord }));
  if (!ecrit) throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  oublierJetonsRecherche(canal.id);
  await audit("canal.recherche_reliee", {
    userId: acteur.id,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle, propriete: propriete.adresse },
  });
  // Le même accord sert aux autres sites que ce compte Google suit dans Search
  // Console : chaque site encore non relié (ou à refaire) dont le domaine
  // correspond à une propriété du compte est relié au passage. Un seul passage
  // par l'écran de Google pour tout le portefeuille.
  const autres = await relierAutresSites(acteur, canal.id, liste, jetons.jetonRenouvellement, maintenant);
  return {
    canalId: canal.id,
    marqueId: canal.marqueId,
    libelle: canal.libelle,
    propriete: nomPropriete(propriete.adresse),
    autres,
  };
}

async function relierAutresSites(
  acteur: Extract<Acteur, { type: "utilisateur" }>,
  dejaRelie: string,
  liste: Awaited<ReturnType<typeof proprietes>>,
  jetonRenouvellement: string,
  maintenant: Date,
): Promise<string[]> {
  const canaux = await prisma.canal.findMany({
    where: { reseau: "SITE_WEB", actif: true, id: { not: dejaRelie }, marque: { archive: false } },
    select: { ...SELECTION, marque: { select: { siteWeb: true, nom: true } } },
  });
  const relies: string[] = [];
  for (const autre of canaux) {
    if (etatRecherche(autre.configChiffree).etat === "RELIE") continue;
    const site = siteDuCanal(autre);
    const trouvee = site ? proprieteDuSite(liste, site) : null;
    if (!trouvee) continue;
    try {
      await exigerAccesMarque(acteur, autre.marqueId, "ecriture");
    } catch {
      continue;
    }
    const accord: AccordRecherche = { jeton: jetonRenouvellement, propriete: trouvee.adresse, connecteLe: maintenant.toISOString() };
    const ecrit = await modifierConfigSite(autre.id, (config) => ({ ...config, recherche: accord }));
    if (!ecrit) continue;
    oublierJetonsRecherche(autre.id);
    await audit("canal.recherche_reliee", {
      userId: acteur.id,
      entite: "Canal",
      entiteId: autre.id,
      metadata: { marqueId: autre.marqueId, libelle: autre.libelle, propriete: trouvee.adresse, parLot: true },
    });
    relies.push(autre.marque.nom);
  }
  return relies;
}

/** Oublie l'accord Search Console d'un site. Rien d'autre n'est à effacer : aucun chiffre n'est gardé. */
export async function delierRecherche(acteur: Acteur, canalId: string): Promise<void> {
  exigerEquipe(acteur);
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: { id: true, marqueId: true, reseau: true, libelle: true } });
  if (!canal || canal.reseau !== "SITE_WEB") throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  await modifierConfigSite(canalId, (config) => ({ ...config, recherche: undefined }));
  oublierJetonsRecherche(canalId);
  await audit("canal.recherche_deliee", {
    userId: acteur.id,
    entite: "Canal",
    entiteId: canalId,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle },
  });
}
