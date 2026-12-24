/**
 * Une page de référencement d'après une page existante du site (contrat,
 * section 88). Fichier pur. Le modèle garde sa mise en page, ses images et ses
 * boutons ; seuls ses textes changent. Le lien se pose dans le pied de page,
 * jamais dans un menu.
 */
import { echapper, parcourirElementor } from "@planner/lib/referencement/fragment";
import { decoder, memeAdresse, serrer } from "@planner/lib/referencement/page";
import { racines } from "@planner/lib/referencement/regles";

export interface TexteModele {
  n: number;
  balise: string;
  texte: string;
}
export interface TexteChange {
  n: number;
  texte: string;
}
export interface LienPied {
  libelle: string;
  adresse: string;
}

const BALISES = /<!--[\s\S]*?-->|<(script|style|svg|noscript|iframe|form|select|textarea)\b[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w:-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const DONNEES_GOOGLE = /<script\b[^>]*application\/ld\+json[^>]*>[\s\S]*?<\/script\s*>\s*/gi;

/** Les données écrites pour Google parlent de la page modèle : elles ne suivent pas. */
export const sansDonneesGoogle = (code: string) => code.replace(DONNEES_GOOGLE, "");

function morceaux(code: string): { debut: number; fin: number; balise: string; texte: string }[] {
  const lus: { debut: number; fin: number; balise: string; texte: string }[] = [];
  let position = 0;
  let balise = "";
  /** Un titre coupé par une mise en forme (« à <em>Nyon</em> ») reste un titre. */
  let titre = "";
  const lire = (fin: number) => {
    const brut = code.slice(position, fin);
    const texte = serrer(decoder(brut));
    if (!/\p{L}/u.test(texte) || /^\[[^\]]*\]$/.test(texte)) return;
    lus.push({ debut: position + (brut.length - brut.trimStart().length), fin: fin - (brut.length - brut.trimEnd().length), balise: titre || balise, texte });
  };
  BALISES.lastIndex = 0;
  for (let m = BALISES.exec(code); m; m = BALISES.exec(code)) {
    lire(m.index);
    position = BALISES.lastIndex;
    if (!m[3]) continue;
    const nom = m[3].toLowerCase();
    if (/^h[1-6]$/.test(nom)) titre = m[2] === "/" ? "" : nom;
    if (m[2] !== "/") balise = nom;
  }
  lire(code.length);
  return lus;
}

/** Tous les textes du modèle, numérotés dans l'ordre de la page. */
export function textesDuModele(codes: readonly string[]): TexteModele[] {
  return codes.flatMap(morceaux).map((m, n) => ({ n, balise: m.balise, texte: m.texte }));
}

/** Le même code, avec les nouveaux textes à leur place. Aucune balise ne bouge. */
export function remplirModele(codes: readonly string[], textes: readonly TexteChange[]): string[] {
  const parNumero = new Map(textes.map((t) => [t.n, t.texte]));
  let n = 0;
  return codes.map((code) => {
    let rendu = "";
    let position = 0;
    for (const m of morceaux(code)) {
      const nouveau = parNumero.get(n++);
      if (nouveau === undefined) continue;
      rendu += code.slice(position, m.debut) + echapper(nouveau);
      position = m.fin;
    }
    return rendu + code.slice(position);
  });
}

export const PART_NEUVE_MIN = 0.6;
export const MOTS_NOUVELLE_PAGE_MIN = 250;

const nombres = (t: string) => t.match(/\d+(?:[.,' ]\d{3})*(?:[.,]\d+)?/g) ?? [];
const chiffres = (t: string) => t.replace(/\D/g, "");

/** Ce qui empêche cette page d'être mise en ligne, en clair ; vide : tout est bon. */
export function defautsDeLaPage(modele: readonly TexteModele[], textes: readonly TexteChange[], sources: string, recherche: string, titre: string): string[] {
  const defauts: string[] = [];
  const parNumero = new Map(textes.map((t) => [t.n, serrer(t.texte)]));
  const inconnus = textes.filter((t) => !modele[t.n]);
  if (inconnus.length) defauts.push(`Ces numéros n'existent pas dans le modèle : ${inconnus.map((t) => t.n).slice(0, 8).join(", ")}.`);
  const final = modele.map((m) => ({ ...m, final: parNumero.get(m.n) ?? m.texte }));
  const total = final.reduce((t, m) => t + m.final.length, 0);
  const neuf = final.filter((m) => m.final !== m.texte).reduce((t, m) => t + m.final.length, 0);
  if (total === 0 || neuf / total < PART_NEUVE_MIN) defauts.push(`Seulement ${total ? Math.round((neuf / total) * 100) : 0} % du texte est nouveau, il en faut ${PART_NEUVE_MIN * 100} % : Google écarte les copies d'une même page.`);
  const mots = final.reduce((t, m) => t + m.final.split(/\s+/).filter(Boolean).length, 0);
  if (mots < MOTS_NOUVELLE_PAGE_MIN) defauts.push(`La page n'a que ${mots} mots, il en faut ${MOTS_NOUVELLE_PAGE_MIN}.`);
  const h1 = final.filter((m) => m.balise === "h1");
  if (h1.length && h1.every((m) => m.final === m.texte)) defauts.push("Le grand titre (h1) est encore celui du modèle.");
  const vises = racines(recherche);
  const dits = new Set(racines(`${titre} ${h1.map((m) => m.final).join(" ")}`));
  if (!vises.every((m) => dits.has(m))) defauts.push(`Le titre Google et le grand titre doivent contenir les mots « ${recherche} ».`);
  const telephone = (t: string) => (t.match(/\d(?:[\s.\u00a0]?\d){8,}/g) ?? []).map(chiffres).join();
  if (final.some((m) => telephone(m.texte) !== telephone(m.final))) defauts.push("Un numéro de téléphone du modèle a changé : laisse-le tel quel, son bouton appelle toujours le même numéro.");
  const connus = new Set(nombres(sources).map(chiffres));
  const inventes = [...new Set(textes.flatMap((t) => nombres(t.texte)))].filter((x) => chiffres(x).length > 1 && !connus.has(chiffres(x)));
  if (inventes.length) defauts.push(`Ces nombres ne sont ni sur le modèle ni dans les pages sources : ${inventes.slice(0, 8).join(", ")}.`);
  return defauts;
}

// ───────────────────────── Pied de page Elementor ─────────────────────────

type Noeud = Record<string, unknown> & { widgetType?: string; settings?: Record<string, unknown>; elements?: unknown };
function widgets(noeud: unknown, sorte: string): Noeud[] {
  if (Array.isArray(noeud)) return noeud.flatMap((n) => widgets(n, sorte));
  if (!noeud || typeof noeud !== "object") return [];
  const n = noeud as Noeud;
  return [...(n.widgetType === sorte && n.settings ? [n] : []), ...widgets(n.elements, sorte)];
}

interface LigneListe {
  _id?: string;
  text?: string;
  link?: { url?: string };
}
const LEGALES = /privacy|confidential|cookie|mentions|conditions|cgv|cgu/i;
const hote = (a: string) => memeAdresse(a).split("/")[0];
const surLeSite = (url: string | undefined, origine: string) => Boolean(url && (/^\/(?!\/)/.test(url) || (/^https?:/i.test(url) && hote(url) === hote(origine))));
const vers = (url: string | undefined, adresse: string) => Boolean(url) && memeAdresse(new URL(url!, adresse).toString()) === memeAdresse(adresse);

const LIENS = /<p class="myc-liens">([\s\S]*?)<\/p>/;
const ancre = (l: LienPied) => `<a href="${echapper(l.adresse)}">${echapper(l.libelle)}</a>`;

/** Ajoute le lien : dans une liste de liens du pied de page, sinon sous la ligne de copyright. Faux : aucun endroit sûr. */
export function ajouterAuPied(donnees: unknown, lien: LienPied, nouvelId: string): boolean {
  const listes = widgets(donnees, "icon-list")
    .map((w) => ({ lignes: (w.settings!.icon_list ?? []) as LigneListe[] }))
    .filter((l) => Array.isArray(l.lignes))
    .map((l) => ({ ...l, siens: l.lignes.filter((x) => surLeSite(x.link?.url, lien.adresse)) }))
    .sort((a, b) => b.siens.length - a.siens.length);
  if (listes.some((l) => l.siens.some((x) => vers(x.link?.url, lien.adresse)))) return true;
  if (listes[0]?.siens.length >= 2) {
    const { lignes, siens } = listes[0];
    const exemple = [...siens].reverse().find((x) => !LEGALES.test(`${x.link?.url} ${x.text}`)) ?? siens[siens.length - 1];
    lignes.splice(lignes.indexOf(exemple) + 1, 0, { ...structuredClone(exemple), _id: nouvelId, text: lien.libelle, link: { ...exemple.link, url: lien.adresse } });
    return true;
  }
  const texte = widgets(donnees, "text-editor").find((w) => typeof w.settings!.editor === "string" && /©|&copy;|copyright/i.test(w.settings!.editor as string));
  if (!texte) return false;
  const code = texte.settings!.editor as string;
  if (code.includes(`href="${echapper(lien.adresse)}"`)) return true;
  texte.settings!.editor = LIENS.test(code) ? code.replace(LIENS, (_, dedans: string) => `<p class="myc-liens">${dedans} · ${ancre(lien)}</p>`) : `${code}<p class="myc-liens">${ancre(lien)}</p>`;
  return true;
}

/** Retire ce que `ajouterAuPied` a posé. */
export function retirerDuPied(donnees: unknown, adresse: string): void {
  for (const w of widgets(donnees, "icon-list")) {
    const lignes = w.settings!.icon_list;
    if (Array.isArray(lignes)) w.settings!.icon_list = (lignes as LigneListe[]).filter((x) => !surLeSite(x.link?.url, adresse) || !vers(x.link?.url, adresse));
  }
  for (const w of widgets(donnees, "text-editor")) {
    if (typeof w.settings!.editor !== "string") continue;
    w.settings!.editor = (w.settings!.editor as string).replace(LIENS, (_, dedans: string) => {
      const reste = dedans.split(" · ").filter((a) => !a.includes(`href="${echapper(adresse)}"`));
      return reste.length ? `<p class="myc-liens">${reste.join(" · ")}</p>` : "";
    });
  }
}

/** Les codes d'une page Elementor qui portent du texte, et de quoi les remplacer dans l'ordre. */
export function codesElementor(donnees: unknown): string[] {
  const codes: string[] = [];
  parcourirElementor(donnees, (t) => (codes.push(t), t), true);
  return codes;
}
export function remplacerCodes(donnees: unknown, codes: readonly string[]): void {
  let i = 0;
  parcourirElementor(donnees, () => codes[i++], true);
}

// ───────────────────────── Site en fichiers (Netlify) ─────────────────────────

const PIED = /<footer\b[\s\S]*?<\/footer\s*>/i;

/** Le lien dans la plus longue liste de liens internes du pied de page ; null : pas de liste où le poser. */
export function ajouterAuPiedHtml(html: string, lien: LienPied): string | null {
  const pied = PIED.exec(html);
  if (!pied) return null;
  const chemin = new URL(lien.adresse).pathname;
  if (pied[0].includes(`href="${chemin}"`)) return html;
  const listes = [...pied[0].matchAll(/<ul\b[^>]*>[\s\S]*?<\/ul\s*>/gi)]
    .map((u) => ({ debut: u.index, lignes: [...u[0].matchAll(/([ \t]*\n?[ \t]*)<li\b[^>]*>\s*<a\b[^>]*href="\/(?!\/)[^"]*"[^>]*>[\s\S]*?<\/li\s*>/gi)] }))
    .sort((a, b) => b.lignes.length - a.lignes.length);
  const derniere = listes[0]?.lignes.at(-1);
  if (!derniere || listes[0].lignes.length < 2) return null;
  const ou = pied.index + listes[0].debut + derniere.index + derniere[0].length;
  return `${html.slice(0, ou)}${derniere[1]}<li><a href="${echapper(chemin)}">${echapper(lien.libelle)}</a></li>${html.slice(ou)}`;
}

export function retirerDuPiedHtml(html: string, adresse: string): string {
  const chemin = echapper(new URL(adresse).pathname).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return html.replace(PIED, (pied) => pied.replace(new RegExp(`[ \\t]*\\n?[ \\t]*<li><a href="${chemin}">[^<]*</a></li>`), ""));
}

export function ajouterAuPlan(xml: string, adresse: string, jour: string): string {
  if (xml.includes(`<loc>${adresse}</loc>`)) return xml;
  return xml.replace(/<\/urlset\s*>/i, `  <url>\n    <loc>${echapper(adresse)}</loc>\n    <lastmod>${jour}</lastmod>\n  </url>\n</urlset>`);
}
export const retirerDuPlan = (xml: string, adresse: string) => xml.replace(/\s*<url>(?:(?!<\/url>)[\s\S])*<\/url>/gi, (u) => (u.includes(`<loc>${echapper(adresse)}</loc>`) ? "" : u));

/** L'en-tête du modèle, avec le titre, la description et l'adresse de la nouvelle page. */
export function enTeteDeLaPage(html: string, p: { modele: string; adresse: string; titre: string; description: string }): string {
  const fin = /<\/head\s*>/i.exec(html)?.index ?? 0;
  const meta = (tete: string, nom: string, contenu: string) =>
    tete.replace(new RegExp(`(<meta\\b[^>]*(?:name|property)=["']${nom}["'][^>]*content=)(?:"[^"]*"|'[^']*')`, "i"), (_, debut: string) => `${debut}"${echapper(contenu)}"`);
  let tete = sansDonneesGoogle(html.slice(0, fin)).replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/i, () => `<title>${echapper(p.titre)}</title>`);
  for (const nom of ["description", "og:description", "twitter:description"]) tete = meta(tete, nom, p.description);
  for (const nom of ["og:title", "twitter:title"]) tete = meta(tete, nom, p.titre);
  // L'adresse entière seulement : celles qui commencent pareil (images, sous-pages) ne bougent pas.
  for (const q of ['"', "'"]) tete = tete.split(`${q}${p.modele}${q}`).join(`${q}${p.adresse}${q}`);
  return tete + html.slice(fin);
}
