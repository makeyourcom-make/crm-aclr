/**
 * Un article de blog, tel que le site le montre (contrat, section 24), et les
 * pages qui en sortent : la page de l'article, la liste, le plan pour Google.
 *
 * L'article vient d'une cible « site web » : son titre, ses réglages
 * (`options.siteWeb`), le texte de la publication (le résumé) et ses médias.
 * Ce qui n'est pas rempli se déduit : l'adresse du titre, la description du
 * résumé puis du début de l'article, la couverture de la première image.
 *
 * Fichier pur : ni base ni réseau. Il sert au serveur (pages publiques) comme au
 * navigateur (aperçu dans l'éditeur).
 */
import { formatDansFuseau } from "@planner/lib/dates";
import {
  GABARIT_ARTICLE_DE_BASE,
  GABARIT_LISTE_DE_BASE,
  remplir,
  remplirListe,
  type Valeurs,
} from "@planner/lib/blog/gabarit";
import { echapper, enAdresse, enHtml, enTexteSimple, minutesDeLecture, raccourcir } from "@planner/lib/blog/mise-en-forme";
import { DESCRIPTION_GOOGLE_CONSEILLEE, type OptionsSiteWeb } from "@planner/lib/reseaux";

/** Un média de la publication, avec une adresse complète. */
export interface MediaArticle {
  id: string;
  url: string;
  /** « IMAGE », « VIDEO » ou « DOCUMENT ». */
  type: string;
  nom: string;
}

export interface DonneesArticle {
  /** Titre de la cible. */
  titre: string | null;
  options: OptionsSiteWeb | null | undefined;
  /** Texte de la publication pour ce canal : le résumé de l'article. */
  resume: string | null | undefined;
  medias: readonly MediaArticle[];
  /** Mise en ligne (ou date prévue, pour un aperçu). */
  date: Date;
  /** Fuseau du client : la date montrée est la sienne. */
  fuseau: string;
  /** Réécrit l'adresse des images du corps (une adresse du Planner devient complète). */
  imageDuCorps?: (adresse: string) => string;
}

export interface Article {
  titre: string;
  /** Fin de l'adresse : « mon-article ». */
  adresse: string;
  resume: string;
  /** Description pour Google et les réseaux (160 caractères au plus quand elle est déduite). */
  description: string;
  titreGoogle: string;
  categorie: string | null;
  /** Corps de l'article, en HTML sûr. */
  corpsHtml: string;
  image: { url: string; description: string } | null;
  minutes: number;
  date: Date;
  fuseau: string;
}

/** Fin d'adresse d'un article : celle qui est saisie, sinon celle que donne le titre. */
export function adresseArticle(titre: string | null | undefined, options: OptionsSiteWeb | null | undefined): string {
  return enAdresse(options?.adresse) || enAdresse(titre);
}

/** L'image de couverture : celle qui est choisie, sinon la première image de la publication. */
export function couvertureArticle(options: OptionsSiteWeb | null | undefined, medias: readonly MediaArticle[]): MediaArticle | null {
  const images = medias.filter((m) => m.type === "IMAGE");
  const choisie = options?.couverture ? images.find((m) => m.id === options.couverture?.mediaId) : undefined;
  return choisie ?? images[0] ?? null;
}

/** L'article complet, prêt à être posé dans un gabarit. */
export function construireArticle(donnees: DonneesArticle): Article {
  const options = donnees.options ?? {};
  const titre = (donnees.titre ?? "").trim();
  const resume = (donnees.resume ?? "").replace(/\s+/g, " ").trim();
  const corps = options.corps ?? "";
  const couverture = couvertureArticle(options, donnees.medias);
  const description =
    (options.descriptionGoogle ?? "").trim() ||
    raccourcir(resume || enTexteSimple(corps), DESCRIPTION_GOOGLE_CONSEILLEE);
  return {
    titre,
    adresse: adresseArticle(titre, options),
    resume: resume || raccourcir(enTexteSimple(corps), 220),
    description,
    titreGoogle: (options.titreGoogle ?? "").trim() || titre,
    categorie: (options.categorie ?? "").trim() || null,
    corpsHtml: enHtml(corps, { image: donnees.imageDuCorps }),
    image: couverture ? { url: couverture.url, description: (options.texteCouverture ?? "").trim() || titre } : null,
    minutes: minutesDeLecture(corps),
    date: donnees.date,
    fuseau: donnees.fuseau,
  };
}

/** Le blog d'un site, vu par les pages : où il vit, et avec quels gabarits. */
export interface Blog {
  /** Adresse publique de la rubrique, sans barre finale : `https://exemple.ch/actualites`. */
  adresse: string;
  nomSite?: string | null;
  gabaritArticle?: string | null;
  gabaritListe?: string | null;
}

/** Adresse publique d'un article : `https://exemple.ch/actualites/mon-article`. */
export function adressePublique(blog: Pick<Blog, "adresse">, adresse: string): string {
  return `${blog.adresse.replace(/\/+$/, "")}/${adresse}`;
}

function dateEcrite(date: Date, fuseau: string): string {
  return formatDansFuseau(date, fuseau, "d MMMM yyyy");
}

function dateIso(date: Date, fuseau: string): string {
  return formatDansFuseau(date, fuseau, "yyyy-MM-dd");
}

/** Les valeurs des repères d'un gabarit pour cet article. */
export function valeursArticle(article: Article, blog: Blog): Valeurs {
  return {
    titre: article.titre,
    titre_google: article.titreGoogle,
    description: article.description,
    resume: article.resume,
    corps: article.corpsHtml,
    categorie: article.categorie,
    image: article.image?.url,
    image_description: article.image?.description,
    date: dateEcrite(article.date, article.fuseau),
    date_iso: dateIso(article.date, article.fuseau),
    minutes: String(article.minutes),
    adresse: adressePublique(blog, article.adresse),
    rubrique: blog.adresse.replace(/\/+$/, ""),
    site: blog.nomSite ?? "",
  };
}

/** La page HTML d'un article. */
export function pageArticle(article: Article, blog: Blog): string {
  return remplir(blog.gabaritArticle?.trim() ? blog.gabaritArticle : GABARIT_ARTICLE_DE_BASE, valeursArticle(article, blog));
}

/** La page HTML qui liste les articles, du plus récent au plus ancien. */
export function pageListe(articles: readonly Article[], blog: Blog): string {
  const page: Valeurs = { rubrique: blog.adresse.replace(/\/+$/, ""), site: blog.nomSite ?? "" };
  const tries = [...articles].sort((a, b) => b.date.getTime() - a.date.getTime());
  return remplirListe(
    blog.gabaritListe?.trim() ? blog.gabaritListe : GABARIT_LISTE_DE_BASE,
    page,
    // Le corps entier n'a rien à faire dans une liste.
    tries.map((article) => ({ ...valeursArticle(article, blog), corps: "" })),
  );
}

/** Le plan du blog pour Google (sitemap) : la liste et chaque article. */
export function planDuBlog(articles: readonly Article[], blog: Blog): string {
  const rubrique = blog.adresse.replace(/\/+$/, "");
  const lignes = [
    `  <url><loc>${echapper(`${rubrique}/`)}</loc></url>`,
    ...articles.map(
      (article) =>
        `  <url><loc>${echapper(adressePublique(blog, article.adresse))}</loc><lastmod>${dateIso(article.date, article.fuseau)}</lastmod></url>`,
    ),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lignes.join("\n")}\n</urlset>\n`;
}

/** Page rendue quand l'adresse demandée ne correspond à aucun article. */
export function pageIntrouvable(blog: Blog): string {
  const rubrique = echapper(blog.adresse.replace(/\/+$/, ""));
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex">
  <title>Article introuvable</title>
  <style>body{margin:0;font-family:system-ui,sans-serif;color:#16203a;background:#f6f7fb;display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px}a{color:#1d4ed8;font-weight:700}</style>
</head>
<body>
  <main>
    <h1>Cet article n'existe pas (ou plus)</h1>
    <p><a href="${rubrique}/">Voir tous les articles</a></p>
  </main>
</body>
</html>
`;
}
