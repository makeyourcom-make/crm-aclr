/**
 * Retirer un article du blog d'un site (contrat, section 24).
 *
 * Un article est servi tant que sa cible est « publiée » avec l'identifiant
 * `blog:<fin d'adresse>`. Le retirer, c'est changer cet identifiant : la page
 * disparaît du site aussitôt, la publication garde sa trace. Pour corriger un
 * article en ligne : le retirer, dupliquer la publication, corriger, programmer.
 * La même adresse est alors libre pour la copie.
 *
 * Réservé à l'équipe, avec le droit d'écrire sur la publication.
 */
import { CODE_ARTICLE_RETIRE, PREFIXE_ARTICLE_RETIRE } from "@planner/lib/blog/codes";
import { adresseDepuisIdExterne, PREFIXE_ARTICLE } from "@planner/lib/blog/service";
import { formatLongDansFuseau } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { articleWordpress, retirerArticleWordpress } from "@planner/lib/wordpress/article";
import type { Transport } from "@planner/lib/wordpress/api";
import { lireConfigSite } from "@planner/lib/site/config";
import { estEquipe, exigerAccesPublication, type Acteur } from "@planner/lib/permissions";

export { CODE_ARTICLE_RETIRE, PREFIXE_ARTICLE_RETIRE };

export async function retirerArticle(acteur: Acteur, cibleId: string, maintenant: Date = new Date(), transport?: Transport): Promise<{ publicationId: string }> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Cette action est réservée à l'équipe.");
  const cible = cibleId
    ? await prisma.cible.findUnique({
        where: { id: cibleId },
        select: {
          id: true,
          statut: true,
          idExterne: true,
          publicationId: true,
          publication: { select: { marqueId: true, fuseau: true } },
          canal: { select: { reseau: true, libelle: true, configChiffree: true } },
        },
      })
    : null;
  if (!cible) throw new ErreurAcces("introuvable", "Cet article est introuvable ou n'est pas accessible avec ce compte.");
  await exigerAccesPublication(acteur, cible.publicationId, "ecriture");
  const surWordpress = articleWordpress(cible.idExterne);
  const adresse = cible.statut === "PUBLIE" ? (surWordpress?.adresse ?? adresseDepuisIdExterne(cible.idExterne)) : null;
  if (!adresse) throw new ErreurMetier("Cet article n'est pas en ligne sur le blog : il n'y a rien à retirer.");

  if (surWordpress) {
    const acces = lireConfigSite(cible.canal.configChiffree).wordpress;
    if (!acces) throw new ErreurMetier("Ce site WordPress n'est plus connecté : retire l'article dans l'administration du site, ou refais la connexion.");
    // Le site d'abord : si WordPress refuse, l'écran ne dit pas « retiré ».
    await retirerArticleWordpress(acces, surWordpress, transport);
  }

  const quand = formatLongDansFuseau(maintenant, cible.publication.fuseau);
  await prisma.$transaction(async (tx) => {
    // La condition protège d'un double clic : un seul retrait écrit.
    const ecrit = await tx.cible.updateMany({
      where: { id: cible.id, statut: "PUBLIE", idExterne: surWordpress ? cible.idExterne : { startsWith: PREFIXE_ARTICLE } },
      data: {
        idExterne: `${PREFIXE_ARTICLE_RETIRE}${adresse}`,
        urlPublique: null,
        erreurCode: CODE_ARTICLE_RETIRE,
        erreur: `Article retiré du site le ${quand}. Pour le remettre en ligne, corrigé ou non : duplique la publication et programme la copie.`,
      },
    });
    if (ecrit.count === 0) return;
    await tx.evenement.create({
      data: {
        publicationId: cible.publicationId,
        marqueId: cible.publication.marqueId,
        auteurId: acteur.type === "utilisateur" ? acteur.id : null,
        auteurNom: acteur.nom,
        action: "article.retire",
        detail: { cibleId: cible.id, canal: cible.canal.libelle, adresse },
      },
    });
  });
  return { publicationId: cible.publicationId };
}
