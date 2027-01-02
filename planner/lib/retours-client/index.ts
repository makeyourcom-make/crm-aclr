/**
 * Retours des clients, côté équipe (contrat, section 40).
 *
 *   listerRetours(acteur)                       à traiter, les plus urgents d'abord
 *   retourDe(acteur, publication)               le retour d'une publication, avec la correction proposée
 *   marquerTraite(acteur, publicationId)
 *   proposerCorrection(acteur, saisie)          Claude, par le connecteur : ne change RIEN à la publication
 *   accepterProposition(acteur, saisie)         une personne : applique la correction, retouchée ou non, et clôt le retour
 *   repondreEtTraiter(acteur, saisie)           une personne écrit au client, en son nom, et clôt le retour
 *   poserQuestion(acteur, saisie)               une personne envoie la question préparée ; le retour reste ouvert
 *   refuserProposition(acteur, saisie)          une personne : le retour reste à traiter à la main
 *
 * Une proposition ne s'applique que par le geste d'une personne de l'équipe,
 * dans le Planner, et seulement si la publication n'a pas changé entre-temps.
 * Elle ne s'adresse qu'à l'équipe : le client ne la voit pas, et aucun message
 * ne lui part tout seul. Il voit sa publication à jour, et son retour « traité ».
 */
import { createHash, randomUUID } from "node:crypto";

import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { formatLongDansFuseau, localVersUtc } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { notifierProposition } from "@planner/lib/notifications";
import {
  estEquipe,
  exigerAccesPublication,
  wherePublications,
  type Acteur,
  type ActeurUtilisateur,
} from "@planner/lib/permissions";
import { nomPublication } from "@planner/lib/publications/nom";
import { mediasDeLaMarque, mediaVersVue, publicationParId } from "@planner/lib/publications/requetes";
import { COMMENTAIRE_MAX, messageDeValidation, SchemaHeureLocale } from "@planner/lib/publications/schemas";
import type { MediaVue, PublicationVue } from "@planner/lib/publications/vues";
import { ajouterCommentaire, modifierPublication } from "@planner/lib/publications/workflow";
import { changerRetour, lireRetours, type PropositionRangee } from "@planner/lib/retours-client/etat";
import { estSuspendue, exigerDroitDeRemettre } from "@planner/lib/retours-client/suspension";

const id = z.string().trim().min(1).max(80);

export const SchemaProposition = z.object({
  publicationId: id,
  resume: z.string().trim().min(1, "Explique en une phrase ce que tu proposes.").max(600, "Le résumé : 600 caractères au plus."),
  aLaMain: z.boolean().default(false),
  texte: z.string().max(70_000, "Le texte est trop long.").nullable().default(null),
  premierCommentaire: z.string().max(2200, "Le premier commentaire dépasse 2 200 caractères.").nullable().default(null),
  textesParCompte: z.array(z.object({ canalId: id, texte: z.string().max(70_000, "Le texte est trop long.") })).max(40).default([]),
  mediaIds: z.array(id).min(1, "Garde au moins un média, ou n'indique pas de médias.").max(40).nullable().default(null),
  titresParCompte: z.array(z.object({ canalId: id, titre: z.string().trim().min(1).max(300) })).max(40).default([]),
  heureLocale: SchemaHeureLocale.nullable().default(null),
  question: z.string().trim().min(1).max(1500, "La question : 1 500 caractères au plus.").nullable().default(null),
});
export const SchemaDecision = z.object({ publicationId: id, propositionId: id });
export const SchemaAcceptation = SchemaDecision.extend({
  /** Textes retouchés par la personne, par clé de changement ; absents : ceux de la proposition. */
  retouches: z.record(z.string().max(100), z.string().max(70_000, "Le texte est trop long.")).default({}),
});
export const SchemaReponse = z.object({
  publicationId: id,
  texte: z.string().trim().min(1, "Écris ta réponse au client.").max(COMMENTAIRE_MAX, "La réponse dépasse 5 000 caractères."),
});

export const SchemaQuestion = SchemaReponse.extend({ propositionId: id });

function valider<T>(schema: z.ZodType<T>, saisie: unknown): T {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(messageDeValidation(lu.error));
  return lu.data;
}

async function exigerEquipeSur(acteur: Acteur, publicationId: string): Promise<ActeurUtilisateur> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Les retours se traitent dans l'interface de l'équipe.");
  await exigerAccesPublication(acteur, publicationId, "ecriture");
  return acteur;
}

/** Le contenu qu'une proposition peut changer : s'il bouge, la proposition ne vaut plus. */
function empreinte(p: PublicationVue): string {
  const contenu = [
    p.texte,
    p.premierCommentaire,
    p.medias.map((m) => m.id),
    p.cibles.map((c) => [c.canalId, c.texte, c.titre]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  ];
  return createHash("sha256").update(JSON.stringify(contenu)).digest("hex");
}

const modifiable = (p: PublicationVue) => !p.verrouillee && (p.statut === "BROUILLON" || p.statut === "PROGRAMME");

export interface LigneRetour {
  publicationId: string;
  nom: string;
  marque: { id: string; nom: string; couleur: string; logoUrl: string | null };
  dateProgrammee: string | null;
  fuseau: string;
  depuis: string;
  auteurNom: string;
  texte: string;
  proposition: "a_valider" | "a_la_main" | "question" | "attend_client" | null;
}

function suiteDe(p: PropositionRangee | null): LigneRetour["proposition"] {
  if (p?.statut === "posee") return "attend_client";
  if (p?.statut !== "a_valider") return null;
  return p.question !== null ? "question" : p.aLaMain ? "a_la_main" : "a_valider";
}

/** Retours à traiter, pour les clients de la personne : ceux dont la publication sort bientôt d'abord. */
export async function listerRetours(acteur: Acteur, maintenant: Date = new Date()): Promise<LigneRetour[]> {
  if (!estEquipe(acteur)) return [];
  const ouverts = new Map([...(await lireRetours())].filter(([, r]) => r.ouvert));
  if (ouverts.size === 0) return [];
  const publications = await prisma.publication.findMany({
    where: {
      AND: [{ id: { in: [...ouverts.keys()] }, statut: { not: "ANNULE" }, marque: { archive: false } }, wherePublications(acteur)],
    },
    select: {
      id: true,
      titre: true,
      texte: true,
      dateProgrammee: true,
      fuseau: true,
      marque: { select: { id: true, nom: true, couleur: true, logoUrl: true } },
    },
  });
  const lignes = publications.map((p): LigneRetour => {
    const retour = ouverts.get(p.id)!;
    return {
      publicationId: p.id,
      nom: nomPublication(p),
      marque: p.marque,
      dateProgrammee: p.dateProgrammee?.toISOString() ?? null,
      fuseau: p.fuseau,
      depuis: retour.depuis,
      auteurNom: retour.dernier.auteurNom,
      texte: retour.dernier.texte,
      proposition: suiteDe(retour.proposition),
    };
  });
  const aVenir = (l: LigneRetour) => l.dateProgrammee !== null && l.dateProgrammee > maintenant.toISOString();
  return lignes.sort((a, b) => {
    if (aVenir(a) !== aVenir(b)) return aVenir(a) ? -1 : 1;
    return aVenir(a) ? a.dateProgrammee!.localeCompare(b.dateProgrammee!) : a.depuis.localeCompare(b.depuis);
  });
}

export interface Changement {
  /** `texte`, `premierCommentaire`, `heureLocale`, `titre:<compte>` ou l'identifiant du compte. */
  cle: string;
  libelle: string;
  avant: string;
  apres: string;
  /** À valider ou à refuser, sans retouche (la date). */
  fixe?: boolean;
}
export interface PropositionVue {
  id: string;
  resume: string;
  aLaMain: boolean;
  changements: Changement[];
  /** Nouveaux médias, dans l'ordre ; null : inchangés. */
  medias: MediaVue[] | null;
  /** Une image créée par IA arrive : son étiquette se pose à la validation. */
  imageCreee: boolean;
  /** Il manque une précision : la question à envoyer au client. */
  question: string | null;
}
export interface RetourVue {
  depuis: string;
  auteurNom: string;
  texte: string;
  /** La publication se corrige-t-elle encore dans le Planner ? */
  modifiable: boolean;
  /** Le retour a arrêté la publication : elle ne part pas sans la validation d'un administrateur. */
  suspendue: boolean;
  /** La question est partie : on attend la réponse du client. */
  attendClient: boolean;
  proposition: PropositionVue | null;
}

/** L'agent range toute image créée ou retouchée sous un nom qui porte « (image créée) ». */
const imageCreee = (m: { nom: string }) => m.nom.normalize("NFC").toLowerCase().includes("(image créée)");

/** Les réglages d'un compte, avec l'étiquette « contenu créé par IA » du réseau. */
function avecEtiquetteIa(reseau: string, options: PublicationVue["cibles"][number]["options"]) {
  if (reseau === "INSTAGRAM") return { ...options, instagram: { ...options?.instagram, contenuGenereParIa: true } };
  if (reseau === "TIKTOK") return { ...options, tiktok: { ...options?.tiktok, contenuGenereParIa: true } };
  return options;
}

function changementsDe(p: PublicationVue, proposition: PropositionRangee): Changement[] {
  const changements: Changement[] = [];
  if (proposition.texte !== null) changements.push({ cle: "texte", libelle: "Texte commun", avant: p.texte, apres: proposition.texte });
  for (const { canalId, texte } of proposition.textesParCompte) {
    const cible = p.cibles.find((c) => c.canalId === canalId);
    if (cible) changements.push({ cle: canalId, libelle: `Texte pour ${cible.canalLibelle}`, avant: cible.texte ?? p.texte, apres: texte });
  }
  for (const { canalId, titre } of proposition.titresParCompte) {
    const cible = p.cibles.find((c) => c.canalId === canalId);
    if (cible) changements.push({ cle: `titre:${canalId}`, libelle: `Titre pour ${cible.canalLibelle}`, avant: cible.titre ?? "", apres: titre });
  }
  if (proposition.heureLocale !== null) {
    const lisible = (d: Date) => formatLongDansFuseau(d, p.fuseau);
    changements.push({
      cle: "heureLocale",
      libelle: "Date et heure",
      avant: p.dateProgrammee ? lisible(new Date(p.dateProgrammee)) : "",
      apres: lisible(localVersUtc(proposition.heureLocale, p.fuseau)),
      fixe: true,
    });
  }
  if (proposition.premierCommentaire !== null) {
    changements.push({ cle: "premierCommentaire", libelle: "Premier commentaire", avant: p.premierCommentaire ?? "", apres: proposition.premierCommentaire });
  }
  return changements;
}

/** Le retour à traiter d'une publication déjà lue par l'équipe ; null s'il n'y en a pas. */
export async function retourDe(acteur: Acteur, publication: PublicationVue): Promise<RetourVue | null> {
  if (!estEquipe(acteur)) return null;
  const retour = (await lireRetours([publication.id])).get(publication.id);
  if (!retour?.ouvert) return null;
  const p = retour.proposition;
  const valable = p?.statut === "a_valider" && (p.aLaMain || p.empreinte === empreinte(publication)) ? p : null;
  let medias: MediaVue[] | null = null;
  if (valable?.mediaIds) {
    const lus = await prisma.media.findMany({ where: { id: { in: valable.mediaIds }, marqueId: publication.marque.id } });
    medias = valable.mediaIds.flatMap((mediaId) => lus.filter((m) => m.id === mediaId).map(mediaVersVue));
  }
  return {
    depuis: retour.depuis,
    auteurNom: retour.dernier.auteurNom,
    texte: retour.dernier.texte,
    modifiable: modifiable(publication),
    suspendue: await estSuspendue({ ...publication, marqueId: publication.marque.id }),
    attendClient: p?.statut === "posee",
    proposition: valable && {
      id: valable.id,
      resume: valable.resume,
      aLaMain: valable.aLaMain,
      changements: changementsDe(publication, valable),
      medias,
      imageCreee: medias?.some((m) => imageCreee(m) && !publication.medias.some((a) => a.id === m.id)) ?? false,
      question: valable.question,
    },
  };
}

/** La publication est-elle arrêtée par un retour ? Si oui, vérifie que cette personne peut la remettre en route, à une heure à venir. */
async function aRemettreEnRoute(acteur: Acteur, publicationId: string, nouvelleDate = false): Promise<boolean> {
  const p = await prisma.publication.findUnique({
    where: { id: publicationId },
    select: { id: true, statut: true, validation: true, marqueId: true, dateProgrammee: true },
  });
  if (!p || !(await estSuspendue(p))) return false;
  await exigerDroitDeRemettre(acteur, p);
  if (!nouvelleDate && (!p.dateProgrammee || p.dateProgrammee <= new Date())) {
    throw new ErreurMetier("L'heure prévue est passée pendant l'attente : choisis une nouvelle date, puis valide.");
  }
  return true;
}

/** Clôt le retour. Une publication arrêtée repart telle qu'elle est, à sa date. */
export async function marquerTraite(acteur: Acteur, publicationId: string): Promise<void> {
  const membre = await exigerEquipeSur(acteur, publicationId);
  if (await aRemettreEnRoute(acteur, publicationId)) {
    await modifierPublication(acteur, publicationId, { validationRequise: false });
  }
  await prisma.$transaction((tx) =>
    changerRetour(tx, publicationId, (retour) => retour && { ...retour, ouvert: false, traiteParNom: membre.nom }),
  );
  await audit("retour.traite", { userId: membre.id, entite: "Publication", entiteId: publicationId });
}

async function lirePublication(acteur: Acteur, publicationId: string) {
  const publication = await publicationParId(acteur, publicationId);
  if (!publication) throw new ErreurMetier("Cette publication n'existe plus.");
  return publication;
}

/** Range une correction à côté de la publication, puis prévient l'équipe. La publication n'est pas touchée. */
export async function proposerCorrection(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<{ propositionId: string }> {
  const s = valider(SchemaProposition, saisie);
  const membre = await exigerEquipeSur(acteur, s.publicationId);
  const publication = await lirePublication(acteur, s.publicationId);

  const change = s.texte !== null || s.premierCommentaire !== null || s.mediaIds !== null || s.heureLocale !== null || s.textesParCompte.length > 0 || s.titresParCompte.length > 0;
  if (s.question !== null && change) throw new ErreurMetier("Avec une question au client, n'indique aucune modification : tu proposeras la correction après sa réponse.");
  if (s.aLaMain && change) throw new ErreurMetier("Avec « aLaMain », n'indique aucune modification : explique seulement ce qu'il faut faire.");
  if (!s.aLaMain && s.question === null && !change) throw new ErreurMetier("Indique au moins une modification, ou mets « aLaMain » à oui si tu ne peux pas la faire.");
  if (change && !modifiable(publication)) {
    throw new ErreurMetier("Cette publication ne se modifie plus dans le Planner : mets « aLaMain » à oui et explique ce qu'il faut faire.");
  }
  if (s.heureLocale !== null && localVersUtc(s.heureLocale, publication.fuseau) <= maintenant) {
    throw new ErreurMetier("Cette heure est déjà passée : pose la question au client, ou propose une heure à venir.");
  }
  if ([...s.textesParCompte, ...s.titresParCompte].some((t) => !publication.cibles.some((c) => c.canalId === t.canalId))) {
    throw new ErreurMetier("Un des comptes indiqués n'est pas visé par cette publication.");
  }
  if (s.mediaIds) {
    const connus = await prisma.media.count({ where: { id: { in: s.mediaIds }, marqueId: publication.marque.id } });
    if (connus !== new Set(s.mediaIds).size || connus !== s.mediaIds.length) {
      throw new ErreurMetier("Un des médias n'est pas dans la médiathèque de ce client, ou il est indiqué deux fois.");
    }
  }

  const proposition: PropositionRangee = {
    id: randomUUID(),
    statut: "a_valider",
    resume: s.resume,
    aLaMain: s.aLaMain || s.question !== null,
    texte: s.texte,
    premierCommentaire: s.premierCommentaire,
    textesParCompte: s.textesParCompte,
    mediaIds: s.mediaIds,
    titresParCompte: s.titresParCompte,
    heureLocale: s.heureLocale,
    question: s.question,
    empreinte: empreinte(publication),
    creeLe: maintenant.toISOString(),
    decideParNom: null,
  };
  let demande = { auteurNom: "", texte: "" };
  await prisma.$transaction((tx) =>
    changerRetour(tx, s.publicationId, (retour) => {
      if (!retour?.ouvert) throw new ErreurMetier("Il n'y a pas de retour à traiter sur cette publication.");
      demande = retour.dernier;
      return { ...retour, prevenuLe: maintenant.toISOString(), proposition };
    }),
  );
  await audit("retour.proposition", { userId: membre.id, entite: "Publication", entiteId: s.publicationId });
  await notifierProposition(s.publicationId, {
    demandeur: demande.auteurNom,
    demande: demande.texte,
    resume: proposition.resume,
    aLaMain: proposition.aLaMain,
    changements: changementsDe(publication, proposition),
    nouveauxVisuels: proposition.mediaIds && (await mediasDeLaMarque(publication.marque.id, proposition.mediaIds)),
    question: proposition.question,
  });
  return { propositionId: proposition.id };
}

/** Change l'état de la proposition attendue ; refuse si elle a déjà été traitée ou remplacée. */
async function decider(
  publicationId: string,
  propositionId: string,
  parNom: string,
  statut: PropositionRangee["statut"],
  attendu: PropositionRangee["statut"] = "a_valider",
): Promise<PropositionRangee> {
  let trouvee: PropositionRangee | null = null;
  await prisma.$transaction((tx) =>
    changerRetour(tx, publicationId, (retour) => {
      const p = retour?.proposition;
      if (!retour || p?.id !== propositionId || p.statut !== attendu) {
        throw new ErreurMetier("Cette proposition a déjà été traitée ou remplacée. Recharge la page.");
      }
      trouvee = p;
      return { ...retour, proposition: { ...p, statut, decideParNom: statut === "a_valider" ? null : parNom } };
    }),
  );
  return trouvee!;
}

/** Applique la correction, avec les mêmes contrôles que l'éditeur. Le retour est clos : le client le voit « traité ». */
export async function accepterProposition(acteur: Acteur, saisie: unknown): Promise<{ aRenvoyer: boolean }> {
  const s = valider(SchemaAcceptation, saisie);
  const membre = await exigerEquipeSur(acteur, s.publicationId);
  const attendue = (await lireRetours([s.publicationId])).get(s.publicationId)?.proposition;
  const suspendue = await aRemettreEnRoute(acteur, s.publicationId, attendue?.id === s.propositionId && attendue.heureLocale !== null);
  const publication = await lirePublication(acteur, s.publicationId);

  const nouveaux = (attendue?.mediaIds ?? []).filter((m) => !publication.medias.some((a) => a.id === m));
  const parIa =
    nouveaux.length > 0 &&
    (await prisma.media.findMany({ where: { id: { in: nouveaux }, marqueId: publication.marque.id }, select: { nom: true } })).some(imageCreee);

  // Réservée d'abord : deux clics ou deux personnes ne l'appliquent pas deux fois.
  const p = await decider(s.publicationId, s.propositionId, membre.nom, "acceptee");
  let validation;
  try {
    if (p.aLaMain) throw new ErreurMetier("Cette demande se traite à la main : il n'y a rien à appliquer.");
    if (p.empreinte !== empreinte(publication)) {
      throw new ErreurMetier("La publication a changé depuis cette proposition : corrige-la à la main.");
    }
    const textes = new Map(p.textesParCompte.map((t) => [t.canalId, s.retouches[t.canalId] ?? t.texte]));
    const titres = new Map(p.titresParCompte.map((t) => [t.canalId, s.retouches[`titre:${t.canalId}`] ?? t.titre]));
    ({ validation } = await modifierPublication(acteur, s.publicationId, {
      ...(suspendue ? { validationRequise: false } : {}),
      ...(p.texte !== null ? { texte: s.retouches.texte ?? p.texte } : {}),
      ...(p.premierCommentaire !== null ? { premierCommentaire: s.retouches.premierCommentaire ?? p.premierCommentaire } : {}),
      ...(p.mediaIds ? { mediaIds: p.mediaIds } : {}),
      ...(p.heureLocale !== null ? { heureLocale: p.heureLocale } : {}),
      ...(textes.size > 0 || titres.size > 0 || parIa
        ? {
            cibles: publication.cibles.map((c) => ({
              canalId: c.canalId,
              format: c.format,
              texte: textes.get(c.canalId) ?? c.texte,
              titre: titres.get(c.canalId) ?? c.titre,
              options: parIa ? avecEtiquetteIa(c.reseau, c.options) : c.options,
            })),
          }
        : {}),
    }));
  } catch (erreur) {
    await decider(s.publicationId, s.propositionId, membre.nom, "a_valider", "acceptee");
    throw erreur;
  }
  await marquerTraite(acteur, s.publicationId);
  await audit("retour.proposition_acceptee", { userId: membre.id, entite: "Publication", entiteId: s.publicationId });
  return { aRenvoyer: validation !== "NON_REQUISE" && validation !== "APPROUVEE" };
}

/** Réponse écrite par une personne, signée de son nom : elle part au client et clôt le retour. */
export async function repondreEtTraiter(acteur: Acteur, saisie: unknown): Promise<void> {
  const s = valider(SchemaReponse, saisie);
  await exigerEquipeSur(acteur, s.publicationId);
  // Avant d'écrire au client : une réponse ne part pas si la suite est refusée.
  await aRemettreEnRoute(acteur, s.publicationId);
  await ajouterCommentaire(acteur, s.publicationId, s.texte, false);
  await marquerTraite(acteur, s.publicationId);
}

/** La question préparée part au client, signée de la personne. Le retour reste ouvert et la publication arrêtée jusqu'à sa réponse. */
export async function poserQuestion(acteur: Acteur, saisie: unknown): Promise<void> {
  const s = valider(SchemaQuestion, saisie);
  const membre = await exigerEquipeSur(acteur, s.publicationId);
  // Réservée d'abord : deux clics ne l'envoient pas deux fois.
  await decider(s.publicationId, s.propositionId, membre.nom, "posee");
  try {
    await ajouterCommentaire(acteur, s.publicationId, s.texte, false);
  } catch (erreur) {
    await decider(s.publicationId, s.propositionId, membre.nom, "a_valider", "posee");
    throw erreur;
  }
  await audit("retour.question", { userId: membre.id, entite: "Publication", entiteId: s.publicationId });
}

export async function refuserProposition(acteur: Acteur, saisie: unknown): Promise<void> {
  const s = valider(SchemaDecision, saisie);
  const membre = await exigerEquipeSur(acteur, s.publicationId);
  await decider(s.publicationId, s.propositionId, membre.nom, "refusee");
  await audit("retour.proposition_refusee", { userId: membre.id, entite: "Publication", entiteId: s.publicationId });
}
