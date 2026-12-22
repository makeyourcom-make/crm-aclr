/**
 * Un article du Planner dans le blog d'un site WordPress (contrat, section 81).
 *
 * L'article naît en brouillon, reçoit ses images, puis est mis en ligne ou
 * laissé en brouillon selon le réglage du site. Un repère invisible
 * (`<!-- myc:… -->`) dit de quelle cible il vient : refaire l'envoi après une
 * coupure retrouve le même article au lieu d'en créer un second. Un article
 * complet n'est jamais réécrit : quelqu'un l'a peut-être corrigé dans WordPress.
 *
 * Seuls des articles et des images sont créés : ni page, ni réglage, ni rubrique.
 */
import { construireArticle } from "@planner/lib/blog/article";
import { ErreurMetier } from "@planner/lib/erreurs";
import { ErreurFournisseur, type ContexteCible, type ResultatPublication } from "@planner/lib/fournisseurs/types";
import { lireAdresse, ouvrir } from "@planner/lib/medias/import-url";
import { detecterFormat, MO, OCTETS_SIGNATURE } from "@planner/lib/medias/regles";
import { adresseComplete } from "@planner/lib/moteur/contexte";
import { appeler, ErreurWordpress, transportReel, type AccesWordpress, type Transport } from "@planner/lib/wordpress/api";
import { noterAccesPerdu } from "@planner/lib/wordpress/connexion";
import type { Arrivee } from "@planner/lib/wordpress/regles";

/** Début de l'identifiant d'un article posé dans WordPress : `wp:<numéro>:<fin d'adresse>`. */
const PREFIXE = "wp:";
export const CODE_BROUILLON_WORDPRESS = "BROUILLON_WORDPRESS";
const IMAGE_MAX = 15 * MO;
const IMAGES_DU_CORPS_MAX = 20;

export function articleWordpress(idExterne: string | null | undefined): { id: number; adresse: string } | null {
  const lu = /^wp:(\d+):(.+)$/.exec(idExterne ?? "");
  return lu ? { id: Number(lu[1]), adresse: lu[2] } : null;
}

interface Post {
  id: number;
  slug: string;
  status: string;
  link: string;
  content?: { raw?: string };
}
export type LireImage = (url: string) => Promise<{ donnees: Buffer; mime: string; extension: string }>;

const lireImageReelle: LireImage = async (url) => {
  const { corps } = await ouvrir(lireAdresse(url), {});
  const morceaux: Buffer[] = [];
  let taille = 0;
  for await (const m of corps as AsyncIterable<Buffer>) {
    taille += m.length;
    if (taille > IMAGE_MAX) {
      corps.destroy();
      throw new ErreurMetier("Une image de l'article dépasse 15 Mo : remplace-la par une version plus légère.");
    }
    morceaux.push(m);
  }
  const donnees = Buffer.concat(morceaux);
  const format = detecterFormat(donnees.subarray(0, OCTETS_SIGNATURE));
  if (!format || format.type !== "IMAGE") throw new ErreurMetier("Une image de l'article n'est pas lisible.");
  return { donnees, mime: format.mime, extension: format.extension };
};

export interface DependancesWordpress {
  transport?: Transport;
  lireImage?: LireImage;
}

const simple = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const enTexte = (html: string) => html.replace(/&amp;/g, "&").replace(/&#0?39;|&#8217;|&rsquo;/g, "'");

function refus(code: string, messageClair: string): ErreurFournisseur {
  return new ErreurFournisseur({ code, definitive: true, messageClair });
}

export async function poserArticleWordpress(
  ctx: ContexteCible,
  acces: AccesWordpress & { arrivee: Arrivee },
  adresse: string,
  { transport = transportReel, lireImage = lireImageReelle }: DependancesWordpress = {},
): Promise<ResultatPublication> {
  const wp = <T>(chemin: string, options?: Parameters<typeof appeler>[2]) => appeler<T>(acces, `wp/v2/${chemin}`, options, transport);
  const repere = `<!-- myc:${ctx.cible.id} -->`;
  const enCours = `<!-- myc-en-cours:${ctx.cible.id} -->`;

  try {
    const tousEtats = { slug: adresse, context: "edit", status: "publish,future,draft,pending,private" };
    const [posts, pages] = await Promise.all([wp<Post[]>("posts", { params: tousEtats }), wp<Post[]>("pages", { params: tousEtats })]);
    const aNous = posts.find((p) => p.content?.raw?.includes(repere) || p.content?.raw?.includes(enCours));
    if (!aNous && (posts.length > 0 || pages.length > 0)) {
      throw refus("ADRESSE_DEJA_PRISE", `Le site a déjà une page ou un article à l'adresse « …/${adresse} ». Change la fin de l'adresse de cet article dans les réglages du site web, puis relance la publication.`);
    }
    let post = aNous ?? null;

    if (!post?.content?.raw?.includes(repere)) {
      post ??= await wp<Post>("posts", { json: { status: "draft", slug: adresse, title: ctx.cible.titre?.trim(), content: enCours } });
      const article = construireArticle({
        titre: ctx.cible.titre,
        options: ctx.cible.options.siteWeb,
        resume: ctx.texte,
        medias: ctx.medias,
        date: ctx.maintenant,
        fuseau: ctx.publication.fuseau,
        imageDuCorps: adresseComplete,
      });

      const deposer = async (url: string, description: string, nom: string) => {
        const image = await lireImage(url);
        const media = await wp<{ id: number; source_url: string }>("media", { fichier: { nom: `${nom}.${image.extension}`, mime: image.mime, donnees: image.donnees } });
        if (description) await wp(`media/${media.id}`, { json: { alt_text: description } });
        return media;
      };
      const couverture = article.image ? await deposer(article.image.url, article.image.description, adresse) : null;

      // Les images du corps sont rangées sur le site : elles restent même si le Planner change.
      let corps = article.corpsHtml;
      const images = [...corps.matchAll(/<img src="([^"]+)" alt="([^"]*)"/g)].filter((m) => new URL(enTexte(m[1]), acces.origine).origin !== acces.origine);
      if (images.length > IMAGES_DU_CORPS_MAX) throw refus("TROP_D_IMAGES", `Cet article a plus de ${IMAGES_DU_CORPS_MAX} images : retires-en, puis relance la publication.`);
      for (const [rang, m] of images.entries()) {
        const media = await deposer(enTexte(m[1]), enTexte(m[2]), `${adresse}-${rang + 1}`);
        corps = corps.split(`src="${m[1]}"`).join(`src="${encodeURI(decodeURI(media.source_url)).replace(/"/g, "%22")}"`);
      }

      // Rubrique : seulement si elle existe déjà sur le site.
      let rubrique: number | undefined;
      if (article.categorie) {
        const trouvees = await wp<{ id: number; name: string }[]>("categories", { params: { search: article.categorie, per_page: "100" } });
        rubrique = trouvees.find((c) => simple(enTexte(c.name)) === simple(article.categorie ?? ""))?.id;
      }

      // Titre et description Google : lus par Yoast quand le site l'a. Un refus n'empêche pas l'article.
      await wp(`posts/${post.id}`, {
        json: { meta: { ...(ctx.cible.options.siteWeb?.titreGoogle?.trim() ? { _yoast_wpseo_title: article.titreGoogle } : {}), _yoast_wpseo_metadesc: article.description } },
      }).catch((e: unknown) => {
        if (!(e instanceof ErreurWordpress) || e.acces || e.passagere) throw e;
      });

      post = await wp<Post>(`posts/${post.id}`, {
        json: {
          title: article.titre,
          excerpt: article.resume,
          content: `${repere}\n${corps}`,
          ...(couverture ? { featured_media: couverture.id } : {}),
          ...(rubrique ? { categories: [rubrique] } : {}),
        },
      });
    }

    const idExterne = `${PREFIXE}${post.id}:${adresse}`;
    if (acces.arrivee === "publie" && post.status !== "publish") {
      post = await wp<Post>(`posts/${post.id}`, { json: { status: "publish", slug: adresse } });
      if (post.status !== "publish") throw refus("WORDPRESS_PAS_EN_LIGNE", "WordPress a gardé l'article sans le mettre en ligne : regarde-le dans l'administration du site.");
    }
    if (post.status === "publish") {
      return { statut: "PUBLIE", idExterne, urlPublique: post.link, note: `Article en ligne à l'adresse ${post.link}.` };
    }
    return {
      statut: "A_PUBLIER_MANUELLEMENT",
      idExterne,
      codeNote: CODE_BROUILLON_WORDPRESS,
      note: `L'article est prêt en brouillon dans WordPress. Relis-le et publie-le ici : ${acces.origine}/wp-admin/post.php?post=${post.id}&action=edit`,
    };
  } catch (erreur) {
    if (erreur instanceof ErreurFournisseur) throw erreur;
    if (erreur instanceof ErreurWordpress) {
      if (erreur.acces) await noterAccesPerdu(ctx.canal.id);
      throw new ErreurFournisseur({
        code: erreur.acces ? "WORDPRESS_ACCES" : "WORDPRESS_ERREUR",
        definitive: !erreur.passagere,
        messageClair: `${erreur.message}${erreur.acces ? " Refais la connexion dans la fiche du client, puis relance la publication." : ""}`,
        detail: `${erreur.statut} ${erreur.code}`.trim(),
      });
    }
    if (erreur instanceof ErreurMetier) throw refus("WORDPRESS_ARTICLE", erreur.message);
    throw erreur;
  }
}

/** Remet un article en brouillon (jamais effacé) et libère son adresse pour la version corrigée. */
export async function retirerArticleWordpress(acces: AccesWordpress, article: { id: number; adresse: string }, transport: Transport = transportReel): Promise<void> {
  try {
    await appeler(acces, `wp/v2/posts/${article.id}`, { json: { status: "draft", slug: `${article.adresse}-retire-${article.id}` } }, transport);
  } catch (erreur) {
    // Déjà effacé dans WordPress : il n'est plus sur le site, c'est ce qui est demandé.
    if (erreur instanceof ErreurWordpress && erreur.code === "rest_post_invalid_id") return;
    throw erreur;
  }
}
