/**
 * Google Analytics (contrat, section 88), en lecture seule : ce que font les
 * visiteurs venus de la recherche, page par page. Il complète Search Console,
 * qui s'arrête au clic.
 *
 * Un seul accord pour toute l'agence, donné par un administrateur (`Reglage`
 * `analytics:accord`, chiffré), comme pour Google Ads. Le site d'un client se
 * reconnaît seul : au numéro de mesure écrit dans sa page d'accueil, sinon à son
 * nom de domaine. Services de Google : « Analytics Admin API » (la liste des
 * propriétés) et « Analytics Data API » (les chiffres).
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { chiffrer, dechiffrer, genererJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { adresseAutorisation, configGoogle, echangerCode, ErreurGoogle, PORTEES_ANALYTICS, renouvelerAcces, type Requeteur } from "@planner/lib/google/oauth";
import { avecSecondEssai } from "@planner/lib/google/second-essai";
import { estAdmin, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import { domaineDe } from "@planner/lib/recherche/api";

export const CLE_ANALYTICS = "analytics:accord";
const ADMIN = "https://analyticsadmin.googleapis.com/v1beta";
const DONNEES = "https://analyticsdata.googleapis.com/v1beta";
const DELAI_MS = 20_000;
const DUREE_AUTORISATION_MS = 10 * 60_000;
const RECOMMENCE = "Recommence depuis la fiche du client.";

const SchemaFlux = z.object({ propriete: z.string(), nom: z.string(), domaine: z.string().nullable(), mesure: z.string().nullable() });
export type FluxAnalytics = z.infer<typeof SchemaFlux>;
const SchemaAccord = z.object({ jeton: z.string().min(1), connecteLe: z.string(), aRefaire: z.boolean().optional(), flux: z.array(SchemaFlux), fluxLe: z.string().nullable() });
type Accord = z.infer<typeof SchemaAccord>;

export type EtatAnalytics = "RELIE" | "A_REFAIRE" | "NON_RELIE";

// ───────────────────────── Accord de l'agence ─────────────────────────

function exigerAdmin(acteur: Acteur): asserts acteur is ActeurUtilisateur {
  if (!estAdmin(acteur)) throw new ErreurAcces("interdit", "La liaison à Google Analytics est réservée aux administrateurs.");
}

async function lireAccord(): Promise<Accord | null> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_ANALYTICS }, select: { valeur: true } });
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
  await prisma.reglage.upsert({ where: { cle: CLE_ANALYTICS }, create: { cle: CLE_ANALYTICS, valeur, majParId: parId }, update: { valeur, ...(parId ? { majParId: parId } : {}) } });
}

/** Range une nouveauté, sauf si l'accord a été redonné entre-temps. */
async function garderSiInchange(accord: Accord): Promise<void> {
  if ((await lireAccord())?.connecteLe === accord.connecteLe) await garderAccord(accord);
}

export async function etatAnalytics(): Promise<EtatAnalytics> {
  const accord = await lireAccord();
  return !accord ? "NON_RELIE" : accord.aRefaire ? "A_REFAIRE" : "RELIE";
}

const SchemaEtat = z.object({ s: z.literal("analytics"), u: z.string().min(1), n: z.string().min(20), e: z.number() });
function lireEtat(etat: string | null | undefined): z.infer<typeof SchemaEtat> | null {
  if (!etat) return null;
  try {
    const lu = SchemaEtat.safeParse(JSON.parse(dechiffrer(etat)));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}
export const estRetourAnalytics = (etat: string | null | undefined) => lireEtat(etat) !== null;

export async function preparerAccordAnalytics(acteur: Acteur, maintenant: Date = new Date()): Promise<{ adresse: string; temoin: string }> {
  exigerAdmin(acteur);
  const config = configGoogle();
  if (!config) throw new ErreurMetier("La connexion Google n'est pas encore réglée sur ce Planner : il manque l'identifiant Google.");
  const temoin = genererJeton();
  const etat = chiffrer(JSON.stringify({ s: "analytics", u: acteur.id, n: temoin, e: maintenant.getTime() + DUREE_AUTORISATION_MS }));
  return { adresse: adresseAutorisation(config, etat, PORTEES_ANALYTICS), temoin };
}

/** Termine l'accord au retour de Google. Un service non activé se voit ici ; l'accord est gardé quand même. */
export async function terminerAccordAnalytics(
  acteur: Acteur,
  retour: { code: string | null; etat: string | null; temoin: string | null; erreur: string | null },
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<{ sites: number; probleme: string | null }> {
  exigerAdmin(acteur);
  if (retour.erreur) throw new ErreurMetier(retour.erreur === "access_denied" ? "Tu as refusé l'accord sur l'écran de Google : Google Analytics n'est pas relié." : `Google n'a pas donné l'accord. ${RECOMMENCE}`);
  const config = configGoogle();
  if (!config) throw new ErreurMetier("La connexion Google n'est pas réglée sur ce Planner.");
  const etat = lireEtat(retour.etat);
  if (!retour.code || !etat || !retour.temoin || retour.temoin !== etat.n || etat.u !== acteur.id) {
    throw new ErreurMetier(`Ce retour de Google ne correspond pas à une demande lancée depuis ce navigateur. ${RECOMMENCE}`);
  }
  if (etat.e < maintenant.getTime()) throw new ErreurMetier(`L'écran de Google est resté ouvert trop longtemps (plus de dix minutes). ${RECOMMENCE}`);
  let jetons: Awaited<ReturnType<typeof echangerCode>>;
  try {
    jetons = await echangerCode(config, retour.code, requeteur);
  } catch (erreur) {
    throw new ErreurMetier(erreur instanceof ErreurGoogle && erreur.code === "PASSAGER" ? `Google ne répond pas pour l'instant. ${RECOMMENCE}` : `Google a refusé de finir la liaison. ${RECOMMENCE}`);
  }
  if (!jetons.jetonRenouvellement) throw new ErreurMetier(`Google n'a pas donné d'accord durable. ${RECOMMENCE}`);
  if (!PORTEES_ANALYTICS.every((p) => jetons.portees.includes(p))) throw new ErreurMetier(`Sur l'écran de Google, l'autorisation Google Analytics doit rester cochée. ${RECOMMENCE}`);

  const accord: Accord = { jeton: jetons.jetonRenouvellement, connecteLe: maintenant.toISOString(), flux: [], fluxLe: null };
  await garderAccord(accord, acteur.id);
  await audit("analytics.accord_donne", { userId: acteur.id, entite: "Reglage", entiteId: CLE_ANALYTICS });
  try {
    const flux = await lireFlux(jetons.jetonAcces, requeteur);
    await garderAccord({ ...accord, flux, fluxLe: maintenant.toISOString() }, acteur.id);
    return { sites: flux.length, probleme: null };
  } catch (erreur) {
    return { sites: 0, probleme: messageAnalytics(erreur) };
  }
}

// ───────────────────────── Appels à Google ─────────────────────────

export class ErreurAnalytics extends Error {
  constructor(
    readonly code: "NON_ACTIVEE" | "ACCES_REFUSE" | "SANS_DROIT" | "PASSAGER" | "REFUS",
    readonly service: "Admin" | "Data",
  ) {
    super(code);
    this.name = "ErreurAnalytics";
  }
}

export function messageAnalytics(erreur: unknown): string {
  if (erreur instanceof ErreurMetier) return erreur.message;
  if (erreur instanceof ErreurAnalytics) {
    if (erreur.code === "NON_ACTIVEE") return `« Google Analytics ${erreur.service} API » n'est pas activée dans le projet Google du CRM : active-la, puis recommence.`;
    if (erreur.code === "SANS_DROIT") return "Le compte Google relié n'a pas le droit de lire ce site dans Google Analytics.";
    if (erreur.code === "ACCES_REFUSE") return "L'accord Google Analytics n'est plus valable : redonne-le.";
    if (erreur.code === "PASSAGER") return "Google Analytics ne répond pas pour l'instant.";
    return "Google Analytics a refusé la demande.";
  }
  console.error("[analytics]", erreur);
  return "Les chiffres de Google Analytics n'ont pas pu être lus.";
}

async function appeler(jeton: string, adresse: string, requeteur: Requeteur, corps?: unknown): Promise<unknown> {
  const service = adresse.startsWith(ADMIN) ? "Admin" : "Data";
  let r: Response;
  try {
    r = await avecSecondEssai(requeteur)(adresse, {
      method: corps === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${jeton}`, ...(corps === undefined ? {} : { "content-type": "application/json" }) },
      body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new ErreurAnalytics("PASSAGER", service);
  }
  const json: unknown = await r.json().catch(() => null);
  if (r.ok && json !== null) return json;
  if (r.status === 401) throw new ErreurAnalytics("ACCES_REFUSE", service);
  if (r.status === 403) throw new ErreurAnalytics(/SERVICE_DISABLED|has not been used/.test(JSON.stringify(json)) ? "NON_ACTIVEE" : "SANS_DROIT", service);
  throw new ErreurAnalytics(r.ok || r.status === 429 || r.status >= 500 ? "PASSAGER" : "REFUS", service);
}

const Comptes = z.object({ accountSummaries: z.array(z.object({ propertySummaries: z.array(z.object({ property: z.string(), displayName: z.string().catch("") })).optional() })).optional(), nextPageToken: z.string().optional() });
const Flux = z.object({ dataStreams: z.array(z.object({ webStreamData: z.object({ measurementId: z.string().optional(), defaultUri: z.string().optional() }).optional() })).optional() });

/** Tous les sites que ce compte Google suit dans Analytics. */
async function lireFlux(jeton: string, requeteur: Requeteur): Promise<FluxAnalytics[]> {
  const proprietes: { property: string; displayName: string }[] = [];
  let page = "";
  do {
    const lu = Comptes.parse(await appeler(jeton, `${ADMIN}/accountSummaries?pageSize=200${page && `&pageToken=${encodeURIComponent(page)}`}`, requeteur));
    proprietes.push(...(lu.accountSummaries ?? []).flatMap((c) => c.propertySummaries ?? []));
    page = lu.nextPageToken ?? "";
  } while (page && proprietes.length < 1000);
  const flux: FluxAnalytics[] = [];
  for (let i = 0; i < proprietes.length; i += 5) {
    const lus = await Promise.all(
      proprietes.slice(i, i + 5).map(async (p) =>
        (Flux.parse(await appeler(jeton, `${ADMIN}/${p.property}/dataStreams?pageSize=200`, requeteur)).dataStreams ?? []).flatMap((f) =>
          f.webStreamData ? [{ propriete: p.property, nom: p.displayName, domaine: domaineDe(f.webStreamData.defaultUri), mesure: f.webStreamData.measurementId ?? null }] : [],
        ),
      ),
    );
    flux.push(...lus.flat());
  }
  return flux;
}

/** La propriété du site : par le numéro de mesure de sa page, sinon par son domaine s'il n'y a pas d'hésitation. Fonction pure. */
export function proprieteDuSiteAnalytics(flux: readonly FluxAnalytics[], site: string, pageAccueil: string): FluxAnalytics | null {
  const ecrits = new Set(pageAccueil.match(/\bG-[A-Z0-9]{6,12}\b/g) ?? []);
  const parMesure = flux.filter((f) => f.mesure && ecrits.has(f.mesure));
  if (parMesure.length > 0) return parMesure.find((f) => f.domaine === domaineDe(site)) ?? parMesure[0];
  const memes = flux.filter((f) => f.domaine !== null && f.domaine === domaineDe(site));
  return new Set(memes.map((f) => f.propriete)).size === 1 ? memes[0] : null;
}

/**
 * Beaucoup de WordPress (Site Kit) n'écrivent qu'une balise « GT-… » : le numéro
 * de mesure est dans le script public de cette balise. Rend la page complétée.
 */
async function avecNumerosDesBalises(page: string, requeteur: Requeteur): Promise<string> {
  const balises = [...new Set(page.match(/\bGT-[A-Z0-9]{5,12}\b/g) ?? [])].slice(0, 3);
  const scripts = await Promise.all(
    balises.map(async (b) => {
      try {
        const r = await requeteur(`https://www.googletagmanager.com/gtag/js?id=${b}`, { signal: AbortSignal.timeout(DELAI_MS) });
        return r.ok ? ((await r.text()).match(/\bG-[A-Z0-9]{6,12}\b/g) ?? []) : [];
      } catch {
        return [];
      }
    }),
  );
  return [page, ...new Set(scripts.flat())].join(" ");
}

// ───────────────────────── Lecture ─────────────────────────

const Rapport = z.object({ rows: z.array(z.object({ dimensionValues: z.array(z.object({ value: z.string().catch("") })), metricValues: z.array(z.object({ value: z.string().catch("0") })) })).optional() });

export interface Visites {
  propriete: string;
  jours: number;
  /** D'où viennent les visites, toutes sources. */
  sources: LigneVisites[];
  /** Pages d'arrivée des visiteurs venus d'un moteur de recherche. */
  arrivees: LigneVisites[];
}
export interface LigneVisites {
  nom: string;
  visites: number;
  /** Visites où la personne est restée, a cliqué ou a fait un geste important. */
  engagees: number;
  /** Gestes importants réglés dans Analytics (demande, achat, appel) ; 0 si rien n'y est réglé. */
  gestes: number;
}

async function rapport(jeton: string, propriete: string, dimension: string, domaine: string, jours: number, recherche: boolean, requeteur: Requeteur): Promise<LigneVisites[]> {
  const egal = (fieldName: string, matchType: string, value: string) => ({ filter: { fieldName, stringFilter: { matchType, value } } });
  const lu = Rapport.parse(
    await appeler(jeton, `${DONNEES}/${propriete}:runReport`, requeteur, {
      dateRanges: [{ startDate: `${jours}daysAgo`, endDate: "yesterday" }],
      dimensions: [{ name: dimension }],
      metrics: [{ name: "sessions" }, { name: "engagedSessions" }, { name: "keyEvents" }],
      dimensionFilter: { andGroup: { expressions: [egal("hostName", "ENDS_WITH", domaine), ...(recherche ? [egal("sessionDefaultChannelGroup", "EXACT", "Organic Search")] : [])] } },
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: "40",
    }),
  );
  return (lu.rows ?? []).map((l) => {
    const [visites, engagees, gestes] = [0, 1, 2].map((i) => Math.round(Number(l.metricValues[i]?.value) || 0));
    return { nom: l.dimensionValues[0]?.value || "(inconnu)", visites, engagees, gestes };
  });
}

/** Les visites d'un site sur les derniers jours ; null : Analytics n'est pas encore relié. Lève `ErreurMetier` avec la raison. */
export async function visitesDuSite(site: string, pageAccueil: string, jours: number, maintenant: Date = new Date(), requeteur: Requeteur = fetch): Promise<Visites | null> {
  const config = configGoogle();
  const domaine = domaineDe(site);
  let accord = await lireAccord();
  if (!config || !accord || !domaine) return null;
  if (accord.aRefaire) throw new ErreurMetier("L'accord Google Analytics n'est plus valable : un administrateur doit le redonner.");
  try {
    const { jetonAcces } = await renouvelerAcces(config, accord.jeton, avecSecondEssai(requeteur));
    let page = pageAccueil;
    let trouve = proprieteDuSiteAnalytics(accord.flux, site, page);
    if (!trouve) {
      page = await avecNumerosDesBalises(pageAccueil, requeteur);
      trouve = proprieteDuSiteAnalytics(accord.flux, site, page);
    }
    // Un site ajouté dans Analytics depuis la dernière lecture de la liste : relue une fois par jour au plus.
    if (!trouve && (!accord.fluxLe || maintenant.getTime() - Date.parse(accord.fluxLe) > 86_400_000)) {
      accord = { ...accord, flux: await lireFlux(jetonAcces, requeteur), fluxLe: maintenant.toISOString() };
      await garderSiInchange(accord);
      trouve = proprieteDuSiteAnalytics(accord.flux, site, page);
    }
    if (!trouve) {
      const numero = page.match(/\bG-[A-Z0-9]{6,12}\b/)?.[0];
      throw new ErreurMetier(
        accord.flux.some((f) => f.domaine === domaine)
          ? `Plusieurs propriétés Google Analytics portent le nom ${domaine}, et aucune n'a le numéro posé sur le site${numero ? ` (${numero})` : ""}.`
          : `Le compte Google relié ne voit pas ${domaine} dans Google Analytics${numero ? ` : la propriété du site a le numéro ${numero}` : ""}.`,
      );
    }
    const [sources, arrivees] = await Promise.all([
      rapport(jetonAcces, trouve.propriete, "sessionDefaultChannelGroup", domaine, jours, false, requeteur),
      rapport(jetonAcces, trouve.propriete, "landingPage", domaine, jours, true, requeteur),
    ]);
    return { propriete: trouve.nom, jours, sources, arrivees };
  } catch (erreur) {
    if (erreur instanceof ErreurGoogle && erreur.code === "AUTORISATION_PERDUE") {
      await garderSiInchange({ ...accord, aRefaire: true });
      throw new ErreurMetier("L'accord Google Analytics n'est plus valable : un administrateur doit le redonner.");
    }
    if (erreur instanceof ErreurGoogle) throw new ErreurMetier("Google Analytics ne répond pas pour l'instant.");
    throw new ErreurMetier(messageAnalytics(erreur));
  }
}
