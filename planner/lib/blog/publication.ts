/**
 * Mise en ligne d'un article sur le blog d'un site (contrat, section 24).
 *
 * Un site WordPress relié reçoit l'article dans son propre blog
 * (lib/wordpress/article.ts, section 81). Pour les autres, mettre un article en
 * ligne ne demande aucun appel vers l'extérieur : le Planner sert lui-même les pages du blog (lib/blog/service.ts). Il suffit que
 * la cible devienne « publiée » avec l'identifiant `blog:<fin d'adresse>` ;
 * c'est ce que rend `mettreEnLigneArticle`, et c'est le moteur qui l'écrit.
 *
 * De A à Z, ou un refus clair : un blog pas réglé, un article sans titre ou
 * sans corps, ou une adresse déjà prise donnent une erreur qui dit quoi faire.
 * Jamais de rappel « à faire à la main ».
 */
import { adresseArticle, adressePublique } from "@planner/lib/blog/article";
import { adresseDejaPrise, adresseDepuisIdExterne, blogDuCanal, idExterneArticle } from "@planner/lib/blog/service";
import { prisma } from "@planner/lib/db";
import { hebergementsDesSites } from "@planner/lib/hebergement";
import { lireConfigSite, type ConfigSite } from "@planner/lib/site/config";
import { articleWordpress, poserArticleWordpress, type DependancesWordpress } from "@planner/lib/wordpress/article";
import { ErreurFournisseur, type ContexteCible, type ResultatPublication } from "@planner/lib/fournisseurs/types";

/** Code de la note d'un essai à blanc : l'article est prêt, il n'a pas été mis en ligne. */
export const CODE_ESSAI_BLOG = "ESSAI_BLOG";

function refus(code: string, messageClair: string): ErreurFournisseur {
  return new ErreurFournisseur({ code, definitive: true, messageClair });
}

/**
 * Ce qu'il faut pour mettre l'article d'une cible en ligne. Lève
 * `ErreurFournisseur` (définitive) quand il manque quelque chose.
 */
export async function preparerArticle(ctx: ContexteCible): Promise<{ adresse: string; urlPublique: string | null; wordpress: ConfigSite["wordpress"] }> {
  const canal = await prisma.canal.findUnique({ where: { id: ctx.canal.id }, select: { configChiffree: true } });
  const wordpress = lireConfigSite(canal?.configChiffree).wordpress;
  if (!wordpress && (await hebergementsDesSites([ctx.canal.id])).get(ctx.canal.id)?.plateforme === "wordpress") {
    throw refus(
      "WORDPRESS_NON_RELIE",
      `Le site « ${ctx.canal.libelle} » est un WordPress qui n'est pas encore connecté : l'article n'y est pas. Ouvre la fiche du client, onglet « Canaux », bouton « Connecter WordPress », puis relance la publication.`,
    );
  }
  if (wordpress?.aRefaire) {
    throw refus("WORDPRESS_ACCES", `La connexion à WordPress de « ${ctx.canal.libelle} » est à refaire : ouvre la fiche du client, onglet « Canaux », puis relance la publication.`);
  }
  const trouve = wordpress ? null : await blogDuCanal(ctx.canal.id);
  if (!trouve && !wordpress) {
    throw refus(
      "BLOG_NON_REGLE",
      `Le blog de « ${ctx.canal.libelle} » n'est pas réglé : le Planner ne sait pas où mettre cet article. Ouvre la fiche du client, onglet « Canaux », bouton « Régler le blog », puis relance la publication.`,
    );
  }
  const titre = (ctx.cible.titre ?? "").trim();
  if (!titre) {
    throw refus("ARTICLE_SANS_TITRE", "Cet article n'a pas de titre : écris-le dans le champ « Titre » du site web, puis relance la publication.");
  }
  if (!(ctx.cible.options.siteWeb?.corps ?? "").trim()) {
    throw refus("ARTICLE_VIDE", "Cet article n'a pas de corps : écris-le dans les réglages du site web, puis relance la publication.");
  }
  // Un article déjà en ligne garde son adresse, même si son titre a changé depuis.
  const adresse = adresseDepuisIdExterne(ctx.cible.idExterne) ?? articleWordpress(ctx.cible.idExterne)?.adresse ?? adresseArticle(titre, ctx.cible.options.siteWeb);
  if (!adresse) {
    throw refus(
      "ARTICLE_SANS_ADRESSE",
      "Le Planner n'arrive pas à tirer une adresse du titre de cet article. Écris la fin de l'adresse dans les réglages du site web (des lettres sans accent, des chiffres et des tirets), puis relance la publication.",
    );
  }
  // Sur WordPress, c'est le site lui-même qui dit si l'adresse est libre.
  if (!wordpress && await adresseDejaPrise(ctx.canal.id, adresse, ctx.cible.id)) {
    throw refus(
      "ADRESSE_DEJA_PRISE",
      `Un autre article est déjà en ligne à l'adresse « …/${adresse} ». Change la fin de l'adresse de cet article dans les réglages du site web, puis relance la publication.`,
    );
  }
  return { adresse, urlPublique: trouve ? adressePublique(trouve.blog, adresse) : null, wordpress };
}

/**
 * Met l'article d'une cible en ligne. En essai à blanc (mode « brouillon » ou
 * canal réglé « essai »), tout est vérifié mais rien n'est mis en ligne.
 */
export async function mettreEnLigneArticle(ctx: ContexteCible, dependances: DependancesWordpress = {}): Promise<ResultatPublication> {
  const { adresse, urlPublique, wordpress } = await preparerArticle(ctx);
  const canal = await prisma.canal.findUnique({ where: { id: ctx.canal.id }, select: { aBlanc: true } });
  if (ctx.mode !== "reel" || canal?.aBlanc === true) {
    return {
      statut: "A_PUBLIER_MANUELLEMENT",
      codeNote: CODE_ESSAI_BLOG,
      note: `Essai à blanc : l'article est prêt et serait ${urlPublique ? `en ligne à l'adresse ${urlPublique}` : "envoyé dans WordPress"}, mais il n'a pas été mis en ligne. Rien n'est à faire à la main : programme-le à nouveau hors essai pour le publier.`,
    };
  }
  if (wordpress) return poserArticleWordpress(ctx, wordpress, adresse, dependances);
  return {
    statut: "PUBLIE",
    idExterne: idExterneArticle(adresse),
    urlPublique,
    note: `Article en ligne à l'adresse ${urlPublique}.`,
  };
}
