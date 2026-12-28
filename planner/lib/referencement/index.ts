/**
 * Travail du référencement d'un site, tous les 15 jours (contrat, section 82).
 *
 *   analyser      lit les pages publiques, les croise avec les recherches Google
 *                 et avec le référencement voulu (section 64), vérifie ce qui a
 *                 été appliqué et garde les chiffres du mois
 *   proposer      l'agent (ou l'équipe) propose des améliorations précises
 *   decider       une personne valide ou refuse ; validée, elle part sur le site
 *   annuler       remet l'ancien texte
 *
 * Une ligne de `Reglage` par site : `referencement:<canalId>`. Rien ne s'écrit
 * sur un site sans connexion testée (WordPress, ou Netlify : section 83), sans page connue de la dernière
 * analyse, ni sur ce qui est cité dans « À ne pas toucher ».
 */
import { randomBytes } from "node:crypto";

import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { etatAnalytics, visitesDuSite, type EtatAnalytics, type Visites } from "@planner/lib/analytics";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier, messageErreur } from "@planner/lib/erreurs";
import { noterActionAuto } from "@planner/lib/fait";
import { hebergementsDesSites } from "@planner/lib/hebergement";
import { ErreurNetlify, type AccesNetlify } from "@planner/lib/netlify/api";
import { accesNetlify, cleAgencePrete, etatNetlify, noterClePerdue } from "@planner/lib/netlify/connexion";
import { estAdmin, estEquipe, exigerAccesMarque, whereMarques, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import { lirePlanSite } from "@planner/lib/plan-site";
import { REFERENCEMENT_VIDE, type Referencement } from "@planner/lib/plan-site/regles";
import { etatRecherche } from "@planner/lib/recherche/connexion";
import { chargerRechercheDuSite, messageLectureRecherche, type RechercheDuSite } from "@planner/lib/recherche/lecture";
import { motsEntiers, placesDe } from "@planner/lib/referencement/fragment";
import { appliquerSurNetlify, remettreSurNetlify } from "@planner/lib/referencement/netlify";
import { comparable, lirePage, memeAdresse, type PageLue } from "@planner/lib/referencement/page";
import { controlerPage, creerPage, lireModele, pagesDuMois, piedPret, retirerPage } from "@planner/lib/referencement/pages";
import {
  constater,
  correspond,
  enAttente,
  LIBELLE_AMELIORATION,
  memeAmelioration,
  memeEndroit,
  memesChiffres,
  MODIFS_MAX,
  MODIFS_PAR_ENVOI,
  motsClesVises,
  nomDeLaPage,
  pageProtegee,
  pagesImportantes,
  PAGES_MAX,
  PASSAGE_JOURS,
  PERIODE_JOURS,
  phraseFaite,
  recherchesACapter,
  REFERENCEMENT_ETEINT,
  REPRISE_JOURS,
  SchemaAmelioration,
  SchemaEtatReferencement,
  suivreMots,
  AGENT_ABSENT_JOURS,
  PAGES_PAR_MOIS,
  type Amelioration,
  type Analyse,
  type EtatReferencement,
  type ModifSite,
  type PageSuivie,
  type Retour,
} from "@planner/lib/referencement/regles";
import { lirePublique, pagesDuPlan, parGroupes, type LireAdresse } from "@planner/lib/referencement/site";
import { appliquerSurWordpress, champsOuverts, remettreSurWordpress } from "@planner/lib/referencement/wordpress";
import { clePageSpeedPrete } from "@planner/lib/referencement/vitesse";
import { lireConfigSite } from "@planner/lib/site/config";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import { periodeChoisie, periodeComparee, type Periode } from "@planner/lib/statistiques/criteres";
import { ErreurWordpress, transportReel, type AccesWordpress, type Transport } from "@planner/lib/wordpress/api";
import { noterAccesPerdu } from "@planner/lib/wordpress/connexion";

const PREFIXE = "referencement:";
export const cleReferencement = (canalId: string) => PREFIXE + canalId;
const JOUR = 86_400_000;
/** Temps laissé à une écriture sur le site avant qu'une autre puisse la reprendre. */
const BAIL = 5 * 60_000;
/** L'agent ne propose que sur une analyse fraîche. */
const ANALYSE_FRAICHE = 7 * JOUR;

export interface DependancesReferencement {
  lire?: LireAdresse;
  transport?: Transport;
  recherche?: (canalId: string, periode: Periode) => Promise<RechercheDuSite>;
  visites?: (site: string, accueil: string, jours: number, maintenant: Date) => Promise<Visites | null>;
  /** Pause entre deux regards sur une mise en ligne (tests). */
  attendre?: (ms: number) => Promise<void>;
}

/** Refus ou panne de l'endroit où vit le site. */
const refusDuSite = (erreur: unknown) => (erreur instanceof ErreurWordpress || erreur instanceof ErreurNetlify ? erreur : null);
async function noterRefus(erreur: unknown, canalId: string): Promise<void> {
  if (erreur instanceof ErreurWordpress && erreur.acces) await noterAccesPerdu(canalId);
  if (erreur instanceof ErreurNetlify && erreur.acces) await noterClePerdue();
}

// ───────────────────────── Rangement ─────────────────────────

function lireValeur(valeur: string | null | undefined): EtatReferencement {
  if (!valeur) return structuredClone(REFERENCEMENT_ETEINT);
  try {
    const lu = SchemaEtatReferencement.safeParse(JSON.parse(valeur));
    if (lu.success) return lu.data;
  } catch {
    // illisible : signalé juste dessous
  }
  throw new ErreurMetier("Le suivi du référencement de ce site n'est pas lisible : préviens l'administrateur.");
}

export async function lireEtat(canalId: string): Promise<EtatReferencement> {
  return lireValeur((await prisma.reglage.findUnique({ where: { cle: cleReferencement(canalId) }, select: { valeur: true } }))?.valeur);
}

export async function changer<T>(canalId: string, suite: (avant: EtatReferencement) => { etat: EtatReferencement; rendu: T }, majParId: string | null = null): Promise<T> {
  const cle = cleReferencement(canalId);
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const r = suite(lireValeur((await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } }))?.valeur));
    const modifs = [...r.etat.modifs];
    while (modifs.length > MODIFS_MAX) {
      const i = modifs.findIndex((m) => !enAttente(m));
      modifs.splice(i < 0 ? 0 : i, 1);
    }
    const valeur = JSON.stringify(SchemaEtatReferencement.parse({ ...r.etat, modifs }));
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId }, update: { valeur, majParId } });
    return r.rendu;
  });
}

export interface Site {
  membre: ActeurUtilisateur;
  id: string;
  marqueId: string;
  marque: string;
  libelle: string;
  adresse: string;
  acces: AccesWordpress | null;
  netlify: AccesNetlify | null;
  configChiffree: string | null;
}

const SELECTION = { id: true, marqueId: true, reseau: true, libelle: true, urlPublique: true, actif: true, configChiffree: true, marque: { select: { nom: true, archive: true } } } as const;

export async function siteDe(acteur: Acteur, canalId: string, niveau: "lecture" | "ecriture"): Promise<Site> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Le référencement du site est réservé à l'équipe.");
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: SELECTION });
  if (!canal || canal.reseau !== "SITE_WEB") throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, niveau);
  if (niveau === "ecriture" && canal.marque.archive) throw new ErreurMetier("Ce client est archivé.");
  const acces = accesDe(canal.configChiffree);
  return {
    membre: acteur as ActeurUtilisateur,
    id: canal.id,
    marqueId: canal.marqueId,
    marque: canal.marque.nom,
    libelle: canal.libelle,
    adresse: canal.urlPublique ?? "",
    acces,
    netlify: acces ? null : await accesNetlify(canal.configChiffree),
    configChiffree: canal.configChiffree,
  };
}

function accesDe(configChiffree: string | null): AccesWordpress | null {
  const w = lireConfigSite(configChiffree).wordpress;
  return w && !w.aRefaire ? { origine: w.origine, utilisateur: w.utilisateur, cle: w.cle } : null;
}

export const estRelie = (s: Pick<Site, "acces" | "netlify">) => s.acces !== null || s.netlify !== null;

export const voulu = async (acteur: Acteur, marqueId: string): Promise<Referencement> => (await lirePlanSite(acteur, marqueId))?.referencement ?? REFERENCEMENT_VIDE;

// ───────────────────────── Écran ─────────────────────────

export interface ModifVue extends ModifSite {
  libelle: string;
  page: string;
  /** Position du mot-clé à la dernière analyse, si elle est plus récente que la modification. */
  maintenant: number | null;
}

export interface ReferencementVue {
  canalId: string;
  libelle: string;
  adresse: string;
  /** Connexion testée (WordPress ou Netlify) : sans elle, rien ne s'applique sur le site. */
  relie: boolean;
  /** Où une page se modifie : sert à dire à l'équipe quel bouton utiliser. */
  chez: "WordPress" | "Netlify";
  statistiques: boolean;
  motsCles: number;
  actif: boolean;
  mode: EtatReferencement["mode"];
  revueLe: string | null;
  analyse: Analyse | null;
  historique: EtatReferencement["historique"];
  modifs: ModifVue[];
  agentLe: string | null;
  carnet: EtatReferencement["carnet"];
  indexation: EtatReferencement["indexation"];
  vitesse: EtatReferencement["vitesse"];
  /** Clé PageSpeed de l'agence : donnée, à donner par cette personne, ou par un administrateur. */
  clePageSpeed: "prete" | "a_donner" | "attendue";
  analytics: EtatAnalytics;
  /** Le lien pour relier Analytics ne se montre qu'à un administrateur. */
  peutRelierAnalytics: boolean;
}

export function vueModif(m: ModifSite, e: EtatReferencement): ModifVue {
  const suivi = m.motCle && e.analyse && m.appliqueLe && e.analyse.le > m.appliqueLe ? e.analyse.mots.find((x) => x.mot === m.motCle) : null;
  return { ...m, libelle: LIBELLE_AMELIORATION[m.changement.type], page: nomDeLaPage(m.changement.adresse, e.analyse?.pages), maintenant: suivi?.position ?? null };
}

async function etatDuSite(canalId: string, configChiffree: string | null): Promise<Pick<ReferencementVue, "relie" | "chez">> {
  if (accesDe(configChiffree)) return { relie: true, chez: "WordPress" };
  if (await accesNetlify(configChiffree)) return { relie: true, chez: "Netlify" };
  const plateforme = (await hebergementsDesSites([canalId])).get(canalId)?.plateforme;
  return { relie: false, chez: plateforme === "netlify" || lireConfigSite(configChiffree).netlify ? "Netlify" : "WordPress" };
}

export async function referencementDuClient(acteur: Acteur, marqueId: string): Promise<ReferencementVue[]> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Le référencement du site est réservé à l'équipe.");
  await exigerAccesMarque(acteur, marqueId, "lecture");
  const canaux = await prisma.canal.findMany({ where: { marqueId, reseau: "SITE_WEB", actif: true }, select: SELECTION, orderBy: [{ ordre: "asc" }, { createdAt: "asc" }] });
  if (canaux.length === 0) return [];
  const mots = motsClesVises((await voulu(acteur, marqueId)).motsCles).length;
  const clePageSpeed = (await clePageSpeedPrete()) ? "prete" : estAdmin(acteur) ? "a_donner" : "attendue";
  const analytics = await etatAnalytics();
  return Promise.all(
    canaux.map(async (c) => {
      const e = await lireEtat(c.id);
      return {
        canalId: c.id,
        libelle: c.libelle,
        adresse: c.urlPublique ?? "",
        ...(await etatDuSite(c.id, c.configChiffree)),
        statistiques: etatRecherche(c.configChiffree).etat === "RELIE",
        motsCles: mots,
        actif: e.actif,
        mode: e.mode,
        revueLe: e.revueLe,
        analyse: e.analyse,
        historique: e.historique,
        modifs: [...e.modifs].reverse().slice(0, 80).map((m) => vueModif(m, e)),
        agentLe: e.agentLe,
        carnet: e.carnet,
        indexation: e.indexation,
        vitesse: e.vitesse,
        clePageSpeed,
        analytics,
        peutRelierAnalytics: estAdmin(acteur),
      };
    }),
  );
}

export async function reglerReferencement(acteur: Acteur, canalId: string, reglage: { actif: boolean; mode: EtatReferencement["mode"] }): Promise<void> {
  const site = await siteDe(acteur, canalId, "ecriture");
  if (reglage.actif && motsClesVises((await voulu(acteur, site.marqueId)).motsCles).length === 0) {
    throw new ErreurMetier("Remplis d'abord les mots-clés visés, dans « Référencement et blog » : sans eux, le travail n'aurait pas de but.");
  }
  await changer(canalId, (e) => ({ etat: { ...e, ...reglage }, rendu: null }), site.membre.id);
  await audit("referencement.regle", { userId: site.membre.id, entite: "Canal", entiteId: canalId, metadata: reglage });
}

// ───────────────────────── Analyse ─────────────────────────

function presente(m: ModifSite, page: PageLue): boolean {
  const c = m.changement;
  if (c.type === "titre_google") return comparable(page.titre) === comparable(c.texte);
  if (c.type === "nouvelle_page") return comparable(page.titre) === comparable(c.titre);
  if (c.type === "description_google") return comparable(page.description) === comparable(c.texte);
  if (c.type === "texte") return comparable(page.texte.replace(/\n/g, " ")).includes(comparable(c.apres));
  if (c.type === "lien_interne") return page.liens.some((l) => memeAdresse(l.vers) === memeAdresse(c.vers));
  return false;
}

async function lireRecherche(site: Site, maintenant: Date, deps: DependancesReferencement) {
  if (etatRecherche(site.configChiffree).etat !== "RELIE") return { actuel: null, avant: null, erreur: "Search Console n'est pas relié à ce site : les positions dans Google ne sont pas connues." };
  const choix = { jours: PERIODE_JOURS, comparer: "precedente" } as const;
  const periode = periodeChoisie(choix, cleDuJour(maintenant));
  const comparee = periodeComparee(choix, periode);
  const charger = deps.recherche ?? chargerRechercheDuSite;
  try {
    const [actuel, avant] = await Promise.all([charger(site.id, periode), comparee ? charger(site.id, comparee) : null]);
    return { actuel, avant, erreur: null };
  } catch (erreur) {
    return { actuel: null, avant: null, erreur: messageLectureRecherche(erreur) };
  }
}

async function lireVisites(site: Site, accueil: string, maintenant: Date, deps: DependancesReferencement): Promise<Analyse["visites"]> {
  try {
    const v = await (deps.visites ?? visitesDuSite)(site.adresse, accueil, PERIODE_JOURS, maintenant);
    return v && { jours: v.jours, sources: v.sources, arrivees: v.arrivees, erreur: null };
  } catch (erreur) {
    return { jours: PERIODE_JOURS, sources: [], arrivees: [], erreur: messageErreur(erreur) };
  }
}

const totaux = (r: RechercheDuSite | null) => (r ? { clics: r.totaux.clics, impressions: r.totaux.impressions, position: r.totaux.position } : null);

/** Lit tout le site et range l'analyse. Ne change rien sur le site. */
export async function analyserSite(acteur: Acteur, canalId: string, maintenant: Date = new Date(), deps: DependancesReferencement = {}): Promise<Analyse> {
  const lire = deps.lire ?? lirePublique;
  const site = await siteDe(acteur, canalId, "ecriture");
  let origine: string;
  try {
    origine = new URL(site.adresse).origin;
  } catch {
    throw new ErreurMetier("Ce site n'a pas d'adresse : ajoute-la dans le canal, puis recommence.");
  }
  const ref = await voulu(acteur, site.marqueId);
  const accueil = await lire(`${origine}/`);
  if (accueil.statut !== 200) throw new ErreurMetier("Le site n'a pas répondu : l'analyse n'a pas été faite. Réessaie dans un moment.");

  const [recherche, plan, visites] = await Promise.all([lireRecherche(site, maintenant, deps), pagesDuPlan(origine, lire), lireVisites(site, accueil.corps, maintenant, deps)]);
  const importantes = pagesImportantes(ref.pages, site.adresse);
  const clesImportantes = new Set(importantes.map(memeAdresse));
  const hote = memeAdresse(origine);
  const parImpressions = [...(recherche.actuel?.pages ?? [])].sort((a, b) => b.impressions - a.impressions).map((p) => p.cle);
  const choisies = new Map<string, string>();
  // L'accueil et les pages importantes, puis celles que Google montre, puis le reste du plan du site.
  const traduite = (a: string) => (/^[a-z]{2}(-[a-z]{2})?$/i.test(new URL(a).pathname.split("/")[1] ?? "") ? 1 : 0);
  const reste = [...plan].sort((a, b) => traduite(a) - traduite(b));
  for (const a of [`${origine}/`, ...importantes, ...parImpressions.slice(0, 20), ...reste]) {
    const cle = memeAdresse(a);
    if (choisies.size >= PAGES_MAX) break;
    if ((cle === hote || cle.startsWith(`${hote}/`)) && !choisies.has(cle) && !pageProtegee(a)) choisies.set(cle, a.split(/[?#]/)[0]);
  }

  const lues = await parGroupes([...choisies.values()], 5, async (adresse) => {
    const r = memeAdresse(adresse) === hote ? accueil : await lire(adresse);
    return { adresse, statut: r.statut, renvoi: memeAdresse(r.arrivee) === memeAdresse(adresse) ? null : r.arrivee, page: lirePage(r.corps, r.arrivee) };
  });
  const liensRecus = new Map<string, number>();
  for (const l of lues) if (l.statut === 200 && !l.renvoi) for (const lien of l.page.liens) liensRecus.set(memeAdresse(lien.vers), (liensRecus.get(memeAdresse(lien.vers)) ?? 0) + 1);

  const parPage = new Map<string, { clics: number; impressions: number; poids: number; somme: number }>();
  for (const l of recherche.actuel?.pages ?? []) {
    const cle = memeAdresse(l.cle);
    const p = parPage.get(cle) ?? { clics: 0, impressions: 0, poids: 0, somme: 0 };
    p.clics += l.clics;
    p.impressions += l.impressions;
    if (l.position !== null) {
      p.poids += l.impressions;
      p.somme += l.position * l.impressions;
    }
    parPage.set(cle, p);
  }
  const pages: PageSuivie[] = lues.map(({ adresse, statut, renvoi, page }) => {
    const cle = memeAdresse(adresse);
    const chiffres = parPage.get(cle);
    return {
      adresse,
      importante: clesImportantes.has(cle),
      statut,
      renvoi,
      titre: page.titre,
      description: page.description,
      h1: page.h1.slice(0, 5),
      mots: page.mots,
      noindex: page.noindex,
      canonique: page.canonique,
      imagesSansTexte: page.imagesSansTexte,
      liensRecus: liensRecus.get(cle) ?? 0,
      type: page.wordpress?.type ?? null,
      id: page.wordpress?.id ?? null,
      clics: recherche.actuel ? (chiffres?.clics ?? 0) : null,
      impressions: recherche.actuel ? (chiffres?.impressions ?? 0) : null,
      position: chiffres?.poids ? Math.round((chiffres.somme / chiffres.poids) * 10) / 10 : null,
    };
  });
  const mots = recherche.actuel ? suivreMots(motsClesVises(ref.motsCles), recherche.actuel.requetes, recherche.avant?.requetes ?? null) : [];

  let champs: Analyse["champs"] = null;
  if (site.acces) {
    try {
      champs = await champsOuverts(site.acces, deps.transport ?? transportReel);
    } catch (erreur) {
      if (erreur instanceof ErreurWordpress && erreur.acces) await noterAccesPerdu(site.id);
    }
  }
  const analyse: Analyse = { le: maintenant.toISOString(), pages, mots, totaux: totaux(recherche.actuel), avant: totaux(recherche.avant), erreurRecherche: recherche.erreur, constats: constater(pages, mots), champs, opportunites: recherche.actuel ? recherchesACapter(recherche.actuel.requetes, motsClesVises(ref.motsCles), site.marque) : [], visites };

  await changer(
    canalId,
    (e) => {
      const mois = cleDuJour(maintenant).slice(0, 7);
      const ligne = { mois, totaux: analyse.totaux, mots: mots.map(({ mot, position, impressions, clics }) => ({ mot, position, impressions, clics })) };
      return {
        etat: {
          ...e,
          analyse,
          historique: recherche.actuel ? [...e.historique.filter((h) => h.mois !== mois), ligne].slice(-36) : e.historique,
          // Ce qui n'était pas encore visible sur la page (cache du site) est revérifié ici.
          modifs: e.modifs.map((m) => {
            if (m.statut !== "a_verifier" || m.changement.type === "a_la_main") return m;
            const lue = lues.find((l) => memeAdresse(l.adresse) === memeAdresse(m.changement.adresse ?? ""));
            return lue && presente(m, lue.page) ? { ...m, statut: "appliquee" as const, message: null } : m;
          }),
        },
        rendu: null,
      };
    },
    site.membre.id,
  );
  await audit("referencement.analyse", { userId: site.membre.id, entite: "Canal", entiteId: canalId, metadata: { pages: pages.length } });
  return analyse;
}

// ───────────────────────── Propositions ─────────────────────────

const SchemaSaisie = z.array(z.object({ changement: z.unknown(), motCle: z.string().trim().max(120).nullish(), pourquoi: z.string().trim().max(400).nullish() })).max(MODIFS_PAR_ENVOI, `${MODIFS_PAR_ENVOI} améliorations au plus à la fois.`);

function valider<T>(schema: z.ZodType<T>, saisie: unknown): T {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  return lu.data;
}

/** La page visée, connue de la dernière analyse et ouverte aux modifications. */
export function pageVisee(adresse: string, e: EtatReferencement, ref: Referencement): PageSuivie {
  if (!e.analyse) throw new ErreurMetier("Analyse d'abord le site.");
  const page = e.analyse.pages.find((p) => memeAdresse(p.adresse) === memeAdresse(adresse));
  if (!page || page.statut !== 200 || page.renvoi) throw new ErreurMetier("Cette page n'est pas dans la dernière analyse du site.");
  if (pageProtegee(page.adresse)) throw new ErreurMetier("Cette page ne se modifie pas (panier, paiement, compte ou texte légal).");
  if (pagesImportantes(ref.aNePasToucher, page.adresse).some((a) => memeAdresse(a) === memeAdresse(adresse))) throw new ErreurMetier("Cette page est dans « À ne pas toucher ».");
  return page;
}

/** Un geste que les outils savent faire ne se rend pas à une personne (Arthur, 28.12.2026). */
export function faisableSeul(texte: string, e: EtatReferencement): boolean {
  const dit = comparable(texte);
  if (/^(poser|ajouter|mettre|placer|inserer|creer|faire) (un|le|des|les|\d+|deux|trois) liens?\b/.test(dit)) return true;
  return e.modifs.some(({ statut, changement: x }) => {
    if (statut !== "echec" || x.type === "a_la_main" || x.type === "nouvelle_page") return false;
    return dit.includes(comparable(x.type === "lien_interne" ? x.phrase : x.type === "texte" ? x.apres : x.texte));
  });
}

export async function controler(site: Site, c: Amelioration, e: EtatReferencement, ref: Referencement, parAgent: boolean, maintenant: Date, deps: DependancesReferencement): Promise<string | null> {
  const lire = deps.lire ?? lirePublique;
  if (e.modifs.some((m) => enAttente(m) && memeAmelioration(m.changement, c))) throw new ErreurMetier("La même modification attend déjà.");
  if (c.type === "a_la_main") {
    if (parAgent && e.modifs.some((m) => m.statut === "refusee" && memeAmelioration(m.changement, c))) throw new ErreurMetier("Déjà refusé par l'équipe.");
    if (parAgent && faisableSeul(c.texte, e)) {
      throw new ErreurMetier("Un lien, une phrase, un titre ou une description Google se propose avec sa propre sorte (`lien_interne`, `texte`, `titre_google`, `description_google`), jamais à la main. Si le site a refusé ces mots, choisis-en d'autres dans la page.");
    }
    return null;
  }
  if (c.type === "nouvelle_page") {
    // Copier la mise en page d'un modèle ne le change pas : seul un modèle illisible est refusé.
    await controlerPage(site, c, e, pageVisee(c.modele, e, REFERENCEMENT_VIDE), motsClesVises(ref.motsCles), maintenant, { ...deps, lire });
    return null;
  }
  const page = pageVisee(c.adresse, e, ref);
  if (parAgent) {
    const texteDe = (x: Amelioration) => (x.type === "titre_google" || x.type === "description_google" ? comparable(x.texte) : x.type === "texte" ? comparable(x.apres) : "");
    for (const m of e.modifs) {
      if (!memeEndroit(c, m.changement)) continue;
      if (m.statut === "refusee" && texteDe(m.changement) === texteDe(c)) throw new ErreurMetier("Déjà refusé par l'équipe : propose autre chose, ou rien.");
      if (["appliquee", "faite_main"].includes(m.statut) && m.appliqueLe && maintenant.getTime() - Date.parse(m.appliqueLe) < REPRISE_JOURS * JOUR) {
        throw new ErreurMetier("Changé il y a moins d'un mois : laisse à Google le temps de le lire avant d'y revenir.");
      }
      // Jamais une modification qui en défait une autre (règle d'Arthur, 24.12.2026).
      if (["appliquee", "faite_main"].includes(m.statut)) {
        const ancien = m.changement.type === "texte" ? m.changement.avant : m.actuel;
        if (ancien && texteDe(c) === comparable(ancien)) throw new ErreurMetier("C'est l'ancien texte, déjà remplacé : une modification ne défait pas la précédente.");
        const position = vueModif(m, e).maintenant;
        const depart = m.mesure?.position ?? null;
        if (position !== null && (depart === null || position <= depart - 1)) throw new ErreurMetier("Ce changement a fait gagner des places dans Google : n'y touche pas, travaille à un autre endroit.");
      }
    }
  }
  if (c.type === "titre_google" || c.type === "description_google") {
    const actuel = c.type === "titre_google" ? page.titre : page.description;
    if (comparable(actuel) === comparable(c.texte)) throw new ErreurMetier("C'est déjà le texte en ligne.");
    return actuel || null;
  }
  const lue = await lire(page.adresse);
  if (lue.statut !== 200) throw new ErreurMetier("La page n'a pas répondu : réessaie dans un moment.");
  const contenu = lirePage(lue.corps, lue.arrivee);
  if (c.type === "texte") {
    if (!contenu.texte.split("\n").some((bloc) => comparable(bloc).includes(comparable(c.avant)))) throw new ErreurMetier("Le texte actuel ne se trouve pas tel quel dans la page : recopie-le exactement.");
    if (!memesChiffres(c.avant, c.apres)) throw new ErreurMetier("Les prix, dimensions, quantités et autres nombres doivent rester exactement les mêmes.");
    if (comparable(c.avant) === comparable(c.apres)) throw new ErreurMetier("Le texte proposé est le même.");
    return null;
  }
  const cible = pageVisee(c.vers, e, REFERENCEMENT_VIDE);
  if (memeAdresse(cible.adresse) === memeAdresse(page.adresse)) throw new ErreurMetier("Une page ne fait pas de lien vers elle-même.");
  if (cible.noindex) throw new ErreurMetier("La page visée par le lien est cachée à Google.");
  if (contenu.liens.some((l) => memeAdresse(l.vers) === memeAdresse(c.vers))) throw new ErreurMetier("La page fait déjà ce lien.");
  if (!placesDe(contenu.texte, c.phrase).some((p) => motsEntiers(contenu.texte, p))) throw new ErreurMetier("Les mots à relier ne se trouvent pas tels quels dans la page.");
  return null;
}

/** L'agent peut-il faire partir ce changement seul ? Réglage de l'équipe, connexion testée, champ ouvert. */
export function partSeule(c: Amelioration, e: EtatReferencement, site: Site): boolean {
  return e.actif && e.mode === "auto" && applicable(c, e, site);
}

/** Les outils savent-ils écrire ce changement sur ce site ? */
export function applicable(c: Amelioration, e: EtatReferencement, site: Site): boolean {
  if (!estRelie(site) || c.type === "a_la_main") return false;
  if (site.netlify) return true;
  if (c.type === "nouvelle_page") return e.analyse?.champs?.pages === true;
  if (c.type === "texte" || c.type === "lien_interne") return true;
  const type = e.analyse?.pages.find((p) => memeAdresse(p.adresse) === memeAdresse(c.adresse))?.type;
  return Boolean(type && e.analyse?.champs?.[type]);
}

export interface RenduPropositions {
  proposees: ModifVue[];
  /** Celles qui n'ont pas été gardées, avec la raison. */
  refusees: { rang: number; raison: string }[];
}

export async function proposerAmeliorations(
  acteur: Acteur,
  canalId: string,
  saisie: unknown,
  options: { parAgent?: boolean; maintenant?: Date } & DependancesReferencement = {},
): Promise<RenduPropositions> {
  const maintenant = options.maintenant ?? new Date();
  const parAgent = options.parAgent ?? false;
  const site = await siteDe(acteur, canalId, "ecriture");
  const lignes = valider(SchemaSaisie, saisie);
  const e = await lireEtat(canalId);
  if (parAgent && !e.actif) throw new ErreurMetier("Le travail de référencement n'est pas allumé pour ce site.");
  if (parAgent && (!e.analyse || maintenant.getTime() - Date.parse(e.analyse.le) > ANALYSE_FRAICHE)) throw new ErreurMetier("L'analyse de ce site est trop ancienne : lance analyser_site d'abord.");
  const ref = await voulu(acteur, site.marqueId);

  const gardees: ModifSite[] = [];
  const refusees: RenduPropositions["refusees"] = [];
  const quand = maintenant.toISOString();
  for (const [rang, l] of lignes.entries()) {
    try {
      const c = valider(SchemaAmelioration, l.changement);
      const actuel = await controler(site, c, { ...e, modifs: [...e.modifs, ...gardees] }, ref, parAgent, maintenant, options);
      const mot = l.motCle ? (e.analyse?.mots.find((m) => comparable(m.mot) === comparable(l.motCle!)) ?? e.analyse?.mots.find((m) => correspond(m.mot, l.motCle!)) ?? null) : null;
      const seule = parAgent && partSeule(c, e, site);
      const decidee = !parAgent || seule;
      gardees.push({
        id: randomBytes(6).toString("hex"),
        changement: c,
        actuel,
        motCle: mot?.mot ?? l.motCle ?? null,
        mesure: mot ? { position: mot.position, impressions: mot.impressions, clics: mot.clics } : null,
        pourquoi: l.pourquoi || null,
        auteur: parAgent ? "l'agent" : site.membre.nom,
        statut: decidee ? "validee" : "a_valider",
        creeLe: quand,
        decideLe: decidee ? quand : null,
        decidePar: decidee ? (seule ? "réglage automatique" : site.membre.nom) : null,
        prisLe: null,
        appliqueLe: null,
        message: null,
        retour: null,
      });
    } catch (erreur) {
      if (!(erreur instanceof ErreurMetier)) throw erreur;
      refusees.push({ rang: rang + 1, raison: erreur.message });
    }
  }
  if (!parAgent && refusees.length) throw new ErreurMetier(refusees[0].raison);

  await changer(
    canalId,
    (avant) => ({
      etat: { ...avant, modifs: [...avant.modifs, ...gardees], revueLe: parAgent && (lignes.length === 0 || gardees.length > 0) ? quand : avant.revueLe },
      rendu: null,
    }),
    site.membre.id,
  );
  await audit("referencement.propose", { userId: site.membre.id, entite: "Canal", entiteId: canalId, metadata: { nombre: gardees.length, parAgent } });
  // Une par une : le site du client n'est jamais bousculé.
  for (const m of gardees) if (m.statut === "validee" && m.changement.type !== "a_la_main" && estRelie(site)) await appliquer(site, m.id, maintenant, options);
  const apres = await lireEtat(canalId);
  return { proposees: apres.modifs.filter((m) => gardees.some((g) => g.id === m.id)).map((m) => vueModif(m, apres)), refusees };
}

// ───────────────────────── Décision et application ─────────────────────────

export function trouver(e: EtatReferencement, id: string): ModifSite {
  const m = e.modifs.find((x) => x.id === id);
  if (!m) throw new ErreurMetier("Cette modification n'existe plus.");
  return m;
}

export const remplacer = (e: EtatReferencement, apres: ModifSite): EtatReferencement => ({ ...e, modifs: e.modifs.map((x) => (x.id === apres.id ? apres : x)) });
const prise = (m: ModifSite, maintenant: Date) => m.prisLe !== null && maintenant.getTime() - Date.parse(m.prisLe) < BAIL;

const noter = (canalId: string, id: string, changement: Partial<ModifSite>, majParId: string) =>
  changer(
    canalId,
    (e) => {
      const apres = { ...trouver(e, id), prisLe: null, ...changement };
      return { etat: remplacer(e, apres), rendu: apres };
    },
    majParId,
  );

async function appliquerSurLeSite(site: Site, page: PageSuivie | null, c: Exclude<Amelioration, { type: "a_la_main" }>, deps: DependancesReferencement): Promise<Retour> {
  if (c.type === "nouvelle_page") {
    if (!page) throw new ErreurMetier("La page modèle n'est plus dans l'analyse du site.");
    return creerPage(site, c, page, { ...deps, lire: deps.lire ?? lirePublique });
  }
  if (site.netlify) return appliquerSurNetlify(site.netlify, c, deps);
  if (!site.acces) throw new ErreurMetier("Le site n'est pas connecté : relie-le dans l'onglet « Canaux », ou fais ce changement à la main.");
  if (!page?.type || !page.id) throw new ErreurMetier("Cette page n'est pas reconnue comme une page WordPress : à faire à la main.");
  return appliquerSurWordpress(site.acces, { type: page.type, id: page.id }, c, deps.transport ?? transportReel);
}

/** Netlify remplace le site entier à chaque mise en ligne : une seule à la fois, les autres attendent leur tour. */
async function attendreSonTour(canalId: string, id: string, maintenant: Date, deps: DependancesReferencement): Promise<void> {
  const attendre = deps.attendre ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; i < 40; i++) {
    if (!(await lireEtat(canalId)).modifs.some((m) => m.id !== id && prise(m, maintenant))) return;
    await attendre(2_000);
  }
}

/** Écrit une modification validée sur le site, puis regarde la page publique. */
export async function appliquer(site: Site, id: string, maintenant: Date, deps: DependancesReferencement): Promise<void> {
  const quand = maintenant.toISOString();
  if (site.netlify) await attendreSonTour(site.id, id, maintenant, deps);
  const { modif, page } = await changer(
    site.id,
    (e) => {
      const m = trouver(e, id);
      if (!["validee", "echec"].includes(m.statut) || prise(m, maintenant)) throw new ErreurMetier("Cette modification est déjà faite, ou en cours.");
      const cherchee = m.changement.type === "nouvelle_page" ? m.changement.modele : (m.changement.adresse ?? "");
      const visee = e.analyse?.pages.find((p) => memeAdresse(p.adresse) === memeAdresse(cherchee)) ?? null;
      return { etat: remplacer(e, { ...m, statut: "validee", prisLe: quand, message: null }), rendu: { modif: m, page: visee } };
    },
    site.membre.id,
  );
  const c = modif.changement;
  if (c.type === "a_la_main") return void (await noter(site.id, id, {}, site.membre.id));
  try {
    const retour = await appliquerSurLeSite(site, page, c, deps);
    const provisoire: ModifSite = { ...modif, retour };
    // Un « ? » différent à chaque fois évite l'ancienne copie de la page.
    const vue = await (deps.lire ?? lirePublique)(`${c.adresse}?myc=${maintenant.getTime().toString(36)}`);
    const visible = vue.statut === 200 && presente(provisoire, lirePage(vue.corps, c.adresse));
    // Une page créée vit sur le site : ses textes n'ont plus à être gardés ici.
    const changement: Amelioration = c.type === "nouvelle_page" ? { ...c, textes: [] } : c;
    await noter(site.id, id, { changement, statut: visible ? "appliquee" : "a_verifier", appliqueLe: quand, retour, message: visible ? null : "Enregistrée sur le site, pas encore visible sur la page (copie gardée en mémoire par le site). La prochaine analyse le vérifiera." }, site.membre.id);
    await noterActionAuto(site.marqueId, "referencement", phraseFaite(c, c.type === "nouvelle_page" ? c.nom : nomDeLaPage(c.adresse, page ? [page] : [])), maintenant);
    await audit("referencement.applique", { userId: site.membre.id, entite: "Canal", entiteId: site.id, metadata: { type: c.type, adresse: c.adresse } });
  } catch (erreur) {
    const refus = refusDuSite(erreur);
    await noterRefus(erreur, site.id);
    if (!(erreur instanceof ErreurMetier)) console.error("[référencement]", erreur);
    // Une panne ou une clé à refaire laisse la modification prête à repartir.
    await noter(site.id, id, { statut: refus?.passagere || refus?.acces || !estRelie(site) ? "validee" : "echec", message: messageErreur(erreur) }, site.membre.id);
  }
}

export async function deciderAmelioration(
  acteur: Acteur,
  canalId: string,
  id: string,
  decision: "valider" | "refuser",
  correction?: unknown,
  maintenant: Date = new Date(),
  deps: DependancesReferencement = {},
): Promise<ModifVue> {
  const site = await siteDe(acteur, canalId, "ecriture");
  const corrige = correction === undefined ? null : valider(SchemaAmelioration, correction);
  await changer(
    canalId,
    (e) => {
      const m = trouver(e, id);
      if (!["a_valider", "validee", "echec"].includes(m.statut) || prise(m, maintenant)) throw new ErreurMetier("Cette modification ne se décide plus : elle est faite, ou en cours.");
      if (corrige && !memeAmelioration(corrige, m.changement)) throw new ErreurMetier("Une correction garde la même page et la même sorte de modification.");
      if (corrige?.type === "texte" && !memesChiffres(corrige.avant, corrige.apres)) throw new ErreurMetier("Les prix, dimensions, quantités et autres nombres doivent rester exactement les mêmes.");
      const apres: ModifSite = { ...m, changement: corrige ?? m.changement, statut: decision === "valider" ? "validee" : "refusee", decideLe: maintenant.toISOString(), decidePar: site.membre.nom, message: null, prisLe: null };
      return { etat: remplacer(e, apres), rendu: null };
    },
    site.membre.id,
  );
  await audit(decision === "valider" ? "referencement.valide" : "referencement.refuse", { userId: site.membre.id, entite: "Canal", entiteId: canalId });
  if (decision === "valider") await appliquer(site, id, maintenant, deps);
  const e = await lireEtat(canalId);
  return vueModif(trouver(e, id), e);
}

/** « C'est fait » : une personne l'a changé elle-même sur le site. */
export async function marquerAmeliorationFaite(acteur: Acteur, canalId: string, id: string, maintenant: Date = new Date()): Promise<void> {
  const site = await siteDe(acteur, canalId, "ecriture");
  const quand = maintenant.toISOString();
  const m = await changer(
    canalId,
    (e) => {
      const avant = trouver(e, id);
      if (!["a_valider", "validee", "echec"].includes(avant.statut) || prise(avant, maintenant)) throw new ErreurMetier("Cette modification ne se marque pas comme faite.");
      const apres: ModifSite = { ...avant, statut: "faite_main", appliqueLe: quand, decideLe: avant.decideLe ?? quand, decidePar: avant.decidePar ?? site.membre.nom, message: null };
      return { etat: remplacer(e, apres), rendu: { apres, pages: e.analyse?.pages ?? [] } };
    },
    site.membre.id,
  );
  await noterActionAuto(site.marqueId, "referencement", phraseFaite(m.apres.changement, nomDeLaPage(m.apres.changement.adresse, m.pages)), maintenant);
  await audit("referencement.fait_main", { userId: site.membre.id, entite: "Canal", entiteId: canalId });
}

/** « Remettre l'ancien texte ». */
export async function annulerAmelioration(acteur: Acteur, canalId: string, id: string, maintenant: Date = new Date(), deps: DependancesReferencement = {}): Promise<void> {
  const site = await siteDe(acteur, canalId, "ecriture");
  if (!estRelie(site)) throw new ErreurMetier("Le site n'est plus connecté : remets l'ancien texte à la main.");
  if (site.netlify) await attendreSonTour(canalId, id, maintenant, deps);
  const { m, page } = await changer(
    canalId,
    (e) => {
      const avant = trouver(e, id);
      if (!["appliquee", "a_verifier"].includes(avant.statut) || !avant.retour || prise(avant, maintenant)) throw new ErreurMetier("Cette modification ne s'annule pas.");
      const visee = e.analyse?.pages.find((p) => memeAdresse(p.adresse) === memeAdresse(avant.changement.adresse ?? "")) ?? null;
      return { etat: remplacer(e, { ...avant, prisLe: maintenant.toISOString() }), rendu: { m: avant, page: visee } };
    },
    site.membre.id,
  );
  try {
    if (m.retour?.ou === "page") await retirerPage(site, m.retour, { ...deps, lire: deps.lire ?? lirePublique });
    else if (!page || !m.retour) throw new ErreurMetier("Cette page n'est plus dans la dernière analyse : relance l'analyse, puis recommence.");
    else if (site.netlify) await remettreSurNetlify(site.netlify, page.adresse, m.retour, deps);
    else if (site.acces && page.type && page.id) await remettreSurWordpress(site.acces, { type: page.type, id: page.id }, page.adresse, m.retour, deps.transport ?? transportReel);
    else throw new ErreurMetier("Cette page n'est plus reconnue comme une page WordPress : remets l'ancien texte à la main.");
  } catch (erreur) {
    await noterRefus(erreur, site.id);
    await noter(canalId, id, {}, site.membre.id);
    throw erreur;
  }
  await noter(canalId, id, { statut: "annulee", decidePar: site.membre.nom, message: null }, site.membre.id);
  await audit("referencement.annule", { userId: site.membre.id, entite: "Canal", entiteId: canalId });
}

// ───────────────────────── Agent ─────────────────────────

/** Les clients suivis par leur propre agent, qui a donné signe de vie récemment. */
export async function agentsPresents(marqueIds: readonly string[], maintenant: Date = new Date()): Promise<Set<string>> {
  const canaux = await prisma.canal.findMany({ where: { marqueId: { in: [...marqueIds] }, reseau: "SITE_WEB", actif: true }, select: { id: true, marqueId: true } });
  const etats = await etatsLisibles(canaux.map((c) => c.id));
  return new Set(canaux.filter((c) => present(etats.get(c.id), maintenant)).map((c) => c.marqueId));
}

/** L'équipe laisse-t-elle l'agent travailler seul pour ce client ? */
export async function agentAutonome(marqueId: string): Promise<boolean> {
  const canaux = await prisma.canal.findMany({ where: { marqueId, reseau: "SITE_WEB", actif: true }, select: { id: true } });
  return [...(await etatsLisibles(canaux.map((c) => c.id))).values()].some((e) => e.actif && e.mode === "auto");
}

const present = (e: EtatReferencement | undefined, maintenant: Date) => Boolean(e?.actif && e.agentLe && maintenant.getTime() - Date.parse(e.agentLe) < AGENT_ABSENT_JOURS * JOUR);

async function etatsLisibles(canalIds: readonly string[]): Promise<Map<string, EtatReferencement>> {
  const lignes = await prisma.reglage.findMany({ where: { cle: { in: canalIds.map(cleReferencement) } }, select: { cle: true, valeur: true } });
  return new Map(
    lignes.flatMap((l) => {
      try {
        return [[l.cle.slice(PREFIXE.length), lireValeur(l.valeur)] as const];
      } catch {
        return [];
      }
    }),
  );
}

/** Les sites allumés, pas repris depuis deux semaines, que leur propre agent ne suit pas déjà. */
export async function sitesAAmeliorer(acteur: Acteur, maintenant: Date = new Date()) {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  const canaux = await prisma.canal.findMany({
    where: { reseau: "SITE_WEB", actif: true, marque: { AND: [whereMarques(acteur, maintenant), { archive: false }] } },
    select: { id: true, marqueId: true, urlPublique: true, configChiffree: true, marque: { select: { nom: true } } },
  });
  const lignes = await prisma.reglage.findMany({ where: { cle: { in: canaux.map((c) => cleReferencement(c.id)) } }, select: { cle: true, valeur: true } });
  const etats = new Map(lignes.map((l) => [l.cle.slice(PREFIXE.length), l.valeur]));
  const clePrete = await cleAgencePrete();
  return canaux
    .flatMap((c) => {
      let e: EtatReferencement;
      try {
        e = lireValeur(etats.get(c.id));
      } catch {
        return [];
      }
      const du = !e.revueLe || maintenant.getTime() - Date.parse(e.revueLe) >= PASSAGE_JOURS * JOUR;
      return e.actif && du && !present(e, maintenant) ? [{ canalId: c.id, marqueId: c.marqueId, client: c.marque.nom, site: c.urlPublique, revueLe: e.revueLe, siteConnecte: accesDe(c.configChiffree) !== null || etatNetlify(c.configChiffree, clePrete).etat === "RELIE", aValider: e.modifs.filter((m) => m.statut === "a_valider").length }] : [];
    })
    .sort((a, b) => (a.revueLe ?? "").localeCompare(b.revueLe ?? ""));
}

/** Tout ce que l'agent doit savoir avant de proposer. */
export async function sitePourAgent(acteur: Acteur, canalId: string) {
  const site = await siteDe(acteur, canalId, "lecture");
  const e = await lireEtat(canalId);
  return {
    canalId,
    marqueId: site.marqueId,
    client: site.marque,
    site: site.adresse,
    travailMensuel: e.actif,
    siteConnecte: estRelie(site),
    partentSeules: e.actif && e.mode === "auto" && estRelie(site),
    referencementVoulu: await voulu(acteur, site.marqueId),
    analyse: e.analyse,
    moisPrecedents: e.historique.slice(-6),
    indexation: e.indexation,
    vitesse: e.vitesse,
    notesDeVitesse: e.vitesses.slice(-6),
    modifications: [...e.modifs]
      .reverse()
      .slice(0, 40)
      .map((m) => vueModif(m, e))
      .map((m) => ({ statut: m.statut, page: m.changement.adresse, changement: m.changement, motCle: m.motCle, positionAvant: m.mesure?.position ?? null, positionMaintenant: m.maintenant, pourquoi: m.pourquoi, creeLe: m.creeLe, appliqueLe: m.appliqueLe, message: m.message })),
  };
}

/** Les textes numérotés d'une page qui peut servir de modèle à une nouvelle page. */
export async function lireModelePourAgent(acteur: Acteur, canalId: string, adresse: string, deps: DependancesReferencement = {}) {
  const site = await siteDe(acteur, canalId, "lecture");
  const e = await lireEtat(canalId);
  const page = pageVisee(adresse, e, REFERENCEMENT_VIDE);
  const outils = { ...deps, lire: deps.lire ?? lirePublique };
  const [textes, empechement] = await Promise.all([lireModele(site, page, outils), piedPret(site, outils)]);
  return { modele: page.adresse, piedDePage: empechement ?? "prêt", pagesRestantesCeMois: Math.max(0, PAGES_PAR_MOIS - pagesDuMois(e, new Date())), textes };
}

/** Le texte exact d'une page du site, pour écrire juste. */
export async function lirePagePourAgent(acteur: Acteur, canalId: string, adresse: string, lire: LireAdresse = lirePublique) {
  const site = await siteDe(acteur, canalId, "lecture");
  if (memeAdresse(adresse).split("/")[0] !== memeAdresse(site.adresse).split("/")[0]) throw new ErreurMetier("Cette adresse n'est pas sur le site de ce client.");
  const r = await lire(adresse);
  if (r.statut !== 200) throw new ErreurMetier("Cette page n'a pas répondu.");
  const p = lirePage(r.corps, r.arrivee);
  return { adresse: r.arrivee, titreGoogle: p.titre, descriptionGoogle: p.description, h1: p.h1, h2: p.h2, texte: p.texte.slice(0, 12_000), liens: p.liens, imagesSansTexte: p.imagesSansTexte, noindex: p.noindex };
}
