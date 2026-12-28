/**
 * L'agent de référencement propre à un client (contrat, section 88) : une seule
 * mission, ce client, son site, sa fiche Google et Bing. Il travaille seul dès
 * qu'une personne l'a allumé, et garde un carnet d'un passage à l'autre.
 *
 *   missionReferencement   ce qui est à faire aujourd'hui, et tout ce qu'il a déjà appris
 *   trancherEnAttente      les propositions qui attendaient, reprises par l'agent
 *   controlerIndexation    ce que Google garde ou refuse, page par page
 *   mesurerVitesse         les notes PageSpeed et ce que Google demande de corriger
 *   tenirCarnet            l'objectif, ce qui a marché, la suite
 */
import { envoyerAdresses, sitesVerifies } from "@planner/lib/bing/api";
import { cleBing } from "@planner/lib/bing/releve";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { fichesARevoir, trancherParAgent } from "@planner/lib/fiches-google/profil";
import { estEquipe, exigerAccesMarque, type Acteur } from "@planner/lib/permissions";
import { domaineDe, type InspectionPage } from "@planner/lib/recherche/api";
import { etatRecherche } from "@planner/lib/recherche/connexion";
import { inspecterPageDuSite, messageLectureRecherche } from "@planner/lib/recherche/lecture";
import { appliquer, applicable, changer, cleReferencement, controler, estRelie, lireEtat, remplacer, siteDe, trouver, voulu, vueModif, type DependancesReferencement, type Site } from "@planner/lib/referencement";
import { memeAdresse } from "@planner/lib/referencement/page";
import {
  CARNET_MAX,
  LIBELLE_INDEXATION,
  MENSUEL_JOURS,
  pageProtegee,
  PASSAGE_JOURS,
  type EtatIndexation,
  type EtatReferencement,
  type Indexation,
  type MesureVitesse,
  type PageIndexee,
  type Vitesse,
} from "@planner/lib/referencement/regles";
import { parGroupes } from "@planner/lib/referencement/site";
import { lireClePageSpeed, mesurerPage } from "@planner/lib/referencement/vitesse";
import { cleDuJour } from "@planner/lib/statistiques/calcul";

const JOUR = 86_400_000;
const du = (le: string | null | undefined, jours: number, maintenant: Date) => !le || maintenant.getTime() - Date.parse(le) >= jours * JOUR;

function exigerAllume(e: EtatReferencement): void {
  if (!e.actif) throw new ErreurMetier("L'agent de référencement n'est pas allumé pour ce site.");
}

// ───────────────────────── Mission ─────────────────────────

/** Dite à chaque passage : elle l'emporte sur la consigne écrite du robot, qui peut dater d'un autre réglage. */
const REGLE_AUTONOME = "Autonomie : ce que tu décides part sur le site et la fiche Google, l'équipe surveille.";
const REGLE_VALIDATION =
  "Cette règle remplace toute consigne contraire : tu proposes, une personne valide, puis la mise en ligne se fait toute seule. Propose normalement (site, pages, fiche Google) et n'annonce rien comme fait. `enAttente` ne contient que ce qui est déjà validé et n'est pas passé : `valider` le relance ; ne refuse rien. Si les mots d'un texte ou d'un lien n'existent plus dans la page, propose une autre version.";

/** Ce que l'agent d'un client a à faire aujourd'hui. `agentDuClient` : le robot dédié signale qu'il est là. */
export async function missionReferencement(acteur: Acteur, marqueId: string, options: { agentDuClient?: boolean; maintenant?: Date } = {}) {
  const maintenant = options.maintenant ?? new Date();
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  await exigerAccesMarque(acteur, marqueId, "ecriture");
  const canaux = await prisma.canal.findMany({ where: { marqueId, reseau: "SITE_WEB", actif: true }, select: { id: true }, orderBy: [{ ordre: "asc" }, { createdAt: "asc" }] });
  const sites = [];
  for (const { id } of canaux) {
    const site = await siteDe(acteur, id, "ecriture");
    const e = await lireEtat(id);
    if (!e.actif) continue;
    if (options.agentDuClient) await changer(id, (x) => ({ etat: { ...x, agentLe: maintenant.toISOString() }, rendu: null }), site.membre.id);
    const attente = e.modifs.filter((m) => m.auteur === "l'agent" && ["a_valider", "validee", "echec"].includes(m.statut) && m.changement.type !== "a_la_main");
    sites.push({
      canalId: id,
      client: site.marque,
      site: site.adresse,
      siteConnecte: estRelie(site),
      autonome: e.mode === "auto" && estRelie(site),
      regle: e.mode === "auto" ? REGLE_AUTONOME : REGLE_VALIDATION,
      aFaire: {
        ameliorerLeSite: du(e.revueLe, PASSAGE_JOURS, maintenant),
        controlerIndexation: etatRecherche(site.configChiffree).etat === "RELIE" && du(e.indexation?.le, MENSUEL_JOURS, maintenant),
        mesurerVitesse: (await lireClePageSpeed()) !== null && du(e.vitesse?.le, MENSUEL_JOURS, maintenant),
      },
      // Sans autonomie, il ne reste à l'agent que ce qu'une personne a déjà validé et qui n'est pas passé.
      enAttente: attente.filter((m) => e.mode === "auto" || m.statut !== "a_valider").map((m) => vueModif(m, e)).map((m) => ({ id: m.id, statut: m.statut, changement: m.changement, actuel: m.actuel, motCle: m.motCle, pourquoi: m.pourquoi, creeLe: m.creeLe, message: m.message })),
      aLaMain: e.modifs.filter((m) => m.changement.type === "a_la_main" && ["a_valider", "validee"].includes(m.statut)).map((m) => ({ statut: m.statut, changement: m.changement })),
      carnet: e.carnet,
      dernierPassage: e.revueLe,
    });
  }
  const { fiches } = await fichesARevoir(acteur, 5, maintenant, marqueId);
  return { marqueId, sites, fichesGoogleARevoir: sites.length ? fiches : [] };
}

/** L'objectif, ce qui a été appris et la suite : relu au passage suivant, remplacé en entier. */
export async function tenirCarnet(acteur: Acteur, canalId: string, texte: string, maintenant: Date = new Date()): Promise<void> {
  const site = await siteDe(acteur, canalId, "ecriture");
  const propre = texte.replace(/[—–]/g, "-").trim();
  if (propre.length < 40) throw new ErreurMetier("Le carnet doit dire l'objectif, ce qui a été appris et la suite.");
  if (propre.length > CARNET_MAX) throw new ErreurMetier(`Le carnet tient en ${CARNET_MAX} caractères : garde l'essentiel.`);
  await changer(
    canalId,
    (e) => {
      exigerAllume(e);
      return { etat: { ...e, carnet: { texte: propre, le: maintenant.toISOString() } }, rendu: null };
    },
    site.membre.id,
  );
}

// ───────────────────────── Ce qui attendait ─────────────────────────

export interface Tranche {
  id: string;
  decision: "valider" | "refuser";
}

/** L'agent reprend les propositions qui attendaient : il les applique, ou les écarte. */
export async function trancherEnAttente(acteur: Acteur, canalId: string, decisions: readonly Tranche[], maintenant: Date = new Date(), deps: DependancesReferencement = {}) {
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: { reseau: true } });
  const rendus: { id: string; statut: string; message: string | null }[] = [];
  const essayer = async (id: string, geste: () => Promise<{ statut: string; message: string | null }>) => {
    try {
      rendus.push({ id, ...(await geste()) });
    } catch (erreur) {
      if (!(erreur instanceof ErreurMetier)) throw erreur;
      rendus.push({ id, statut: "inchangee", message: erreur.message });
    }
  };
  if (canal?.reseau === "GBP") {
    for (const d of decisions) {
      await essayer(d.id, async () => {
        await trancherParAgent(acteur, canalId, d.id, d.decision, maintenant);
        return { statut: d.decision === "valider" ? "validee" : "refusee", message: null };
      });
    }
    return { rendus };
  }
  const site = await siteDe(acteur, canalId, "ecriture");
  const ref = await voulu(acteur, site.marqueId);
  for (const d of decisions) {
    await essayer(d.id, async () => {
      const e = await lireEtat(canalId);
      const m = trouver(e, d.id);
      if (m.auteur !== "l'agent" || !["a_valider", "validee", "echec"].includes(m.statut)) throw new ErreurMetier("Cette modification n'attend pas l'agent.");
      const relance = m.statut !== "a_valider" && d.decision === "valider";
      if (!e.actif || (e.mode !== "auto" && !relance)) throw new ErreurMetier("L'agent ne décide pas seul pour ce site.");
      if (d.decision === "valider") {
        if (!applicable(m.changement, e, site)) throw new ErreurMetier("Cette modification attend une personne.");
        // Le site a pu changer depuis la proposition : les mêmes contrôles qu'au premier jour.
        await controler(site, m.changement, { ...e, modifs: e.modifs.filter((x) => x.id !== m.id) }, ref, true, maintenant, deps);
      }
      await changer(
        canalId,
        (x) => {
          const avant = trouver(x, d.id);
          if (!["a_valider", "validee", "echec"].includes(avant.statut)) throw new ErreurMetier("Cette modification vient d'être décidée.");
          return { etat: remplacer(x, { ...avant, statut: d.decision === "valider" ? "validee" : "refusee", ...(relance ? {} : { decideLe: maintenant.toISOString(), decidePar: "réglage automatique" }), message: null }), rendu: null };
        },
        site.membre.id,
      );
      if (d.decision === "valider") await appliquer(site, d.id, maintenant, deps);
      const apres = trouver(await lireEtat(canalId), d.id);
      return { statut: apres.statut, message: apres.message };
    });
  }
  const ids = rendus.filter((r) => ["appliquee", "a_verifier"].includes(r.statut)).map((r) => r.id);
  const apres = await lireEtat(canalId);
  await prevenirBing(site, apres.modifs.filter((m) => ids.includes(m.id)).map((m) => m.changement.adresse));
  return { rendus };
}

/** Une mise en ligne qui suit la validation a eu tout son temps : au-delà, c'est une panne. */
const REPRISE_APRES = 30 * 60_000;

/**
 * Ce qui est validé finit en ligne (section 93) : la plus ancienne modification qu'une panne a
 * arrêtée repart seule. Une par passage. Rend son identifiant, ou null s'il n'y a rien à reprendre.
 */
export async function reprendreValidees(maintenant: Date = new Date(), deps: DependancesReferencement = {}): Promise<string | null> {
  const canaux = await prisma.canal.findMany({ where: { reseau: "SITE_WEB", actif: true, marque: { archive: false } }, select: { id: true } });
  const lignes = await prisma.reglage.findMany({ where: { cle: { in: canaux.map((c) => cleReferencement(c.id)) }, valeur: { contains: '"validee"' } }, orderBy: { updatedAt: "asc" }, select: { cle: true } });
  if (!lignes.length) return null;
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN", actif: true }, orderBy: { createdAt: "asc" }, select: { id: true, nom: true } });
  if (!admin) return null;
  for (const { id } of canaux.filter((c) => lignes.some((l) => l.cle === cleReferencement(c.id)))) {
    const e = await lireEtat(id);
    const site = await siteDe({ type: "utilisateur", id: admin.id, nom: admin.nom, role: "ADMIN", toutesLesMarques: true }, id, "ecriture");
    const ancienne = (le: string | null) => !le || maintenant.getTime() - Date.parse(le) >= REPRISE_APRES;
    const m = e.modifs.find((x) => x.statut === "validee" && ancienne(x.decideLe) && ancienne(x.prisLe) && applicable(x.changement, e, site));
    if (!m) continue;
    await appliquer(site, m.id, maintenant, deps);
    const apres = trouver(await lireEtat(id), m.id);
    if (["appliquee", "a_verifier"].includes(apres.statut)) await prevenirBing(site, [apres.changement.adresse]);
    return m.id;
  }
  return null;
}

/** Bing accepte qu'on lui signale les pages changées. Google n'a pas d'équivalent pour des pages ordinaires. */
export async function prevenirBing(site: Pick<Site, "adresse">, adresses: readonly (string | null)[], requeteur: typeof fetch = fetch): Promise<number> {
  const cle = cleBing();
  const liste = [...new Set(adresses.filter((a): a is string => a !== null))];
  if (!cle || liste.length === 0) return 0;
  try {
    const domaine = domaineDe(site.adresse);
    const connu = (await sitesVerifies(cle, requeteur)).find((s) => s.verifie && domaineDe(s.url) === domaine);
    if (!connu) return 0;
    await envoyerAdresses(cle, connu.url, liste, requeteur);
    return liste.length;
  } catch (erreur) {
    // Un confort : Bing repassera de toute façon. Le message ne contient jamais la clé.
    console.warn("[référencement] Bing n'a pas été prévenu :", erreur instanceof Error ? erreur.message : "panne");
    return 0;
  }
}

// ───────────────────────── Indexation ─────────────────────────

/** L'état d'une page, déduit de la réponse de Google. Fonction pure. */
export function etatIndexation(i: InspectionPage, adresse: string): EtatIndexation {
  if (i.verdict === "PASS") return "indexee";
  if (i.robots === "DISALLOWED" || i.indexation === "BLOCKED_BY_ROBOTS_TXT") return "bloquee";
  if (i.indexation === "BLOCKED_BY_META_TAG" || i.indexation === "BLOCKED_BY_HTTP_HEADER") return "cachee";
  if (i.recuperation && ["ACCESS_DENIED", "ACCESS_FORBIDDEN", "BLOCKED_4XX", "BLOCKED_ROBOTS_TXT"].includes(i.recuperation)) return "bloquee";
  if (i.recuperation && ["SOFT_404", "NOT_FOUND", "SERVER_ERROR", "REDIRECT_ERROR", "INVALID_URL", "INTERNAL_CRAWL_ERROR"].includes(i.recuperation)) return "introuvable";
  if (!i.exploreLe) return "inconnue";
  return i.canoniqueGoogle && memeAdresse(i.canoniqueGoogle) !== memeAdresse(adresse) ? "doublon" : "non_indexee";
}

/** Demande à Google l'état de chaque page de la dernière analyse. Ne change rien sur le site. */
export async function controlerIndexation(acteur: Acteur, canalId: string, maintenant: Date = new Date(), inspecter: (canalId: string, adresse: string) => Promise<InspectionPage> = inspecterPageDuSite) {
  const site = await siteDe(acteur, canalId, "ecriture");
  const e = await lireEtat(canalId);
  if (!e.analyse) throw new ErreurMetier("Analyse d'abord le site.");
  if (etatRecherche(site.configChiffree).etat !== "RELIE") throw new ErreurMetier("Search Console n'est pas relié à ce site.");
  const adresses = e.analyse.pages.filter((p) => p.statut === 200 && !p.renvoi && !pageProtegee(p.adresse)).map((p) => p.adresse);
  let refus: unknown = null;
  const lues = await parGroupes(adresses, 5, async (adresse): Promise<PageIndexee | null> => {
    if (refus) return null;
    try {
      const i = await inspecter(canalId, adresse);
      return { adresse, etat: etatIndexation(i, adresse), raison: i.couverture, exploreLe: i.exploreLe, canonique: i.canoniqueGoogle && memeAdresse(i.canoniqueGoogle) !== memeAdresse(adresse) ? i.canoniqueGoogle : null, dansPlan: i.plans > 0 };
    } catch (erreur) {
      refus = erreur;
      return null;
    }
  });
  const pages = lues.filter((p): p is PageIndexee => p !== null);
  if (pages.length === 0) throw new ErreurMetier(refus ? messageLectureRecherche(refus) : "Aucune page à contrôler.");
  const indexation: Indexation = { le: maintenant.toISOString(), pages };
  // Un contrôle coupé en route est rendu, mais il ne compte pas comme celui du mois.
  if (!refus) await changer(canalId, (x) => ({ etat: { ...x, indexation }, rendu: null }), site.membre.id);
  return {
    complet: !refus,
    message: refus ? messageLectureRecherche(refus) : null,
    controlees: pages.length,
    dansGoogle: pages.filter((p) => p.etat === "indexee").length,
    absentes: pages.filter((p) => p.etat !== "indexee").map((p) => ({ ...p, explication: LIBELLE_INDEXATION[p.etat] })),
  };
}

// ───────────────────────── Vitesse ─────────────────────────

const PAGES_MESUREES = 3;

/** Mesure l'accueil et les deux pages importantes les plus vues, sur mobile et sur ordinateur. */
export async function mesurerVitesse(acteur: Acteur, canalId: string, maintenant: Date = new Date(), mesurer: (adresse: string, appareil: MesureVitesse["appareil"]) => Promise<MesureVitesse> = parGoogle): Promise<Vitesse> {
  const site = await siteDe(acteur, canalId, "ecriture");
  const e = await lireEtat(canalId);
  if (!e.analyse) throw new ErreurMetier("Analyse d'abord le site.");
  const ouvertes = e.analyse.pages.filter((p) => p.statut === 200 && !p.renvoi && !p.noindex);
  const accueil = `${new URL(site.adresse).origin}/`;
  const autres = ouvertes.filter((p) => p.importante && memeAdresse(p.adresse) !== memeAdresse(accueil)).sort((a, b) => (b.impressions ?? 0) - (a.impressions ?? 0));
  const adresses = [accueil, ...autres.map((p) => p.adresse)].slice(0, PAGES_MESUREES);
  const mesures = await parGroupes(
    adresses.flatMap((adresse) => [{ adresse, appareil: "mobile" as const }, { adresse, appareil: "ordinateur" as const }]),
    3,
    ({ adresse, appareil }) => mesurer(adresse, appareil),
  );
  if (mesures.every((m) => m.erreur)) throw new ErreurMetier(mesures[0].erreur ?? "Google n'a pas pu mesurer le site.");
  const vitesse: Vitesse = { le: maintenant.toISOString(), mesures };
  const mois = cleDuJour(maintenant).slice(0, 7);
  const noteDe = (appareil: MesureVitesse["appareil"]) => mesures.find((m) => m.appareil === appareil && memeAdresse(m.adresse) === memeAdresse(accueil))?.performance ?? null;
  await changer(
    canalId,
    (x) => ({ etat: { ...x, vitesse, vitesses: [...x.vitesses.filter((v) => v.mois !== mois), { mois, mobile: noteDe("mobile"), ordinateur: noteDe("ordinateur") }].slice(-36) }, rendu: null }),
    site.membre.id,
  );
  return vitesse;
}

async function parGoogle(adresse: string, appareil: MesureVitesse["appareil"]): Promise<MesureVitesse> {
  const cle = await lireClePageSpeed();
  if (!cle) throw new ErreurMetier("La clé PageSpeed de l'agence n'est pas encore donnée : elle se colle dans « Référencement du site ».");
  return mesurerPage(cle, adresse, appareil);
}
