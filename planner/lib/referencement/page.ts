/**
 * Ce qu'une page publique dit d'elle-même (contrat, section 82) : titre et
 * description Google, titres, texte, liens et images du contenu. Fichier pur :
 * un petit lecteur de HTML, sans dépendance. L'en-tête, le menu, le pied de
 * page, les fenêtres et les formulaires ne comptent pas dans le contenu.
 */

export interface LienPage {
  vers: string;
  texte: string;
}

export interface PageLue {
  titre: string;
  description: string;
  h1: string[];
  h2: string[];
  /** Texte du contenu, un bloc par ligne. */
  texte: string;
  mots: number;
  /** Liens du contenu vers le même site, sans doublon. */
  liens: LienPage[];
  imagesSansTexte: number;
  noindex: boolean;
  canonique: string | null;
  /** Ce que WordPress écrit dans la page pour dire quel contenu elle montre. */
  wordpress: { type: "pages" | "posts" | "product"; id: number } | null;
}

const ENTITES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  hellip: "…", ndash: "–", mdash: "—", eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", acirc: "â", ccedil: "ç", ocirc: "ô", ucirc: "û",
  ugrave: "ù", icirc: "î", iuml: "ï", euml: "ë", Eacute: "É", Agrave: "À", oelig: "œ", euro: "€", ouml: "ö", uuml: "ü", auml: "ä", szlig: "ß",
  rarr: "→", larr: "←", middot: "·", bull: "•", copy: "©", deg: "°", times: "×", Egrave: "È", Ccedil: "Ç", iacute: "í", ntilde: "ñ",
};

export function decoder(texte: string): string {
  return texte.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (tout, code: string) => {
    if (code[0] !== "#") return ENTITES[code] ?? tout;
    const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : tout;
  });
}

export const serrer = (texte: string) => texte.replace(/[\s\u00a0\u202f]+/g, " ").trim();

/** Une adresse comparable : sans « www. », sans ancre ni paramètres, sans barre finale. */
export function memeAdresse(adresse: string): string {
  try {
    const u = new URL(adresse);
    let chemin = u.pathname;
    try {
      chemin = decodeURI(chemin);
    } catch {
      // adresse mal codée : comparée telle quelle
    }
    return `${u.hostname.replace(/^www\./, "")}${chemin.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return adresse.trim().toLowerCase();
  }
}

const BALISE = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const SANS_FIN = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const TEXTE_BRUT = new Set(["script", "style", "noscript", "template", "textarea", "title", "svg", "iframe"]);
const HORS_CONTENU = new Set(["header", "footer", "nav", "form", "aside", "dialog", "button", "select"]);
const BLOCS = new Set(["p", "div", "section", "article", "main", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "table", "tr", "td", "th", "blockquote", "figure", "br", "hr", "details", "summary"]);

function attribut(attributs: string, nom: string): string | null {
  const lu = new RegExp(`(?:^|\\s)${nom}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attributs);
  return lu ? decoder(lu[1] ?? lu[2] ?? lu[3] ?? "") : null;
}

/** En-tête, pied de page ou fenêtre posés par un constructeur de pages dans un simple « div ». */
function estDecor(balise: string, attributs: string): boolean {
  if (HORS_CONTENU.has(balise)) return true;
  const type = attribut(attributs, "data-elementor-type");
  if (type && /^(header|footer|popup)$/.test(type)) return true;
  return /^(banner|navigation|contentinfo|dialog)$/.test(attribut(attributs, "role") ?? "");
}

export function lirePage(html: string, adresse: string): PageLue {
  const page: PageLue = { titre: "", description: "", h1: [], h2: [], texte: "", mots: 0, liens: [], imagesSansTexte: 0, noindex: false, canonique: null, wordpress: null };
  let hote = "";
  try {
    hote = new URL(adresse).hostname.replace(/^www\./, "");
  } catch {
    // adresse illisible : aucun lien interne ne sera reconnu
  }

  const morceaux: string[] = [];
  let decor: { balise: string; profondeur: number } | null = null;
  let titreOuvert: { niveau: "h1" | "h2"; depuis: number } | null = null;
  let lienOuvert: { vers: string; depuis: number } | null = null;
  const vus = new Set<string>();
  let position = 0;
  BALISE.lastIndex = 0;

  for (let m = BALISE.exec(html); m; m = BALISE.exec(html)) {
    const avant = html.slice(position, m.index);
    if (!decor && avant) morceaux.push(avant);
    position = BALISE.lastIndex;
    if (!m[2]) continue;
    const ferme = m[1] === "/";
    const balise = m[2].toLowerCase();
    const attributs = m[3] ?? "";

    if (!ferme && TEXTE_BRUT.has(balise) && !attributs.endsWith("/")) {
      const fin = new RegExp(`</${balise}\\s*>`, "gi");
      fin.lastIndex = position;
      const f = fin.exec(html);
      if (balise === "title" && !page.titre) page.titre = serrer(decoder(html.slice(position, f?.index ?? position)));
      position = f ? fin.lastIndex : html.length;
      BALISE.lastIndex = position;
      continue;
    }

    if (balise === "meta") {
      const nom = (attribut(attributs, "name") ?? "").toLowerCase();
      if (nom === "description" && !page.description) page.description = serrer(attribut(attributs, "content") ?? "");
      if ((nom === "robots" || nom === "googlebot") && /noindex|none/i.test(attribut(attributs, "content") ?? "")) page.noindex = true;
    } else if (balise === "link" && /(^|\s)canonical(\s|$)/i.test(attribut(attributs, "rel") ?? "")) {
      page.canonique ??= attribut(attributs, "href");
    } else if (balise === "body" && !ferme) {
      const classes = attribut(attributs, "class") ?? "";
      const id = /(?:^|\s)page-id-(\d+)/.exec(classes) ?? /(?:^|\s)postid-(\d+)/.exec(classes);
      const type = /(?:^|\s)page-id-\d/.test(classes) ? "pages" : /(?:^|\s)single-product(\s|$)/.test(classes) ? "product" : /(?:^|\s)single-post(\s|$)/.test(classes) ? "posts" : null;
      if (id && type) page.wordpress = { type, id: Number(id[1]) };
      morceaux.length = 0;
    }

    if (decor) {
      if (balise === decor.balise && !attributs.endsWith("/")) decor.profondeur += ferme ? -1 : 1;
      if (decor.profondeur === 0) decor = null;
      continue;
    }
    if (!ferme && !SANS_FIN.has(balise) && !attributs.endsWith("/") && estDecor(balise, attributs)) {
      decor = { balise, profondeur: 1 };
      continue;
    }

    if (BLOCS.has(balise)) morceaux.push("\n");
    if (balise === "img" && !(attribut(attributs, "alt") ?? "").trim()) page.imagesSansTexte++;
    if (balise === "h1" || balise === "h2") {
      if (!ferme) titreOuvert = { niveau: balise, depuis: morceaux.length };
      else if (titreOuvert?.niveau === balise) {
        const t = serrer(decoder(morceaux.slice(titreOuvert.depuis).join("")));
        if (t) page[balise].push(t);
        titreOuvert = null;
      }
    }
    if (balise === "a") {
      if (!ferme) {
        const href = attribut(attributs, "href");
        lienOuvert = null;
        try {
          const u = new URL(href ?? "", adresse);
          if (href && /^https?:$/.test(u.protocol) && u.hostname.replace(/^www\./, "") === hote && !/\.(jpe?g|png|webp|gif|svg|pdf|mp4)$/i.test(u.pathname)) lienOuvert = { vers: `${u.origin}${u.pathname}`, depuis: morceaux.length };
        } catch {
          // lien illisible : ignoré
        }
      } else if (lienOuvert) {
        const cle = memeAdresse(lienOuvert.vers);
        if (!vus.has(cle) && cle !== memeAdresse(adresse)) {
          vus.add(cle);
          page.liens.push({ vers: lienOuvert.vers, texte: serrer(decoder(morceaux.slice(lienOuvert.depuis).join(""))) });
        }
        lienOuvert = null;
      }
    }
  }
  page.texte = decoder(morceaux.join(""))
    .split("\n")
    .map(serrer)
    .filter(Boolean)
    .join("\n");
  page.mots = page.texte ? page.texte.split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length : 0;
  return page;
}

/** Texte comparable : espaces serrés, apostrophes et guillemets simples, minuscules. */
export const comparable = (texte: string) => serrer(decoder(texte)).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').toLowerCase();
