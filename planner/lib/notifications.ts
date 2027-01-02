/**
 * Notifications par e-mail déclenchées par le cycle de vie des publications.
 *
 *   notifierAValider(marqueId, publications)   → contacts du client qui peuvent valider
 *   notifierModifsDemandees(publicationId, …)  → auteur de la publication
 *   notifierApprouvee(publicationId, …)        → auteur de la publication
 *   notifierRetourClient(publicationId, …)     → community managers du client, sinon les administrateurs
 *   notifierProposition(publicationId, …)      → les mêmes : correction proposée par Claude
 *   notifierReponseAuClient(publicationId, …)  → contacts du client qui ont écrit sur cette publication
 *
 * Elles sont appelées par lib/publications/workflow.ts APRÈS la validation de
 * la transaction. Aucune ne lève d'erreur : un e-mail qui ne part pas ne fait
 * jamais échouer l'action. Chacune renvoie le nombre d'e-mails remis au
 * service d'envoi (ou journalisés en mode essai).
 */
import { prevenirEspaceClient } from "@/lib/portal-avis-reponse";
import { lienEspacePortail } from "@/lib/portal-lien";
import { urlApplication } from "@planner/lib/config";
import { formatLongDansFuseau, utcVersLocal } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import {
  emailModificationDemandee,
  emailPropositionRetour,
  emailPublicationApprouvee,
  emailPublicationsAValider,
  emailReponseAuClient,
  emailRetourClient,
  type DonneesPropositionRetour,
  type PublicationPourEmail,
  type SituationRetour,
} from "@planner/lib/emails";
import type { TextePourEmail, VisuelPourEmail } from "@planner/lib/emails/visuels";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import { envoyerEmail } from "@planner/lib/mailer";
import { contenuVerrouille } from "@planner/lib/publications/etat";
import { nomPublication } from "@planner/lib/publications/nom";

/** Lien vers une publication dans l'interface de l'équipe. */
export function lienPublicationEquipe(publicationId: string): string {
  return `${urlApplication()}/publications/${publicationId}`;
}

/** Lien vers l'espace de validation d'un client. */
export function lienEspaceClient(marqueId: string): string {
  return `${urlApplication()}/espace/${marqueId}`;
}

interface PublicationChargee {
  id: string;
  marqueId: string;
  marqueNom: string;
  creePar: { id: string; nom: string; email: string } | null;
  pourEmail: PublicationPourEmail;
  suspendue: boolean;
  situation: SituationRetour;
  /** Ce qu'un e-mail à l'équipe montre de la publication : visuels dans l'ordre, texte de chaque réseau. */
  montree: { visuels: VisuelPourEmail[]; textes: TextePourEmail[]; origine: string };
  /** Où le client retrouve cette publication dans son espace. */
  lienClient: string;
}

async function chargerPublications(ids: string[]): Promise<PublicationChargee[]> {
  if (ids.length === 0) return [];
  const lignes = await prisma.publication.findMany({
    where: { id: { in: ids } },
    orderBy: [{ dateProgrammee: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      marqueId: true,
      titre: true,
      texte: true,
      dateProgrammee: true,
      fuseau: true,
      statut: true,
      validation: true,
      marque: { select: { nom: true } },
      creePar: { select: { id: true, nom: true, email: true, actif: true, role: true } },
      cibles: {
        where: { statut: { not: "ANNULE" } },
        orderBy: { canal: { ordre: "asc" } },
        select: { statut: true, format: true, texte: true, canal: { select: { reseau: true } } },
      },
      medias: { orderBy: { position: "asc" }, select: { media: { select: { id: true, type: true, url: true, vignetteUrl: true } } } },
    },
  });
  return lignes.map((p) => {
    const reseaux = [...new Set(p.cibles.map((c) => LIBELLES_RESEAU[c.canal.reseau]))];
    const publiee = p.statut === "PUBLIE" || p.statut === "PARTIEL";
    const onglet = publiee
      ? "publiees"
      : p.validation === "EN_ATTENTE" || !p.dateProgrammee
        ? "a-valider"
        : `calendrier&mois=${utcVersLocal(p.dateProgrammee, p.fuseau).slice(0, 7)}`;
    const parTexte = new Map<string, Set<string>>();
    for (const cible of p.cibles) {
      const texte = cible.texte ?? p.texte;
      parTexte.set(texte, (parTexte.get(texte) ?? new Set()).add(LIBELLES_RESEAU[cible.canal.reseau]));
    }
    const auteurJoignable = p.creePar && p.creePar.actif && p.creePar.role !== "CLIENT";
    return {
      id: p.id,
      marqueId: p.marqueId,
      marqueNom: p.marque.nom,
      creePar:
        auteurJoignable && p.creePar
          ? { id: p.creePar.id, nom: p.creePar.nom, email: p.creePar.email }
          : null,
      pourEmail: {
        nom: nomPublication(p),
        quand: p.dateProgrammee ? formatLongDansFuseau(p.dateProgrammee, p.fuseau) : null,
        reseaux: reseaux.join(", "),
        texte: p.texte,
        article: p.cibles.some((c) => c.format === "ARTICLE"),
      },
      /** Un retour l'a arrêtée : elle attend une validation. */
      suspendue: p.statut === "PROGRAMME" && p.validation === "MODIFS_DEMANDEES",
      situation: publiee ? "publiee" : contenuVerrouille(p.cibles) ? "deposee" : "modifiable",
      montree: {
        visuels: p.medias.map((m) => m.media),
        textes: [...parTexte].map(([texte, noms]) => ({ texte, reseaux: [...noms].join(", ") })),
        origine: new URL(urlApplication()).origin,
      },
      lienClient: `${lienEspaceClient(p.marqueId)}?onglet=${onglet}`,
    };
  });
}

/**
 * Destinataires de l'équipe pour une publication : son auteur s'il est
 * joignable, sinon les administrateurs actifs. `saufUserId` écarte la personne
 * qui vient de faire l'action (inutile de la prévenir de son propre geste).
 */
async function destinatairesEquipe(
  publication: PublicationChargee,
  saufUserId?: string | null,
): Promise<{ nom: string; email: string }[]> {
  if (publication.creePar) {
    return publication.creePar.id === saufUserId
      ? []
      : [{ nom: publication.creePar.nom, email: publication.creePar.email }];
  }
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", actif: true, ...(saufUserId ? { id: { not: saufUserId } } : {}) },
    select: { nom: true, email: true },
  });
  return admins;
}

/**
 * Publications envoyées en validation : un e-mail par contact du client qui a
 * le droit de valider, avec la liste des publications.
 */
export async function notifierAValider(
  marqueId: string,
  publications: readonly { id: string }[],
): Promise<number> {
  try {
    const chargees = (await chargerPublications(publications.map((p) => p.id))).filter(
      (p) => p.marqueId === marqueId,
    );
    if (chargees.length === 0) return 0;

    const contacts = await prisma.appartenance.findMany({
      where: {
        marqueId,
        droit: "VALIDATION",
        user: { role: "CLIENT", actif: true },
      },
      select: { user: { select: { nom: true, email: true } } },
    });

    const marque = await prisma.marque.findUnique({ where: { id: marqueId }, select: { validationTaciteHeures: true } });

    let envoyes = 0;
    for (const { user } of contacts) {
      const email = emailPublicationsAValider({
        nom: user.nom,
        marque: chargees[0].marqueNom,
        publications: chargees.map((p) => p.pourEmail),
        lien: (await lienEspacePortail(marqueId, user.email, chargees.map((p) => p.id))) ?? lienEspaceClient(marqueId),
        accordAutomatique: marque?.validationTaciteHeures ?? null,
      });
      const resultat = await envoyerEmail({ a: user.email, ...email });
      if (resultat.ok) envoyes += 1;
    }
    return envoyes;
  } catch {
    return 0;
  }
}

/** Une modification est demandée : e-mail à l'auteur de la publication. */
export async function notifierModifsDemandees(
  publicationId: string,
  demande: { demandeur: string; commentaire: string; saufUserId?: string | null },
): Promise<number> {
  try {
    const [publication] = await chargerPublications([publicationId]);
    if (!publication) return 0;
    let envoyes = 0;
    for (const destinataire of await destinatairesEquipe(publication, demande.saufUserId)) {
      const email = emailModificationDemandee({
        nom: destinataire.nom,
        marque: publication.marqueNom,
        publication: publication.pourEmail,
        demandeur: demande.demandeur,
        commentaire: demande.commentaire,
        lien: lienPublicationEquipe(publication.id),
      });
      const resultat = await envoyerEmail({ a: destinataire.email, ...email });
      if (resultat.ok) envoyes += 1;
    }
    return envoyes;
  } catch {
    return 0;
  }
}

/** Une publication est approuvée : e-mail à son auteur. */
export async function notifierApprouvee(
  publicationId: string,
  accord: { approbateur: string; interne: boolean; saufUserId?: string | null },
): Promise<number> {
  try {
    const [publication] = await chargerPublications([publicationId]);
    if (!publication) return 0;
    let envoyes = 0;
    for (const destinataire of await destinatairesEquipe(publication, accord.saufUserId)) {
      const email = emailPublicationApprouvee({
        nom: destinataire.nom,
        marque: publication.marqueNom,
        publication: publication.pourEmail,
        approbateur: accord.approbateur,
        interne: accord.interne,
        lien: lienPublicationEquipe(publication.id),
      });
      const resultat = await envoyerEmail({ a: destinataire.email, ...email });
      if (resultat.ok) envoyes += 1;
    }
    return envoyes;
  } catch {
    return 0;
  }
}

/** Qui traite les retours de ce client : ses community managers (collaborateurs rattachés à lui) et les administrateurs, qui valident (section 100). */
async function responsablesDuClient(marqueId: string): Promise<{ nom: string; email: string }[]> {
  const rattaches = await prisma.user.findMany({
    where: { role: "COLLABORATEUR", actif: true, appartenances: { some: { marqueId } } },
    select: { nom: true, email: true },
  });
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", actif: true }, select: { nom: true, email: true } });
  return [...rattaches, ...admins];
}

/** Un client a écrit sur une publication : e-mail à la personne qui suit ce client. */
export async function notifierRetourClient(
  publicationId: string,
  retour: { demandeur: string; message: string },
): Promise<number> {
  try {
    const [publication] = await chargerPublications([publicationId]);
    if (!publication) return 0;
    let envoyes = 0;
    for (const { nom, email: a } of await responsablesDuClient(publication.marqueId)) {
      const email = emailRetourClient({
        nom,
        marque: publication.marqueNom,
        publication: publication.pourEmail,
        situation: publication.situation,
        suspendue: publication.suspendue,
        lien: lienPublicationEquipe(publication.id),
        ...publication.montree,
        ...retour,
      });
      if ((await envoyerEmail({ a, ...email })).ok) envoyes += 1;
    }
    return envoyes;
  } catch (erreur) {
    console.error("[notifications] retour client", erreur);
    return 0;
  }
}

/** Claude propose une correction : e-mail à la personne qui suit ce client, avec la demande et l'avant-après. */
export async function notifierProposition(
  publicationId: string,
  proposition: Omit<DonneesPropositionRetour, "nom" | "marque" | "publication" | "lien" | "visuels" | "textes" | "origine">,
): Promise<number> {
  try {
    const [publication] = await chargerPublications([publicationId]);
    if (!publication) return 0;
    let envoyes = 0;
    for (const { nom, email: a } of await responsablesDuClient(publication.marqueId)) {
      const email = emailPropositionRetour({
        nom,
        marque: publication.marqueNom,
        publication: publication.pourEmail,
        suspendue: publication.suspendue,
        lien: lienPublicationEquipe(publication.id),
        ...publication.montree,
        ...proposition,
      });
      if ((await envoyerEmail({ a, ...email })).ok) envoyes += 1;
    }
    return envoyes;
  } catch (erreur) {
    console.error("[notifications] proposition", erreur);
    return 0;
  }
}

/** Contacts qui ont leur espace client : le CRM les prévient (retouche de scripts/sync-planner.mjs). */
// Le CRM prévient la personne : lib/portal-avis-reponse.ts.

/** L'équipe a répondu : e-mail aux contacts du client qui ont écrit sur cette publication et y ont toujours accès. */
export async function notifierReponseAuClient(publicationId: string, message: string): Promise<number> {
  try {
    const [publication] = await chargerPublications([publicationId]);
    if (!publication) return 0;
    const contacts = await prisma.user.findMany({
      where: {
        role: "CLIENT",
        actif: true,
        appartenances: { some: { marqueId: publication.marqueId } },
        commentaires: { some: { publicationId, interne: false } },
      },
      select: { nom: true, email: true },
    });
    const auteurs = await prisma.commentaire.findMany({ where: { publicationId, interne: false, auteurId: null }, distinct: ["auteurNom"], select: { auteurNom: true } });
    let envoyes = await prevenirEspaceClient(publicationId, publication.marqueId, auteurs.map((c) => c.auteurNom), message);
    for (const { nom, email: a } of contacts) {
      const email = emailReponseAuClient({
        nom,
        marque: publication.marqueNom,
        publication: publication.pourEmail,
        lien: publication.lienClient,
        message,
      });
      if ((await envoyerEmail({ a, ...email })).ok) envoyes += 1;
    }
    return envoyes;
  } catch (erreur) {
    console.error("[notifications] réponse au client", erreur);
    return 0;
  }
}
