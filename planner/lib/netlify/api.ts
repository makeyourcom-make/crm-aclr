/**
 * Appels à Netlify (contrat, section 83).
 *
 * Une version d'un site Netlify est une liste de fichiers et de leurs empreintes.
 * Pour changer une page, on renvoie la même liste avec une seule empreinte
 * changée : les autres fichiers, les règles de renvoi et les en-têtes restent
 * ceux du site en ligne. Chaque changement passe d'abord par une copie invisible,
 * contrôlée, avant de devenir le site.
 *
 * La clé ne part que vers api.netlify.com, jamais vers le site ni vers sa copie.
 */
import { createHash } from "node:crypto";

import { ErreurMetier } from "@planner/lib/erreurs";
import { transportReel, type Reponse, type Transport } from "@planner/lib/wordpress/api";

const API = "https://api.netlify.com/api/v1/";

/** Refus ou panne de Netlify. `acces` : la clé n'est plus acceptée. `passagere` : on peut réessayer. */
export class ErreurNetlify extends ErreurMetier {
  constructor(
    message: string,
    readonly statut: number,
  ) {
    super(message);
    this.name = "ErreurNetlify";
  }
  get acces(): boolean {
    return this.statut === 401;
  }
  get passagere(): boolean {
    return this.statut === 0 || this.statut === 409 || this.statut === 429 || this.statut >= 500;
  }
}

function phrase(statut: number): string {
  if (statut === 401) return "Netlify refuse la clé de l'agence : elle a été retirée ou a expiré. Crée-en une nouvelle.";
  if (statut === 403) return "La clé de l'agence n'a pas le droit de modifier ce site chez Netlify.";
  if (statut === 404) return "Ce site n'est pas dans le compte Netlify de cette clé.";
  if (statut === 429) return "Netlify demande d'attendre un peu avant de continuer : réessaie dans une minute.";
  if (statut === 0) return "Netlify n'a pas répondu : réessaie dans un moment.";
  return `Netlify a répondu par une erreur (${statut}).`;
}

async function envoyer(requete: Parameters<Transport>[0], transport: Transport): Promise<Reponse> {
  try {
    return await transport(requete);
  } catch (erreur) {
    if (erreur instanceof ErreurNetlify) throw erreur;
    throw new ErreurNetlify(phrase(0), 0);
  }
}

export async function appelerNetlify<T>(
  cle: string,
  chemin: string,
  options: { json?: unknown; fichier?: Buffer } = {},
  transport: Transport = transportReel,
): Promise<T> {
  const enTetes: Record<string, string> = { Authorization: `Bearer ${cle}` };
  let corps: Buffer | undefined;
  if (options.fichier) {
    corps = options.fichier;
    enTetes["Content-Type"] = "application/octet-stream";
  } else if (options.json !== undefined) {
    corps = Buffer.from(JSON.stringify(options.json), "utf8");
    enTetes["Content-Type"] = "application/json; charset=utf-8";
  }
  const r = await envoyer({ methode: options.fichier ? "PUT" : corps ? "POST" : "GET", url: new URL(API + chemin), enTetes, corps }, transport);
  if (r.statut < 200 || r.statut >= 300) throw new ErreurNetlify(phrase(r.statut), r.statut);
  try {
    return JSON.parse(r.corps) as T;
  } catch {
    throw new ErreurNetlify(phrase(502), 502);
  }
}

// ───────────────────────── Le site ─────────────────────────

interface Version {
  id: string;
  state: string;
  required?: string[] | null;
  deploy_ssl_url?: string;
  error_message?: string | null;
  available_functions?: unknown[] | null;
  has_edge_functions?: boolean | null;
  edge_functions_present?: boolean | null;
}
interface SiteNetlify {
  id: string;
  name: string;
  custom_domain?: string | null;
  domain_aliases?: string[] | null;
  ssl_url?: string | null;
  build_settings?: { repo_url?: string | null } | null;
  published_deploy?: Version | null;
}

export interface AccesNetlify {
  cle: string;
  siteId: string;
}

/** La version en ligne d'un site : sa liste de fichiers, et de quoi savoir si elle a changé depuis. */
export interface EnLigne {
  siteId: string;
  nom: string;
  versionId: string;
  adresseVersion: string;
  fichiers: Record<string, string>;
}

export interface Outils {
  transport?: Transport;
  attendre?: (ms: number) => Promise<void>;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const empreinte = (contenu: Buffer) => createHash("sha1").update(contenu).digest("hex");
const hote = (adresse: string) => {
  try {
    return new URL(adresse.includes("://") ? adresse : `https://${adresse}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

/** Refuse les sites que cette méthode pourrait abîmer. */
function exigerSimple(s: SiteNetlify): Version & { deploy_ssl_url: string } {
  const v = s.published_deploy;
  if (!v?.id || !v.deploy_ssl_url) throw new ErreurMetier("Ce site n'a pas encore de version en ligne chez Netlify.");
  if (s.build_settings?.repo_url) throw new ErreurMetier("Ce site est fabriqué depuis un dépôt de code : un changement fait ici serait effacé à la prochaine mise en ligne. Il se modifie dans son code.");
  if (v.available_functions?.length || v.has_edge_functions || v.edge_functions_present) throw new ErreurMetier("Ce site contient des programmes chez Netlify : il se modifie dans son code, pour ne rien perdre.");
  return { ...v, deploy_ssl_url: v.deploy_ssl_url };
}

/** Le site du compte qui porte cette adresse. */
export async function trouverSite(cle: string, adresse: string, outils: Outils = {}): Promise<{ siteId: string; nom: string }> {
  const domaine = new URL(adresse).hostname;
  const s = await appelerNetlify<SiteNetlify>(cle, `sites/${encodeURIComponent(domaine)}`, {}, outils.transport);
  if (![s.custom_domain, s.ssl_url, ...(s.domain_aliases ?? [])].some((d) => d && hote(d) === hote(domaine))) throw new ErreurNetlify(phrase(404), 404);
  exigerSimple(s);
  return { siteId: s.id, nom: s.name };
}

export async function lireEnLigne(acces: AccesNetlify, outils: Outils = {}): Promise<EnLigne> {
  const lire = () => appelerNetlify<SiteNetlify>(acces.cle, `sites/${acces.siteId}`, {}, outils.transport);
  const s = await lire();
  const v = exigerSimple(s);
  const liste = await appelerNetlify<{ path: string; sha: string; deploy_id?: string }[]>(acces.cle, `sites/${acces.siteId}/files`, {}, outils.transport);
  if (liste.length === 0 || liste.some((f) => f.deploy_id && f.deploy_id !== v.id)) throw new ErreurNetlify("Le site est en train de changer chez Netlify : réessaie dans un moment.", 409);
  return { siteId: s.id, nom: s.name, versionId: v.id, adresseVersion: v.deploy_ssl_url.replace(/\/+$/, ""), fichiers: Object.fromEntries(liste.map((f) => [f.path, f.sha])) };
}

/** Le fichier qui porte une page : `/contact/` vit dans `/contact/index.html` ou `/contact.html`. */
export function fichierDeLaPage(fichiers: Record<string, string>, adresse: string): string | null {
  let chemin: string;
  try {
    chemin = decodeURI(new URL(adresse).pathname).replace(/\/+$/, "");
  } catch {
    return null;
  }
  return [`${chemin}/index.html`, `${chemin}.html`, chemin].find((c) => c.endsWith(".html") && c in fichiers) ?? null;
}

/** L'adresse que voient les visiteurs : `/contact/index.html` se montre à `/contact/`. */
const adressePropre = (fichier: string) => encodeURI(fichier.replace(/(?:index)?\.html$/, ""));

async function lirePublic(adresse: string, transport: Transport): Promise<Reponse> {
  return envoyer({ methode: "GET", url: new URL(adresse), enTetes: { Accept: "text/html,*/*" } }, transport);
}

const estLeFichier = (corps: string, sha: string) => empreinte(Buffer.from(corps, "utf8")) === sha;

/**
 * Le contenu exact d'un fichier en ligne ; refusé s'il ne correspond pas à son empreinte.
 * Une page qui porte un formulaire Netlify se montre sans sa marque (`data-netlify`) : la
 * recopier telle qu'affichée éteindrait la réception. On demande alors le fichier d'origine.
 */
export async function lireFichier(acces: AccesNetlify, site: EnLigne, fichier: string, outils: Outils = {}): Promise<string> {
  const transport = outils.transport ?? transportReel;
  const vu = await lirePublic(site.adresseVersion + adressePropre(fichier), transport);
  if (vu.statut !== 200) throw new ErreurNetlify("La page n'a pas pu être lue chez Netlify : réessaie dans un moment.", 502);
  if (estLeFichier(vu.corps, site.fichiers[fichier])) return vu.corps;
  const brut = "application/vnd.bitballoon.v1.raw";
  const origine = await envoyer(
    { methode: "GET", url: new URL(`${API}sites/${acces.siteId}/files${encodeURI(fichier)}`), enTetes: { Authorization: `Bearer ${acces.cle}`, "Content-Type": brut, Accept: brut } },
    transport,
  );
  if (origine.statut !== 200 || !estLeFichier(origine.corps, site.fichiers[fichier])) throw new ErreurMetier("Netlify transforme cette page avant de la montrer : elle se modifie dans son code.");
  return origine.corps;
}

const FORMULAIRE_NETLIFY = /<form\b[^>]*\b(?:data-)?netlify\b[^>]*>/gi;
/** Une page sans ce que Netlify réécrit dans ses formulaires : la balise « form » et le champ « form-name ». */
const sansMarque = (html: string) => html.replace(/<form\b[^>]*>/gi, "<form>").replace(/<input\b[^>]*\bname=["']?form-name\b[^>]*>\s*/gi, "");

/**
 * Une page sans ce que « Pretty URLs » de Netlify réécrit dans ses liens :
 * `<a href="/legal/cgv.html">` est servi `<a href='/legal/cgv'>`. Le reste de la page compte au caractère près.
 */
const sansAdressesReecrites = (html: string) =>
  html.replace(/<a\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi, (_balise, attributs: string) => {
    const lus = [...attributs.matchAll(/([^\s=\/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"']+))?/g)].map(([, nom, valeur]) => {
      const cle = nom.toLowerCase();
      if (valeur === undefined) return cle;
      const nue = valeur.replace(/^(["'])([\s\S]*)\1$/, "$2").replace(/&amp;/g, "&");
      return `${cle}=${JSON.stringify(cle === "href" ? nue.replace(/^([^?#]*?)(?:(?:\/index|\/|^index)?\.html|\/)?(?=$|[?#])/, "$1") : nue)}`;
    });
    return `<a ${lus.join(" ")}>`;
  });

/** La page servie est-elle bien celle envoyée, aux réécritures connues de Netlify près ? */
export function pageConforme(servie: string, envoyee: string): boolean {
  if (servie === envoyee) return true;
  const a = sansAdressesReecrites(servie);
  const b = sansAdressesReecrites(envoyee);
  return a === b || ((envoyee.match(FORMULAIRE_NETLIFY)?.length ?? 0) > 0 && sansMarque(a) === sansMarque(b));
}

const ESSAIS = 25;

async function creerVersion(acces: AccesNetlify, fichiers: Record<string, string>, copie: boolean, titre: string, nouveaux: readonly { fichier: string; contenu: Buffer }[], outils: Outils): Promise<Version & { deploy_ssl_url: string }> {
  const attendre = outils.attendre ?? dormir;
  let v = await appelerNetlify<Version>(acces.cle, `sites/${acces.siteId}/deploys`, { json: { files: fichiers, title: titre, ...(copie ? { draft: true } : {}) } }, outils.transport);
  const manquants = v.required ?? [];
  if (manquants.length) {
    // Netlify ne doit réclamer que ce qui change : autre chose voudrait dire qu'un fichier du site manquerait.
    const aEnvoyer = nouveaux.filter((n) => manquants.includes(empreinte(n.contenu)));
    if (manquants.some((sha) => !aEnvoyer.some((n) => empreinte(n.contenu) === sha))) throw new ErreurMetier("Netlify ne retrouve pas tous les fichiers du site : rien n'a été mis en ligne. À faire dans le code du site.");
    for (const n of aEnvoyer) await appelerNetlify(acces.cle, `deploys/${v.id}/files${encodeURI(n.fichier)}`, { fichier: n.contenu }, outils.transport);
  }
  for (let i = 0; i < ESSAIS; i++) {
    v = await appelerNetlify<Version>(acces.cle, `deploys/${v.id}`, {}, outils.transport);
    if (v.state === "error") throw new ErreurNetlify("Netlify n'a pas accepté cette version du site : rien n'a changé en ligne.", 502);
    if (v.state === "ready" && v.deploy_ssl_url) return { ...v, deploy_ssl_url: v.deploy_ssl_url.replace(/\/+$/, "") };
    await attendre(1_500);
  }
  throw new ErreurNetlify("Netlify met trop de temps à préparer cette version : réessaie dans un moment.", 0);
}

/** Pages comparées entre le site et sa copie : l'accueil et quelques autres, pour voir qu'aucune n'a bougé. */
async function controlerCopie(site: EnLigne, copie: string, changees: ReadonlySet<string>, outils: Outils): Promise<void> {
  const transport = outils.transport ?? transportReel;
  const pages = Object.keys(site.fichiers).filter((f) => f.endsWith("/index.html") && !changees.has(f)).sort((a, b) => a.length - b.length).slice(0, 6);
  await Promise.all(
    pages.map(async (f) => {
      const vue = await lirePublic(copie + adressePropre(f), transport);
      if (vue.statut === 200 && estLeFichier(vue.corps, site.fichiers[f])) return;
      // Netlify réécrit cette page (un formulaire) : elle doit se montrer comme sur le site en ligne.
      const enLigne = await lirePublic(site.adresseVersion + adressePropre(f), transport);
      if (vue.statut !== 200 || enLigne.statut !== 200 || vue.corps !== enLigne.corps) throw new ErreurMetier("La copie de contrôle n'est pas identique au site : rien n'a été mis en ligne.");
    }),
  );
}

/** Essai complet sans rien publier : la copie invisible doit être identique au site. */
export async function essayerCopie(acces: AccesNetlify, outils: Outils = {}): Promise<{ nom: string }> {
  const site = await lireEnLigne(acces, outils);
  const copie = await creerVersion(acces, site.fichiers, true, "Make Your Com : essai de connexion, copie invisible", [], outils);
  await controlerCopie(site, copie.deploy_ssl_url, new Set(), outils);
  return { nom: site.nom };
}

/** Met en ligne une seule page changée. Tout le reste du site garde ses fichiers. */
export const publierPage = (acces: AccesNetlify, site: EnLigne, fichier: string, html: string, titre: string, outils: Outils = {}): Promise<void> => publierFichiers(acces, site, { [fichier]: html }, titre, outils);

/** Met en ligne quelques fichiers changés ou nouveaux (`null` : retiré) en une seule fois. Tout le reste du site garde ses fichiers. */
export async function publierFichiers(acces: AccesNetlify, site: EnLigne, changements: Record<string, string | null>, titre: string, outils: Outils = {}): Promise<void> {
  const nouveaux = Object.entries(changements).flatMap(([fichier, texte]) => (texte === null ? [] : [{ fichier, texte, contenu: Buffer.from(texte, "utf8") }]));
  const fichiers = { ...site.fichiers };
  for (const [fichier, texte] of Object.entries(changements)) if (texte === null) delete fichiers[fichier];
  for (const n of nouveaux) fichiers[n.fichier] = empreinte(n.contenu);
  const copie = await creerVersion(acces, fichiers, true, `${titre} (copie de contrôle)`, nouveaux, outils);
  await controlerCopie(site, copie.deploy_ssl_url, new Set(Object.keys(changements)), outils);
  for (let i = 0; i < nouveaux.length; i += 5) {
    await Promise.all(
      nouveaux.slice(i, i + 5).map(async ({ fichier, texte }) => {
        const vue = await lirePublic(copie.deploy_ssl_url + adressePropre(fichier), outils.transport ?? transportReel);
        if (vue.statut !== 200 || !pageConforme(vue.corps, texte)) throw new ErreurMetier("La page changée ne s'affiche pas correctement dans la copie de contrôle : rien n'a été mis en ligne.");
      }),
    );
  }
  // Quelqu'un a mis le site à jour entre-temps : ne rien écraser.
  if ((await lireEnLigne(acces, outils)).versionId !== site.versionId) throw new ErreurNetlify("Le site vient d'être mis à jour par ailleurs : réessaie.", 409);
  const version = await creerVersion(acces, fichiers, false, titre, nouveaux, outils);
  const apres = await appelerNetlify<SiteNetlify>(acces.cle, `sites/${acces.siteId}`, {}, outils.transport);
  if (apres.published_deploy?.id !== version.id) throw new ErreurMetier("Netlify a gardé l'ancienne version en ligne (les mises en ligne y sont peut-être bloquées).");
}
