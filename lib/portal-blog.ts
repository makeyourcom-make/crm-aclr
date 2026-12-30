/**
 * « Mon blog » (espace client) : le planning des articles de l'année et leur
 * lecture avant la mise en ligne.
 *
 * Le plan vient de l'onglet « Marque » de la Production. Le client n'en voit que
 * les dates, les sujets et l'avancement : jamais les consignes internes
 * (attentes, mots-clés, « À ne pas toucher »).
 *
 * Cloisonnement : tout part des marques reliées aux entreprises de la session.
 */
import "server-only";

import { construireArticle, type Article } from "@planner/lib/blog/article";
import { prisma } from "@planner/lib/db";
import { adresseComplete } from "@planner/lib/moteur/contexte";
import { clePlanSite } from "@planner/lib/plan-site";
import { SchemaPlanSite, type LignePlan } from "@planner/lib/plan-site/regles";
import { lireOptions, texteEffectif } from "@planner/lib/reseaux";

import { marquesOuvertes } from "@/lib/portal-activites";
import { anneesDuPlan, etatBlog, lisible, type EtatBlog } from "@/lib/portal-blog-regles";
import type { PerimetreClient } from "@/lib/portal-groupe-regles";
import { marquesDuClient } from "@/lib/portal-statistiques";

export interface LigneBlog {
  id: string;
  /** AAAA-MM-JJ : la date de l'article s'il existe, sinon celle du plan. */
  date: string;
  titre: string;
  etat: EtatBlog;
  /** À ouvrir dans l'espace client ; null tant que l'article n'est pas lisible. */
  articleId: string | null;
  /** Adresse sur le site, une fois en ligne. */
  adresse: string | null;
}

export interface PlanningBlog {
  marqueId: string;
  marque: string;
  annees: string;
  lignes: LigneBlog[];
}

/** Un plan illisible ne cache pas ceux des autres sociétés. */
function lignesDuPlan(valeur: string): LignePlan[] {
  try {
    return SchemaPlanSite.parse(JSON.parse(valeur)).blog?.lignes ?? [];
  } catch (erreur) {
    console.error("[espace client : blog]", erreur);
    return [];
  }
}

async function plans(marqueIds: string[]): Promise<Map<string, LignePlan[]>> {
  const reglages = await prisma.reglage.findMany({
    where: { cle: { in: marqueIds.map(clePlanSite) } },
    select: { cle: true, valeur: true },
  });
  // Une société sans site n'a pas de plan : rien à lire, ce n'est pas une erreur.
  return new Map(
    marqueIds.map((id) => {
      const plan = reglages.find((r) => r.cle === clePlanSite(id));
      return [id, plan ? lignesDuPlan(plan.valeur) : []];
    }),
  );
}

/** La rubrique n'est proposée qu'à un client qui a un planning de blog. */
export async function aUnBlog(entreprises: PerimetreClient[]): Promise<boolean> {
  const marques = await marquesDuClient(entreprises);
  return [...(await plans(marques.map((m) => m.id))).values()].some((l) => l.length > 0);
}

export async function planningsBlog(entreprises: PerimetreClient[]): Promise<PlanningBlog[]> {
  const marques = await marquesOuvertes(entreprises);
  const parMarque = await plans(marques.map((m) => m.id));
  const ids = [...parMarque.values()].flat().flatMap((l) => l.publicationId ?? []);
  const articles = await prisma.publication.findMany({
    where: { id: { in: ids }, marqueId: { in: marques.map((m) => m.id) } },
    select: {
      id: true,
      marqueId: true,
      statut: true,
      validation: true,
      heureLocale: true,
      cibles: { where: { format: "ARTICLE" }, select: { titre: true, urlPublique: true }, take: 1 },
    },
  });
  return marques.flatMap((m) => {
    const lignes = parMarque.get(m.id) ?? [];
    if (lignes.length === 0) return [];
    return [
      {
        marqueId: m.id,
        marque: m.nom,
        annees: anneesDuPlan(lignes.map((l) => l.date)),
        lignes: lignes
          .map((l): LigneBlog => {
            const article = articles.find((a) => a.id === l.publicationId && a.marqueId === m.id) ?? null;
            const etat = etatBlog(l.sujet, article);
            const ouvert = lisible(etat);
            return {
              id: l.id,
              date: (ouvert && article?.heureLocale?.slice(0, 10)) || l.date,
              titre: (ouvert && article?.cibles[0]?.titre) || l.sujet,
              etat,
              articleId: ouvert && article ? article.id : null,
              adresse: etat === "en_ligne" ? (article?.cibles[0]?.urlPublique ?? null) : null,
            };
          })
          .sort((a, b) => a.date.localeCompare(b.date)),
      },
    ];
  });
}

export interface ArticleClient {
  article: Article;
  marque: string;
  etat: EtatBlog;
  adresse: string | null;
}

/** Un article à lire en entier. Null : il n'existe pas, il est à un autre client, ou il n'est pas prêt. */
export async function articleDuClient(entreprises: PerimetreClient[], publicationId: string): Promise<ArticleClient | null> {
  const marques = await marquesOuvertes(entreprises);
  const p = await prisma.publication.findFirst({
    where: { id: publicationId, marqueId: { in: marques.map((m) => m.id) }, cibles: { some: { format: "ARTICLE" } } },
    select: {
      marqueId: true,
      statut: true,
      validation: true,
      texte: true,
      fuseau: true,
      dateProgrammee: true,
      medias: { orderBy: { position: "asc" }, select: { media: { select: { id: true, url: true, type: true, nom: true } } } },
      cibles: {
        where: { format: "ARTICLE" },
        select: { titre: true, texte: true, options: true, publieLe: true, urlPublique: true },
        take: 1,
      },
    },
  });
  const cible = p?.cibles[0];
  if (!p || !cible) return null;
  const etat = etatBlog(cible.titre ?? "", p);
  if (!lisible(etat)) return null;
  return {
    article: construireArticle({
      titre: cible.titre,
      options: lireOptions(cible.options).siteWeb,
      resume: texteEffectif(p, cible),
      medias: p.medias.map(({ media }) => ({ ...media, url: adresseComplete(media.url) })),
      date: cible.publieLe ?? p.dateProgrammee ?? new Date(),
      fuseau: p.fuseau,
      imageDuCorps: adresseComplete,
    }),
    marque: marques.find((m) => m.id === p.marqueId)?.nom ?? "",
    etat,
    adresse: etat === "en_ligne" ? cible.urlPublique : null,
  };
}
