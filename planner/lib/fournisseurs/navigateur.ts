/**
 * Fournisseur NAVIGATEUR : publication par une fenêtre de navigateur connectée
 * (contrat, section 14).
 *
 * Ce fournisseur ne pilote aucune fenêtre lui-même. Il dépose un travail dans
 * la file du poste de publication (`travaux_poste`) ; le poste vient le
 * chercher, le fait à l'heure dans la fenêtre du compte, et rend son résultat.
 * Le moteur lit ce résultat à ses passages suivants (`verifier`).
 *
 *   mode « brouillon » : essai à blanc — tout est rempli, le bouton final n'est pas cliqué ;
 *   mode « reel »      : publication réelle ;
 *   mode « simulation » : ce fournisseur n'est jamais appelé (garde-fou du registre).
 *
 * Une fiche Google (GBP) ne passe jamais par le poste : Google refuse les fenêtres
 * pilotées. Son post va à l'extension du vrai Chrome (contrat, section 35).
 *
 * Un post LinkedIn ou TikTok est remis jusqu'à trois jours à l'avance, pour que la fenêtre le programme
 * chez le réseau même (contrat, sections 37 et 38).
 *
 * La mise en file est idempotente (une ligne par cible et par essai) : refaire
 * `publier` après une réponse perdue ne crée jamais de second travail.
 */
import { Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import {
  AVANCE_FICHE_GOOGLE_MINUTES,
  CODE_RETRAIT_A_LA_MAIN,
  CONFIRMATION_FICHE_GOOGLE_MINUTES,
  deposerPostGoogle,
  retirerPostGoogle,
  verifierPostGoogle,
} from "@planner/lib/fiches-google/envoi";
import {
  CODE_A_VERIFIER,
  CODE_FENETRE_ECHEC,
  ErreurFournisseur,
  type ContexteCible,
  type EtatDuFournisseur,
  type FournisseurPublication,
  type ResultatPublication,
  type ResultatVerification,
} from "@planner/lib/fournisseurs/types";
import { etatPoste, RESEAUX_FENETRE, type ChargePublication } from "@planner/lib/poste";
import {
  AVANCE_FENETRE_MINUTES,
  chargeDe,
  CONFIRMATION_FENETRE_MINUTES,
  FORMAT_CONFIRMER,
  FORMAT_PROGRAMMER,
  programmableEnAvance,
  RETARD_MAX_MINUTES,
} from "@planner/lib/poste/avance";
import { CODE_ATTENTE_FENETRE, CODE_DEPART_A_L_HEURE, CODE_PROGRAMME_RESEAU, RESEAUX_EN_AVANCE } from "@planner/lib/poste/codes";
import { fenetreDeRelais } from "@planner/lib/poste/relais";
import { inviterApresLaFenetre, pagesAInviter } from "@planner/lib/fournisseurs/invitation-reel";
import { imageChoisie } from "@planner/lib/fournisseurs/image-choisie";
import { optionsDisponibles } from "@planner/lib/reseaux";

export const CODE_INTERVENTION = "INTERVENTION";
export const CODE_ESSAI_A_BLANC = "ESSAI_A_BLANC";

const MINUTE = 60_000;

const POSTE_ARRETE =
  "Le poste de publication ne répond pas : l'ordinateur qui porte les fenêtres est éteint, en veille, ou le poste n'est pas lancé. Rallume-le et lance « npm run poste ».";

async function etat(): Promise<EtatDuFournisseur> {
  const poste = await etatPoste();
  if (poste.enLigne) return { pret: true };
  return {
    pret: false,
    raison: poste.vuLe
      ? POSTE_ARRETE
      : "Le poste de publication n'a encore jamais été lancé sur cet ordinateur (« npm run poste »).",
  };
}

async function publier(ctx: ContexteCible): Promise<ResultatPublication> {
  if (ctx.canal.reseau === "GBP") return deposerPostGoogle(ctx);
  const lu = await prisma.canal.findUnique({
    where: { id: ctx.canal.id },
    select: {
      identifiantExterne: true,
      urlPublique: true,
      aBlanc: true,
      marqueId: true,
      reseau: true,
      session: { select: { id: true, statut: true, libelle: true } },
    },
  });
  // Un canal relayé (compte réglé sur Meta) passe par sa fenêtre de complément, sinon, pour une page
  // Facebook, par la fenêtre connectée du client.
  const canal = lu
    ? { ...lu, session: lu.session ?? (await fenetreDeRelais(lu.marqueId, lu.reseau)) }
    : null;
  if (!canal?.session) {
    throw new ErreurFournisseur({
      code: "SANS_FENETRE",
      definitive: true,
      messageClair:
        "Aucune fenêtre connectée n'est rattachée à ce canal. Ouvre « Connexions », rattache le canal à une fenêtre, puis relance l'envoi.",
    });
  }
  if (canal.session.statut !== "CONNECTE") {
    throw new ErreurFournisseur({
      code: "FENETRE_DECONNECTEE",
      definitive: true,
      messageClair: `La fenêtre « ${canal.session.libelle} » n'est pas connectée. Ouvre « Connexions », reconnecte-toi dans la fenêtre, puis relance l'envoi.`,
    });
  }
  // Remis d'avance, l'envoi attend dans la file que l'ordinateur soit rallumé.
  const deposable = RESEAUX_EN_AVANCE[ctx.canal.reseau];
  const enAvance = deposable !== undefined && ctx.publication.dateProgrammee.getTime() - ctx.maintenant.getTime() > 5 * MINUTE;
  const poste = enAvance ? null : await etatPoste(ctx.maintenant);
  if (poste && !poste.enLigne) {
    // Passager : le moteur réessaiera, puis signalera l'échec si le poste ne revient pas.
    throw new ErreurFournisseur({ code: "POSTE_ARRETE", definitive: false, messageClair: POSTE_ARRETE });
  }

  const charge: ChargePublication = {
    cibleId: ctx.cible.id,
    publicationId: ctx.publication.id,
    marque: ctx.marque.nom,
    compte: {
      libelle: ctx.canal.libelle,
      identifiant: canal.identifiantExterne,
      url: canal.urlPublique,
      sousType: ctx.canal.sousType,
    },
    format: ctx.cible.format,
    texte: ctx.textePublie ? ctx.texte : "",
    textePublie: ctx.textePublie,
    titre: ctx.cible.titre,
    options: ctx.cible.options as unknown as Prisma.JsonValue,
    premierCommentaire: ctx.publication.premierCommentaire,
    medias: ctx.medias.map((m) => ({ id: m.id, nom: m.nom, type: m.type, mime: m.mime, url: m.url })),
  };
  // Miniature du Reel d'une page Facebook : l'image choisie dans la médiathèque suit la charge.
  const couverture = ctx.cible.options.facebook?.couverture?.mediaId;
  if (
    couverture &&
    ctx.canal.reseau === "FACEBOOK" &&
    ctx.canal.sousType !== "PROFIL" &&
    ctx.cible.format === "REEL" &&
    optionsDisponibles("FACEBOOK", ctx.cible.format).includes("couvertureFacebook") &&
    ctx.medias.some((m) => m.type === "VIDEO")
  ) {
    const image = await imageChoisie(ctx.marque.id, couverture, "la miniature de la vidéo Facebook");
    charge.couverture = { nom: image.nom, mime: image.mime, url: image.url };
  }
  // Photo de couverture d'un Reel Instagram : même principe, posée à l'étape « Modifier » de la fenêtre.
  const couvertureReel = ctx.cible.options.instagram?.couverture?.mediaId;
  if (
    couvertureReel &&
    ctx.canal.reseau === "INSTAGRAM" &&
    ctx.cible.format === "REEL" &&
    optionsDisponibles("INSTAGRAM", ctx.cible.format).includes("couvertureReel")
  ) {
    const image = await imageChoisie(ctx.marque.id, couvertureReel, "la couverture du Reel");
    charge.couverture = { nom: image.nom, mime: image.mime, url: image.url };
  }
  // Miniature d'une vidéo LinkedIn : posée dans « Éditeur », bouton « Miniature ».
  const miniatureLinkedin = ctx.cible.options.linkedin?.miniature?.mediaId;
  if (
    miniatureLinkedin &&
    ctx.canal.reseau === "LINKEDIN" &&
    optionsDisponibles("LINKEDIN", ctx.cible.format).includes("videoLinkedin") &&
    ctx.medias.some((m) => m.type === "VIDEO")
  ) {
    const image = await imageChoisie(ctx.marque.id, miniatureLinkedin, "la miniature de la vidéo LinkedIn");
    charge.couverture = { nom: image.nom, mime: image.mime, url: image.url };
  }
  // Couverture d'une vidéo TikTok : déposée dans « Modifier la couverture » de TikTok Studio.
  const couvertureTiktok = ctx.cible.options.tiktok?.couverture?.mediaId;
  if (
    couvertureTiktok &&
    ctx.canal.reseau === "TIKTOK" &&
    optionsDisponibles("TIKTOK", ctx.cible.format).includes("couvertureTiktok")
  ) {
    const image = await imageChoisie(ctx.marque.id, couvertureTiktok, "la couverture de la vidéo TikTok");
    charge.couverture = { nom: image.nom, mime: image.mime, url: image.url };
  }
  // À blanc si le mode général n'est pas réel, ou si ce canal seul est réglé en essai à blanc.
  const aBlanc = ctx.mode !== "reel" || canal.aBlanc;
  const aProgrammer = programmableEnAvance(ctx);
  // Un envoi relancé après son heure compte son délai à partir de maintenant.
  const heurePrevue = new Date(Math.max(ctx.publication.dateProgrammee.getTime(), ctx.maintenant.getTime()));
  if (deposable) Object.assign(charge, { heurePrevue: heurePrevue.toISOString(), nomReseau: deposable.nom });
  if (aProgrammer) Object.assign(charge, { formatFinal: charge.format, format: FORMAT_PROGRAMMER });

  const travail = await prisma.travailPoste.upsert({
    where: { cibleId_tentative: { cibleId: ctx.cible.id, tentative: ctx.cible.tentative } },
    create: {
      type: "PUBLIER",
      sessionId: canal.session.id,
      cibleId: ctx.cible.id,
      tentative: ctx.cible.tentative,
      aBlanc,
      pasAvant: aProgrammer ? ctx.maintenant : ctx.publication.dateProgrammee,
      charge: charge as unknown as Prisma.InputJsonValue,
    },
    update: {},
    select: { id: true },
  });

  return {
    statut: "ENVOYE",
    idExterne: travail.id,
    ...(enAvance ? {} : { verifierApres: ctx.publication.dateProgrammee }),
    note: aBlanc
      ? `Remis à la fenêtre « ${canal.session.libelle} » pour un essai à blanc.`
      : `Remis à la fenêtre « ${canal.session.libelle} ».`,
  };
}

async function verifier(ctx: ContexteCible): Promise<ResultatVerification> {
  if (ctx.canal.reseau === "GBP") return verifierPostGoogle(ctx);
  const id = ctx.cible.idExterne;
  const travail = id
    ? await prisma.travailPoste.findUnique({
        where: { id },
        select: {
          id: true,
          statut: true,
          issue: true,
          message: true,
          urlPublique: true,
          charge: true,
          prisLe: true,
          termineLe: true,
          createdAt: true,
          resultat: true,
        },
      })
    : null;
  if (!travail) {
    return {
      statut: "ERREUR",
      code: CODE_A_VERIFIER,
      messageClair:
        "La trace de cet envoi est introuvable. Regarde sur le réseau si la publication est partie avant de relancer.",
    };
  }
  if (travail.statut === "EN_ATTENTE" || travail.statut === "EN_COURS") {
    return RESEAUX_EN_AVANCE[ctx.canal.reseau] && id ? suivreAvance(ctx, id, travail) : { statut: "EN_ATTENTE" };
  }

  if (travail.statut === "FAIT") {
    if (travail.issue === "a_blanc") {
      return {
        statut: "A_PUBLIER_MANUELLEMENT",
        codeNote: CODE_ESSAI_A_BLANC,
        note:
          "Essai à blanc réussi : tout a été rempli dans la fenêtre, sans cliquer sur le bouton final. Rien n'est en ligne. Publie à la main, ou passe en mode réel pour que le Planner publie lui-même.",
      };
    }
    // La fenêtre d'une page n'invite personne : la connexion Meta le fait, une fois le Reel en ligne (section 73).
    const pages = pagesAInviter(ctx);
    if (pages.length > 0) return inviterApresLaFenetre(ctx, travail, pages);
    return { statut: "PUBLIE", urlPublique: travail.urlPublique };
  }

  if (travail.statut === "ANNULE") {
    return {
      statut: "ERREUR",
      code: "ENVOI_RETIRE",
      messageClair: "Cet envoi a été retiré avant d'être fait dans la fenêtre.",
    };
  }
  if (travail.issue === "intervention") {
    return {
      statut: "ERREUR",
      code: CODE_INTERVENTION,
      messageClair:
        travail.message ??
        "Le réseau demande une vérification dans la fenêtre. Ouvre « Connexions », règle ce qu'il demande dans la fenêtre, puis relance l'envoi.",
    };
  }
  if (travail.issue === "a_verifier") {
    return {
      statut: "ERREUR",
      code: CODE_A_VERIFIER,
      messageClair:
        travail.message ??
        "Le parcours s'est interrompu après le clic sur le bouton final. Regarde sur le réseau si la publication est partie : si oui, n'y touche plus ; sinon, relance l'envoi.",
    };
  }
  return {
    statut: "ERREUR",
    code: CODE_FENETRE_ECHEC,
    messageClair:
      travail.message ??
      "La publication n'a pas pu être faite dans la fenêtre. Rien n'est parti. Corrige ce qui est signalé, puis relance l'envoi.",
  };
}

/** Où en est un post LinkedIn ou TikTok remis à la fenêtre et pas encore terminé (contrat, section 37). */
async function suivreAvance(
  ctx: ContexteCible,
  id: string,
  travail: { statut: string; charge: Prisma.JsonValue; prisLe: Date | null },
): Promise<ResultatVerification> {
  const maintenant = ctx.maintenant.getTime();
  const { format, heurePrevue } = chargeDe(travail);
  const prevue = heurePrevue ? Date.parse(heurePrevue) : ctx.publication.dateProgrammee.getTime();
  if (format === FORMAT_CONFIRMER) {
    return { statut: "EN_ATTENTE", codeNote: CODE_PROGRAMME_RESEAU, verifierApres: new Date(Math.max(prevue, maintenant) + 2 * MINUTE) };
  }
  if (maintenant > prevue + RETARD_MAX_MINUTES * MINUTE) {
    if (travail.statut === "EN_ATTENTE") {
      const retire = await prisma.travailPoste.updateMany({
        where: { id, statut: "EN_ATTENTE" },
        data: { statut: "ANNULE", termineLe: ctx.maintenant },
      });
      if (retire.count === 1) {
        return {
          statut: "ERREUR",
          code: "POSTE_ARRETE",
          messageClair:
            "L'ordinateur qui porte les fenêtres est resté éteint, ou le poste arrêté, jusqu'à une heure après l'heure prévue. Rien n'est parti. Rallume-le, puis relance l'envoi.",
        };
      }
    } else if (travail.prisLe && maintenant > travail.prisLe.getTime() + RETARD_MAX_MINUTES * MINUTE) {
      return {
        statut: "ERREUR",
        code: CODE_A_VERIFIER,
        messageClair:
          "Le poste s'est arrêté pendant cet envoi. Regarde sur le réseau si la publication est partie, ou programmée : si oui, n'y touche plus ; sinon, relance l'envoi.",
      };
    }
  }
  return { statut: "EN_ATTENTE", codeNote: format === FORMAT_PROGRAMMER ? CODE_ATTENTE_FENETRE : CODE_DEPART_A_L_HEURE };
}

/**
 * Un post déjà programmé chez son réseau ne se retire que là-bas. La première demande l'explique et
 * ne change rien ; une demande refaite au moins une minute plus tard vaut « je l'ai supprimé ».
 */
async function exigerRetraitChezLeReseau(ctx: ContexteCible, id: string): Promise<void> {
  const travail = await prisma.travailPoste.findUnique({ where: { id }, select: { statut: true, charge: true } });
  if (!travail || chargeDe(travail).format !== FORMAT_CONFIRMER || travail.statut !== "EN_ATTENTE") return;
  const charge = chargeDe(travail);
  // La fenêtre l'a déjà supprimé là-bas (lib/poste/retrait.ts).
  if (charge.retireLe) return;
  const demande = typeof charge.retraitDemandeLe === "string" ? Date.parse(charge.retraitDemandeLe) : null;
  if (demande !== null && ctx.maintenant.getTime() - demande >= MINUTE) return;
  if (demande === null) {
    await prisma.travailPoste.updateMany({
      where: { id, statut: "EN_ATTENTE" },
      data: { charge: { ...charge, retraitDemandeLe: ctx.maintenant.toISOString() } as unknown as Prisma.InputJsonValue },
    });
  }
  const { nom, ouRetirer } = RESEAUX_EN_AVANCE[ctx.canal.reseau] ?? { nom: "le réseau", ouRetirer: "ses posts programmés" };
  throw new ErreurFournisseur({
    code: CODE_RETRAIT_A_LA_MAIN,
    definitive: true,
    messageClair: `Ce post est déjà programmé chez ${nom}, qui le sortira tout seul. Supprime-le d'abord sur ${nom}, compte « ${ctx.canal.libelle} » : ${ouRetirer}. Ensuite, annule de nouveau ici, une minute plus tard au moins : le Planner te croira sur parole, il ne peut pas le vérifier.`,
  });
}

async function annuler(ctx: ContexteCible): Promise<void> {
  if (ctx.canal.reseau === "GBP") return retirerPostGoogle(ctx);
  const id = ctx.cible.idExterne;
  if (!id) return;
  if (RESEAUX_EN_AVANCE[ctx.canal.reseau]) await exigerRetraitChezLeReseau(ctx, id);
  const retire = await prisma.travailPoste.updateMany({
    where: { id, statut: "EN_ATTENTE" },
    data: { statut: "ANNULE", termineLe: ctx.maintenant },
  });
  if (retire.count === 1) return;
  const travail = await prisma.travailPoste.findUnique({ where: { id }, select: { statut: true, issue: true } });
  // Déjà en ligne, seules les invitations restent à faire : dire « annulée » serait faux.
  if (travail?.statut === "FAIT" && travail.issue === "publie") {
    throw new ErreurFournisseur({
      code: CODE_RETRAIT_A_LA_MAIN,
      definitive: true,
      messageClair: "La publication est déjà en ligne : le Planner ne peut plus la retirer. Supprime-la directement sur le réseau si besoin.",
    });
  }
  if (travail?.statut === "EN_COURS") {
    throw new ErreurFournisseur({
      code: "DEJA_EN_COURS",
      definitive: true,
      messageClair:
        "La publication est en train d'être faite dans la fenêtre : il est trop tard pour la retirer. Attends son résultat.",
    });
  }
}

export const fournisseurNavigateur: FournisseurPublication = {
  id: "NAVIGATEUR",
  nom: "Fenêtre connectée",
  // La cible est déposée dans la file deux minutes avant l'heure ; le poste attend l'heure exacte.
  delaiPreparationMinutes: 2,
  delaisParReseau: {
    GBP: { preparationMinutes: AVANCE_FICHE_GOOGLE_MINUTES, confirmationMinutes: CONFIRMATION_FICHE_GOOGLE_MINUTES },
    LINKEDIN: { preparationMinutes: AVANCE_FENETRE_MINUTES, confirmationMinutes: CONFIRMATION_FENETRE_MINUTES },
    TIKTOK: { preparationMinutes: AVANCE_FENETRE_MINUTES, confirmationMinutes: CONFIRMATION_FENETRE_MINUTES },
  },
  reseaux: [...RESEAUX_FENETRE],
  repriseSansRisque: true,
  etat,
  publier,
  verifier,
  annuler,
};
