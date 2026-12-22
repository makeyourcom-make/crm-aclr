/**
 * Fournisseur SITE : le blog d'un site, servi par le Planner (contrat, section 24).
 *
 * À l'heure prévue, l'article passe « en ligne » : le Planner sert sa page, et
 * le site du client la montre sous sa propre adresse par la règle de relais
 * posée une fois chez son hébergeur. Aucun appel extérieur, aucun secret du
 * site : tout se joue dans la base du Planner. Exception : un site WordPress
 * relié reçoit l'article dans son propre blog (section 81).
 *
 *   mode « reel »       : l'article est en ligne ;
 *   mode « brouillon » ou canal « à l'essai » : tout est contrôlé, rien n'est
 *                         en ligne, la cible reste à finir (essai à blanc) ;
 *   mode « simulation » : ce fournisseur n'est jamais appelé (garde-fou du registre).
 *
 * Un canal de site passe sur ce fournisseur quand son blog est réglé, et revient
 * à la main quand le blog est retiré (`modifierConfigSite`, lib/site/config.ts).
 */
import { mettreEnLigneArticle } from "@planner/lib/blog/publication";
import type { FournisseurPublication } from "@planner/lib/fournisseurs/types";

export const fournisseurSite: FournisseurPublication = {
  id: "SITE",
  nom: "Blog du site",
  delaiPreparationMinutes: 0,
  reseaux: ["SITE_WEB"],
  // Mettre en ligne deux fois le même article ne crée rien de plus (WordPress : repère de la cible) : reprendre est sans danger.
  repriseSansRisque: true,

  async etat() {
    return { pret: true };
  },

  publier: (ctx) => mettreEnLigneArticle(ctx),
};
