/**
 * Appliquer une amélioration sur un site Netlify (contrat, section 83), et
 * pouvoir remettre l'ancien contenu.
 *
 * Seuls changent, dans le fichier d'UNE page : le titre et la description
 * Google, une phrase, ou un lien posé sur des mots déjà là. Jamais l'en-tête, le
 * menu, le pied de page, un formulaire, un style ni un réglage. Une phrase
 * absente, ou présente plusieurs fois, arrête tout : rien n'est deviné.
 */
import { ErreurMetier } from "@planner/lib/erreurs";
import { fichierDeLaPage, lireEnLigne, lireFichier, publierPage, type AccesNetlify, type Outils } from "@planner/lib/netlify/api";
import { echapper, motsEntiers, placesDe } from "@planner/lib/referencement/fragment";
import { decoder, serrer } from "@planner/lib/referencement/page";
import type { Amelioration, Retour } from "@planner/lib/referencement/regles";

const ABSENTE = "Cette phrase n'est pas d'un seul tenant dans le contenu de la page (une mise en forme la coupe peut-être) : choisis d'autres mots de la page.";
const PLUSIEURS = "Cette phrase apparaît plusieurs fois dans la page : choisis-en une plus longue.";
const CHANGE = "Cet endroit a été changé depuis sur le site : l'ancien texte n'a pas été remis, pour ne rien écraser.";

const DECOR = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<(\/?)(header|footer|nav|form|aside|dialog|button|select)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;

/** Les morceaux du code qui portent le contenu : dans « body », hors en-tête, menu, pied de page et formulaires. */
export function zonesDeContenu(html: string): { debut: number; fin: number }[] {
  const corps = /<body\b(?:"[^"]*"|'[^']*'|[^'">])*>/i.exec(html);
  let depuis = corps ? corps.index + corps[0].length : 0;
  const zones: { debut: number; fin: number }[] = [];
  const pile: string[] = [];
  DECOR.lastIndex = depuis;
  for (let m = DECOR.exec(html); m; m = DECOR.exec(html)) {
    if (!m[3]) continue;
    const balise = m[3].toLowerCase();
    if (m[2] !== "/") {
      if (pile.length === 0) zones.push({ debut: depuis, fin: m.index });
      pile.push(balise);
    } else if (pile.includes(balise)) {
      pile.length = pile.lastIndexOf(balise);
      if (pile.length === 0) depuis = DECOR.lastIndex;
    }
  }
  if (pile.length === 0) zones.push({ debut: depuis, fin: html.length });
  return zones;
}

interface Changement {
  html: string;
  retour: Retour;
}

function poser(html: string, debut: number, fin: number, a: string, ou: Retour["ou"]): Changement {
  return { html: html.slice(0, debut) + a + html.slice(fin), retour: { ou, de: html.slice(debut, fin), a } };
}

function unique(html: string, motif: RegExp, quoi: string): { debut: number; fin: number } | null {
  const tete = /<\/head\s*>/i.exec(html)?.index ?? html.length;
  const vus = [...html.slice(0, tete).matchAll(motif)];
  if (vus.length > 1) throw new ErreurMetier(`La page a plusieurs ${quoi} : à faire à la main.`);
  return vus[0] ? { debut: vus[0].index, fin: vus[0].index + vus[0][0].length } : null;
}

const TITRE = /<title\b[^>]*>[\s\S]*?<\/title\s*>/gi;
const DESCRIPTION = /<meta\b(?=(?:"[^"]*"|'[^']*'|[^'">])*\sname\s*=\s*["']?description["'\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>/gi;

/** Le nouveau code de la page, et de quoi revenir en arrière. Fonction pure. */
export function changerPage(html: string, c: Exclude<Amelioration, { type: "a_la_main" | "nouvelle_page" }>): Changement {
  if (c.type === "titre_google") {
    const place = unique(html, TITRE, "titres Google");
    if (!place) throw new ErreurMetier("Cette page n'a pas de titre Google dans son code : à faire à la main.");
    return poser(html, place.debut, place.fin, `<title>${echapper(c.texte)}</title>`, "titre");
  }
  if (c.type === "description_google") {
    const balise = `<meta name="description" content="${echapper(c.texte)}">`;
    const place = unique(html, DESCRIPTION, "descriptions Google");
    if (place) return poser(html, place.debut, place.fin, balise, "description");
    // Pas encore de description : elle se pose juste après le titre.
    const titre = unique(html, TITRE, "titres Google");
    if (!titre) throw new ErreurMetier("Cette page n'a pas de titre Google dans son code : à faire à la main.");
    return poser(html, titre.debut, titre.fin, `${html.slice(titre.debut, titre.fin)}\n${balise}`, "description");
  }
  const cherche = c.type === "texte" ? c.avant : c.phrase;
  const places = zonesDeContenu(html).flatMap((z) => placesDe(html.slice(z.debut, z.fin), cherche).map((p) => ({ ...p, debut: p.debut + z.debut, fin: p.fin + z.debut })));
  if (c.type === "lien_interne") {
    const p = places.find((x) => !x.dansLien && motsEntiers(html, x));
    if (!p) throw new ErreurMetier("Ces mots ne se trouvent pas dans un texte de la page où poser un lien : choisis d'autres mots de la page.");
    return poser(html, p.debut, p.fin, `<a href="${echapper(c.vers)}">${html.slice(p.debut, p.fin)}</a>`, "contenu");
  }
  if (places.length === 0) throw new ErreurMetier(ABSENTE);
  if (places.length > 1) throw new ErreurMetier(PLUSIEURS);
  const fait = poser(html, places[0].debut, places[0].fin, echapper(c.apres), "contenu");
  // La même phrase, répétée pour Google dans les questions-réponses de la page, doit rester identique au texte visible.
  const enDonnees = (t: string) => JSON.stringify(serrer(decoder(t))).slice(1, -1);
  const jumeau = { de: enDonnees(c.avant), a: enDonnees(c.apres) };
  let trouve = false;
  const avec = fait.html.replace(/<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script\s*>/gi, (bloc) => {
    if (trouve || bloc.split(jumeau.de).length !== 2) return bloc;
    trouve = true;
    return bloc.replace(jumeau.de, () => jumeau.a);
  });
  return trouve ? { html: avec, retour: { ...fait.retour, jumeau } } : fait;
}

/** L'ancien code, si l'endroit changé est encore exactement tel qu'on l'a laissé. Fonction pure. */
export function remettrePage(html: string, retour: Retour): string {
  const remplacer = (code: string, a: string, de: string) => {
    const i = code.indexOf(a);
    if (!a || i < 0 || code.indexOf(a, i + 1) >= 0) throw new ErreurMetier(CHANGE);
    return code.slice(0, i) + de + code.slice(i + a.length);
  };
  // Les données pour Google d'abord : tant que la phrase visible n'est pas remise, elles sont faciles à distinguer.
  if (!retour.jumeau) return remplacer(html, retour.a, retour.de);
  const { de, a } = retour.jumeau;
  let remis = false;
  const sans = html.replace(/<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script\s*>/gi, (bloc) => {
    if (remis || bloc.split(a).length !== 2) return bloc;
    remis = true;
    return bloc.replace(a, () => de);
  });
  return remplacer(sans, retour.a, retour.de);
}

async function ouvrir(acces: AccesNetlify, adresse: string, outils: Outils) {
  const site = await lireEnLigne(acces, outils);
  const fichier = fichierDeLaPage(site.fichiers, adresse);
  if (!fichier) throw new ErreurMetier("Cette page n'est pas un fichier du site. Si c'est un article du blog, il se change ici, dans la Production.");
  return { site, fichier, html: await lireFichier(acces, site, fichier, outils) };
}

const chemin = (adresse: string) => new URL(adresse).pathname;

export async function appliquerSurNetlify(acces: AccesNetlify, c: Exclude<Amelioration, { type: "a_la_main" | "nouvelle_page" }>, outils: Outils = {}): Promise<Retour> {
  const { site, fichier, html } = await ouvrir(acces, c.adresse, outils);
  const { html: nouveau, retour } = changerPage(html, c);
  await publierPage(acces, site, fichier, nouveau, `Make Your Com : référencement de ${chemin(c.adresse)}`, outils);
  return retour;
}

export async function remettreSurNetlify(acces: AccesNetlify, adresse: string, retour: Retour, outils: Outils = {}): Promise<void> {
  const { site, fichier, html } = await ouvrir(acces, adresse, outils);
  await publierPage(acces, site, fichier, remettrePage(html, retour), `Make Your Com : ancien texte remis sur ${chemin(adresse)}`, outils);
}
