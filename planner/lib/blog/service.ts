/**
 * Le blog d'un site, servi par le Planner (contrat, section 24).
 *
 * Le Planner garde les articles et fabrique leurs pages. Le site du client les
 * montre sous sa propre adresse (`https://exemple.ch/actualites/…`) grâce à une
 * règle posée une fois sur le site : elle relaie cette adresse vers
 * `<Planner>/blog/<canal>/…`. Rien n'est jamais envoyé sur le site.
 *
 * Un article est en ligne quand sa cible est « publiée » sur un canal « site
 * web » dont le blog est réglé, et qu'elle porte l'identifiant `blog:<adresse>`
 * posé par la mise en ligne. Retirer l'article, c'est changer cet état : la
 * page disparaît aussitôt.
 *
 *   blogDuCanal        les réglages du blog d'un canal (null s'il n'en a pas)
 *   articlesEnLigne    les articles en ligne d'un canal
 *   repondreBlog       la page à rendre pour une adresse du blog
 *   apercuArticle      la page d'un article pas encore en ligne (équipe et client)
 */
import {
  adresseArticle,
  construireArticle,
  pageArticle,
  pageIntrouvable,
  pageListe,
  planDuBlog,
  type Article,
  type Blog,
} from "@planner/lib/blog/article";
import { prisma } from "@planner/lib/db";
import { ErreurAcces } from "@planner/lib/erreurs";
import { adresseComplete } from "@planner/lib/moteur/contexte";
import { exigerAccesPublication, type Acteur } from "@planner/lib/permissions";
import { lireOptions, texteEffectif } from "@planner/lib/reseaux";
import { lireConfigSite, type ReglagesBlog } from "@planner/lib/site/config";

/** Début de l'identifiant d'un article en ligne (`Cible.idExterne`). */
export const PREFIXE_ARTICLE = "blog:";

/** Au plus ce nombre d'articles dans la liste et dans le plan : au-delà, les plus anciens restent en ligne mais n'y figurent plus. */
export const ARTICLES_LISTES_MAX = 300;

export function idExterneArticle(adresse: string): string {
  return `${PREFIXE_ARTICLE}${adresse}`;
}

/** La fin d'adresse d'un article en ligne, lue dans son identifiant ; null si ce n'en est pas un. */
export function adresseDepuisIdExterne(idExterne: string | null | undefined): string | null {
  return idExterne?.startsWith(PREFIXE_ARTICLE) ? idExterne.slice(PREFIXE_ARTICLE.length) || null : null;
}

export interface BlogDuCanal {
  canal: { id: string; marqueId: string; libelle: string; actif: boolean };
  blog: ReglagesBlog;
}

/** Les réglages du blog d'un canal « site web » ; null si le canal n'existe pas ou n'a pas de blog. */
export async function blogDuCanal(canalId: string): Promise<BlogDuCanal | null> {
  if (!canalId || canalId.length > 80) return null;
  const canal = await prisma.canal.findUnique({
    where: { id: canalId },
    select: { id: true, marqueId: true, libelle: true, actif: true, reseau: true, configChiffree: true },
  });
  if (!canal || canal.reseau !== "SITE_WEB") return null;
  const { blog, wordpress } = lireConfigSite(canal.configChiffree);
  return blog && !wordpress ? { canal: { id: canal.id, marqueId: canal.marqueId, libelle: canal.libelle, actif: canal.actif }, blog } : null;
}

const SELECTION_ARTICLE = {
  id: true,
  titre: true,
  texte: true,
  options: true,
  publieLe: true,
  idExterne: true,
  publication: {
    select: {
      id: true,
      texte: true,
      fuseau: true,
      dateProgrammee: true,
      medias: {
        orderBy: { position: "asc" },
        select: { media: { select: { id: true, url: true, type: true, nom: true } } },
      },
    },
  },
} as const;

interface CibleLue {
  id: string;
  titre: string | null;
  texte: string | null;
  options: unknown;
  publieLe: Date | null;
  idExterne: string | null;
  publication: {
    id: string;
    texte: string;
    fuseau: string;
    dateProgrammee: Date | null;
    medias: { media: { id: string; url: string; type: string; nom: string } }[];
  };
}

function versArticle(cible: CibleLue, maintenant: Date): Article {
  const options = lireOptions(cible.options).siteWeb;
  const article = construireArticle({
    titre: cible.titre,
    options,
    resume: texteEffectif(cible.publication, cible),
    medias: cible.publication.medias.map(({ media }) => ({ ...media, url: adresseComplete(media.url) })),
    date: cible.publieLe ?? cible.publication.dateProgrammee ?? maintenant,
    fuseau: cible.publication.fuseau,
    imageDuCorps: adresseComplete,
  });
  // L'adresse d'un article en ligne est celle qu'il avait à sa mise en ligne : elle ne change plus.
  return { ...article, adresse: adresseDepuisIdExterne(cible.idExterne) ?? article.adresse };
}

/** Les articles en ligne d'un canal, du plus récent au plus ancien. */
export async function articlesEnLigne(canalId: string, maintenant: Date = new Date()): Promise<Article[]> {
  const cibles = await prisma.cible.findMany({
    where: { canalId, statut: "PUBLIE", idExterne: { startsWith: PREFIXE_ARTICLE } },
    select: SELECTION_ARTICLE,
    orderBy: { publieLe: "desc" },
    take: ARTICLES_LISTES_MAX,
  });
  return cibles.map((cible) => versArticle(cible, maintenant));
}

/** Un article en ligne, par sa fin d'adresse. */
export async function articleEnLigne(canalId: string, adresse: string, maintenant: Date = new Date()): Promise<Article | null> {
  const cible = await prisma.cible.findFirst({
    where: { canalId, statut: "PUBLIE", idExterne: idExterneArticle(adresse) },
    select: SELECTION_ARTICLE,
  });
  return cible ? versArticle(cible, maintenant) : null;
}

/** Une fin d'adresse est-elle déjà prise par un autre article en ligne de ce canal ? */
export async function adresseDejaPrise(canalId: string, adresse: string, saufCibleId?: string): Promise<boolean> {
  const autre = await prisma.cible.findFirst({
    where: {
      canalId,
      statut: "PUBLIE",
      idExterne: idExterneArticle(adresse),
      ...(saufCibleId ? { id: { not: saufCibleId } } : {}),
    },
    select: { id: true },
  });
  return autre !== null;
}

export interface ReponseBlog {
  statut: 200 | 404;
  type: "text/html; charset=utf-8" | "application/xml; charset=utf-8";
  corps: string;
}

const HTML = "text/html; charset=utf-8" as const;

function versBlog(blog: ReglagesBlog): Blog {
  return { adresse: blog.adresse, nomSite: blog.nomSite, gabaritArticle: blog.gabaritArticle, gabaritListe: blog.gabaritListe };
}

/**
 * La page à rendre pour une adresse du blog : la liste (aucun segment),
 * `sitemap.xml`, ou un article par sa fin d'adresse. Rend null si le canal n'a
 * pas de blog (ou n'est plus actif) : l'appelant répond alors « introuvable »
 * sans rien dire du canal.
 */
export async function repondreBlog(canalId: string, chemin: readonly string[], maintenant: Date = new Date()): Promise<ReponseBlog | null> {
  const trouve = await blogDuCanal(canalId);
  if (!trouve || !trouve.canal.actif) return null;
  const blog = versBlog(trouve.blog);
  const segments = chemin.filter((s) => s !== "" && s !== "index.html");

  if (segments.length === 0) {
    return { statut: 200, type: HTML, corps: pageListe(await articlesEnLigne(canalId, maintenant), blog) };
  }
  if (segments.length === 1 && segments[0] === "sitemap.xml") {
    return { statut: 200, type: "application/xml; charset=utf-8", corps: planDuBlog(await articlesEnLigne(canalId, maintenant), blog) };
  }
  if (segments.length === 1 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(segments[0])) {
    const article = await articleEnLigne(canalId, segments[0], maintenant);
    if (article) return { statut: 200, type: HTML, corps: pageArticle(article, blog) };
  }
  return { statut: 404, type: HTML, corps: pageIntrouvable(blog) };
}

export interface ApercuArticle {
  /** La page entière, comme elle sera en ligne. */
  page: string;
  /** Adresse qu'aura (ou qu'a) l'article sur le site ; null tant que le blog du site n'est pas réglé. */
  adressePublique: string | null;
}

/**
 * La page d'un article tel qu'il sera en ligne, pour une publication qui a une
 * cible « site web » (en ligne ou non). Sans blog réglé, la page de base du
 * Planner est utilisée. Lève `ErreurAcces` si la publication est hors de portée
 * ou n'a pas d'article.
 */
export async function apercuArticle(acteur: Acteur, publicationId: string, maintenant: Date = new Date()): Promise<ApercuArticle> {
  // Un brouillon reste « introuvable » pour un client, comme partout ailleurs.
  await exigerAccesPublication(acteur, publicationId, "lecture");
  const cible = await prisma.cible.findFirst({
    where: { publicationId, canal: { reseau: "SITE_WEB" } },
    select: { ...SELECTION_ARTICLE, canal: { select: { configChiffree: true, urlPublique: true } } },
  });
  if (!cible) throw new ErreurAcces("introuvable", "Cette publication n'a pas d'article pour un site web.");

  const config = lireConfigSite(cible.canal.configChiffree);
  // Sur WordPress, la page est celle du thème du site : l'aperçu montre le texte, sans promettre d'adresse.
  const regle = config.wordpress ? undefined : config.blog;
  const article = versArticle(cible, maintenant);
  const adresse = article.adresse || adresseArticle(cible.titre, lireOptions(cible.options).siteWeb) || "article";
  const blog: Blog = regle ? versBlog(regle) : { adresse: (cible.canal.urlPublique ?? "https://exemple.ch").replace(/\/+$/, "") + "/actualites" };
  return {
    page: pageArticle({ ...article, adresse }, blog),
    adressePublique: regle ? `${regle.adresse.replace(/\/+$/, "")}/${adresse}` : null,
  };
}
