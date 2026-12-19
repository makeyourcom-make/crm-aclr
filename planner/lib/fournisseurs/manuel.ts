/**
 * Fournisseur MANUEL : à l'heure prévue, l'auteur de la publication reçoit par
 * e-mail tout ce qu'il faut pour publier à la main (texte, médias, canal). La
 * cible passe « à publier à la main » ; une personne clique ensuite sur
 * « Marquer comme publiée ».
 *
 * Destinataires : l'auteur s'il fait toujours partie de l'équipe et que son
 * compte est actif, sinon les administrateurs actifs.
 */
import { formatLongDansFuseau } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { emailRappelPublicationManuelle } from "@planner/lib/emails";
import type {
  ContexteCible,
  FournisseurPublication,
  ResultatPublication,
} from "@planner/lib/fournisseurs/types";
import { LIBELLES_FORMAT, LIBELLES_RESEAU } from "@planner/lib/labels";
import { envoyerEmail } from "@planner/lib/mailer";
import { lienPublicationEquipe } from "@planner/lib/notifications";
import { reglagesAFaireALaMain, RESEAUX } from "@planner/lib/reseaux";

async function destinataires(creeParId: string | null): Promise<{ nom: string; email: string }[]> {
  if (creeParId) {
    const auteur = await prisma.user.findUnique({
      where: { id: creeParId },
      select: { nom: true, email: true, actif: true, role: true },
    });
    if (auteur && auteur.actif && auteur.role !== "CLIENT") {
      return [{ nom: auteur.nom, email: auteur.email }];
    }
  }
  return prisma.user.findMany({
    where: { role: "ADMIN", actif: true },
    orderBy: { createdAt: "asc" },
    select: { nom: true, email: true },
  });
}

export const fournisseurManuel: FournisseurPublication = {
  id: "MANUEL",
  nom: "Publication à la main",
  delaiPreparationMinutes: 0,
  reseaux: ["FACEBOOK", "INSTAGRAM", "LINKEDIN", "TIKTOK", "YOUTUBE", "GBP", "SITE_WEB"],
  // Un second rappel par e-mail ne publie rien : reprendre est sans danger.
  repriseSansRisque: true,

  async etat() {
    return { pret: true };
  },

  async publier(ctx: ContexteCible): Promise<ResultatPublication> {
    const reseau = LIBELLES_RESEAU[ctx.canal.reseau];
    const avecCommentaire = RESEAUX[ctx.canal.reseau].premierCommentaire && ctx.cible.format !== "STORY";
    let remis = 0;
    try {
      for (const personne of await destinataires(ctx.publication.creeParId)) {
        const email = emailRappelPublicationManuelle({
          nom: personne.nom,
          marque: ctx.marque.nom,
          publication: {
            nom: ctx.publication.nom,
            quand: formatLongDansFuseau(ctx.publication.dateProgrammee, ctx.publication.fuseau),
            reseaux: reseau,
            texte: ctx.texte,
          },
          reseau,
          canal: ctx.canal.libelle,
          format: LIBELLES_FORMAT[ctx.cible.format],
          titre: ctx.cible.titre,
          texte: ctx.textePublie ? ctx.texte : "",
          medias: ctx.medias.map((m) => ({ nom: m.nom, url: m.url })),
          reglages: reglagesAFaireALaMain(ctx.canal.reseau, ctx.cible.format, ctx.cible.options),
          premierCommentaire: avecCommentaire ? ctx.publication.premierCommentaire : null,
          lien: lienPublicationEquipe(ctx.publication.id),
        });
        const envoi = await envoyerEmail({ a: personne.email, ...email });
        if (envoi.ok) remis += 1;
      }
    } catch (erreur) {
      // Le rappel est un confort : la cible reste visible « à publier à la main ».
      console.error("[fournisseur manuel] rappel non envoyé", erreur);
    }

    if (remis > 0) return { statut: "A_PUBLIER_MANUELLEMENT" };
    return {
      statut: "A_PUBLIER_MANUELLEMENT",
      codeNote: "RAPPEL_NON_ENVOYE",
      note: "Le rappel par e-mail n'a pas pu être envoyé. Cette publication reste à publier à la main : publie-la sur le réseau, puis marque-la comme publiée.",
    };
  },
};
