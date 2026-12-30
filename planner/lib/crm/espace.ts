/**
 * Espace client du CRM : les publications d'un client, lues et validées depuis
 * l'espace client unique du CRM (crm.makeyourcom.ch/espace-client).
 *
 * Le CRM ne touche jamais la base du Planner : il appelle /api/crm/espace avec
 * un secret partagé (CRM_ESPACE_SECRET) et l'identifiant de sa fiche client.
 * Ici, chaque marque reliée à cette fiche (`Marque.crmProspectId`) reçoit un
 * lien de partage dédié, « Espace client (CRM) », dont on tire un acteur
 * « lien » : toutes les règles de visibilité et de validation du Planner
 * s'appliquent donc telles quelles (rien de neuf à sécuriser), et l'équipe
 * coupe l'accès depuis la fiche du client en révoquant ce lien.
 */
import { revalidatePath } from "next/cache";

import { avecRetours, chargerEspace } from "@planner/components/validation/chargement";
import { MESSAGE_COMMENTAIRE_VIDE, MESSAGE_MODIFICATION_VIDE } from "@planner/components/validation/gestes";
import { chiffrer, genererJeton, hacherJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { preparerExemple, type EnvoiExemple } from "@planner/lib/exemples";
import type { ActeurLien } from "@planner/lib/permissions";
import { listerPublications } from "@planner/lib/publications/requetes";
import { COMMENTAIRE_MAX } from "@planner/lib/publications/schemas";
import type { CommentaireVue, PublicationVue } from "@planner/lib/publications/vues";
import { ajouterCommentaire, approuver, demanderModifications } from "@planner/lib/publications/workflow";

export const LIBELLE_LIEN_CRM = "Espace client (CRM)";
const NOM_PAR_DEFAUT = "Le client";
const DELAI_MINIMUM_TACITE_MS = 24 * 3_600_000;
/** Un mois bien rempli tient en entier (une personne de Clémo en a déjà 37). */
const PROGRAMMEES_MAX = 150;

export interface PublicationEspaceCrm {
  id: string;
  marqueId: string;
  texte: string;
  /** Instant de publication (ISO) ; null sans date. */
  dateProgrammee: string | null;
  fuseau: string;
  statut: string;
  validation: string;
  valideeParNom: string | null;
  publieLe: string | null;
  /** Sans réponse, la publication sera approuvée d'office à cet instant (ISO) ; null sinon. */
  accordAutoLe: string | null;
  /** null : rien demandé ; « en_cours » : une modification demandée est en cours ; « traite » : faite. */
  retour: "en_cours" | "traite" | null;
  /** Déjà remise au réseau, qui la sortira tout seul : un retour ne l'arrête plus. */
  deposee: boolean;
  /** L'équipe lui a posé une question : sa réponse est attendue. */
  attendReponse: boolean;
  reseaux: {
    reseau: string;
    compte: string;
    format: string;
    texte: string | null;
    titre: string | null;
    urlPublique: string | null;
  }[];
  medias: { url: string; vignetteUrl: string | null; type: string; largeur: number | null; hauteur: number | null }[];
  commentaires: { auteurNom: string; deMoi: boolean; texte: string; creeLe: string }[];
}

export interface MarqueEspaceCrm {
  id: string;
  nom: string;
  couleur: string;
  logoUrl: string | null;
  /** Faux : le client regarde et fait des retours, ses publications partent à leur date. */
  validationRequise: boolean;
  /** Le client a choisi l'accord automatique : N heures avant ; null = rien ne part sans son accord. */
  validationTaciteHeures: number | null;
  /** L'équipe a coupé l'accès de l'espace CRM pour cette marque. */
  accesCoupe: boolean;
  aValider: PublicationEspaceCrm[];
  programmees: PublicationEspaceCrm[];
  publiees: PublicationEspaceCrm[];
}

/** Nom affiché comme signataire des gestes (« Approuvée par … »). */
function nomPropre(nom: string | null | undefined): string {
  const propre = (nom ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  return propre || NOM_PAR_DEFAUT;
}

/**
 * Le lien de partage dédié à l'espace CRM pour cette marque, créé au premier
 * besoin. Un lien révoqué par l'équipe n'est PAS recréé : l'accès reste coupé.
 */
async function lienDeLaMarque(marqueId: string): Promise<{ id: string; revoque: boolean }> {
  const existant = await prisma.lienPartage.findFirst({
    where: { marqueId, libelle: LIBELLE_LIEN_CRM },
    orderBy: { createdAt: "desc" },
    select: { id: true, revoqueLe: true },
  });
  if (existant) return { id: existant.id, revoque: existant.revoqueLe !== null };

  // Le jeton n'est remis à personne : seul le CRM passe par ce lien, via l'API.
  const jeton = genererJeton();
  const cree = await prisma.lienPartage.create({
    data: {
      marqueId,
      libelle: LIBELLE_LIEN_CRM,
      droit: "VALIDATION",
      tokenHash: hacherJeton(jeton),
      tokenChiffre: chiffrer(jeton),
      expireLe: null,
    },
    select: { id: true },
  });
  return { id: cree.id, revoque: false };
}

function acteurPour(lienId: string, marqueId: string, nom: string): ActeurLien {
  return { type: "lien", lienId, marqueId, droit: "VALIDATION", nom };
}

function accordAuto(p: PublicationVue, heures: number | null): string | null {
  if (heures === null || p.validation !== "EN_ATTENTE" || !p.dateProgrammee) return null;
  const parDate = new Date(p.dateProgrammee).getTime() - heures * 3_600_000;
  const parEnvoi = p.validationEnvoyeeLe
    ? new Date(p.validationEnvoyeeLe).getTime() + DELAI_MINIMUM_TACITE_MS
    : Number.POSITIVE_INFINITY;
  const instant = Math.max(parDate, parEnvoi);
  // Trop tard pour un accord d'office avant l'heure : la publication attendra le client.
  if (instant >= new Date(p.dateProgrammee).getTime()) return null;
  return new Date(instant).toISOString();
}

function versCrm(
  p: PublicationVue,
  heures: number | null,
  extra: { commentaires?: CommentaireVue[]; retour?: "en_cours" | "traite" | null; attendReponse?: boolean } = {},
): PublicationEspaceCrm {
  return {
    id: p.id,
    marqueId: p.marque.id,
    texte: p.texte,
    dateProgrammee: p.dateProgrammee,
    fuseau: p.fuseau,
    statut: p.statut,
    validation: p.validation,
    valideeParNom: p.valideeParNom,
    publieLe: p.publieLe,
    accordAutoLe: accordAuto(p, heures),
    retour: extra.retour ?? null,
    deposee: p.verrouillee,
    attendReponse: extra.attendReponse ?? false,
    reseaux: p.cibles.map((c) => ({
      reseau: c.reseau,
      compte: c.canalLibelle,
      format: c.format,
      texte: c.texte,
      titre: c.titre,
      urlPublique: c.urlPublique,
    })),
    medias: p.medias.map((m) => ({
      url: m.url,
      vignetteUrl: m.vignetteUrl,
      type: m.type,
      largeur: m.largeur,
      hauteur: m.hauteur,
    })),
    commentaires: (extra.commentaires ?? [])
      .filter((c) => !c.interne)
      .map((c) => ({ auteurNom: c.auteurNom, deMoi: c.deMoi, texte: c.texte, creeLe: c.creeLe })),
  };
}

/** Marques du Planner reliées à cette fiche CRM, non archivées. */
async function marquesDuProspect(prospectId: string) {
  return prisma.marque.findMany({
    where: { crmProspectId: prospectId, archive: false },
    orderBy: { nom: "asc" },
    select: { id: true, nom: true, couleur: true, logoUrl: true, validationRequise: true, validationTaciteHeures: true },
  });
}

/** Tout ce que l'espace client du CRM affiche sur les publications d'un client. */
export async function espaceCrm(
  prospectId: string,
  nom: string | null,
  maintenant: Date = new Date(),
): Promise<MarqueEspaceCrm[]> {
  const marques = await marquesDuProspect(prospectId);
  const resultat: MarqueEspaceCrm[] = [];
  for (const marque of marques) {
    const base = {
      id: marque.id,
      nom: marque.nom,
      couleur: marque.couleur,
      logoUrl: marque.logoUrl,
      validationRequise: marque.validationRequise,
      validationTaciteHeures: marque.validationTaciteHeures,
    };
    const lien = await lienDeLaMarque(marque.id);
    if (lien.revoque) {
      resultat.push({ ...base, accesCoupe: true, aValider: [], programmees: [], publiees: [] });
      continue;
    }
    const acteur = acteurPour(lien.id, marque.id, nomPropre(nom));
    const heures = marque.validationTaciteHeures;
    const [espace, enRetard, programmees, publiees] = await Promise.all([
      chargerEspace(acteur, marque.id, { onglet: "a-valider" }, maintenant),
      // Arrêtée par son retour, l'heure passée : il doit encore la voir, et pouvoir répondre.
      listerPublications(acteur, { marqueIds: [marque.id], au: maintenant, statuts: ["PROGRAMME"], validations: ["MODIFS_DEMANDEES"], ordre: "chronologique", parPage: 20 }, maintenant),
      listerPublications(
        acteur,
        {
          marqueIds: [marque.id],
          du: maintenant,
          statuts: ["PROGRAMME"],
          validations: ["APPROUVEE", "NON_REQUISE", "MODIFS_DEMANDEES"],
          ordre: "chronologique",
          parPage: PROGRAMMEES_MAX,
        },
        maintenant,
      ),
      listerPublications(
        acteur,
        { marqueIds: [marque.id], statuts: ["PUBLIE", "PARTIEL"], ordre: "recent", parPage: 12 },
        maintenant,
      ),
    ]);
    const avenir = await avecRetours(acteur, [...enRetard.publications, ...programmees.publications], maintenant);
    resultat.push({
      ...base,
      accesCoupe: false,
      aValider: (espace?.aValider ?? []).map((p) => versCrm(p, heures, { commentaires: p.commentaires })),
      programmees: avenir.map((p) =>
        versCrm(p, heures, {
          commentaires: p.commentaires,
          retour: p.validation === "MODIFS_DEMANDEES" ? "en_cours" : p.retour,
          attendReponse: p.attendReponse,
        }),
      ),
      publiees: publiees.publications.map((p) => versCrm(p, heures)),
    });
  }
  return resultat;
}

export type GesteCrm = "approuver" | "modifier" | "commenter";

async function acteurDuProspect(prospectId: string, nom: string | null, publicationId: string): Promise<ActeurLien | { ok: false; erreur: string }> {
  const publication = await prisma.publication.findFirst({
    where: { id: publicationId, marque: { crmProspectId: prospectId, archive: false } },
    select: { marqueId: true },
  });
  if (!publication) {
    return { ok: false, erreur: "Cette publication est introuvable. Rechargez la page, puis réessayez." };
  }
  const lien = await lienDeLaMarque(publication.marqueId);
  if (lien.revoque) {
    return { ok: false, erreur: "La validation en ligne n'est plus ouverte pour ce compte. Contactez votre interlocuteur." };
  }
  return acteurPour(lien.id, publication.marqueId, nomPropre(nom));
}

/** Espace client : le droit d'envoyer une image ou une vidéo d'exemple avec sa demande (section 80). */
export async function preparerExempleCrm(prospectId: string, publicationId: string, type: string, taille: number): Promise<ResultatAction<EnvoiExemple>> {
  const acteur = await acteurDuProspect(prospectId, null, publicationId);
  if ("erreur" in acteur) return acteur;
  try {
    return { ok: true, ...(await preparerExemple(acteur, { publicationId, type, taille })) };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[crm.espace.exemple]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/**
 * Un geste du client sur une publication. La publication doit appartenir à une
 * marque reliée à SA fiche : un identifiant d'une autre marque ne trouve rien.
 */
export async function gesteCrm(
  prospectId: string,
  nom: string | null,
  geste: GesteCrm,
  publicationId: string,
  texte: string,
): Promise<{ ok: true } | { ok: false; erreur: string }> {
  const acteur = await acteurDuProspect(prospectId, nom, publicationId);
  if ("erreur" in acteur) return acteur;

  const propre = texte.trim();
  if (geste !== "approuver") {
    if (propre === "") {
      return { ok: false, erreur: geste === "modifier" ? MESSAGE_MODIFICATION_VIDE : MESSAGE_COMMENTAIRE_VIDE };
    }
    if (propre.length > COMMENTAIRE_MAX) {
      return { ok: false, erreur: "Ce texte est trop long : 5 000 caractères au plus." };
    }
  }

  // Les règles (accès, état, droit de valider) sont revérifiées par le workflow.
  try {
    if (geste === "approuver") await approuver(acteur, publicationId);
    else if (geste === "modifier") await demanderModifications(acteur, publicationId, propre);
    else await ajouterCommentaire(acteur, publicationId, propre, false);
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[crm.espace.${geste}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
  rafraichirEcransEquipe();
  return { ok: true };
}

/** Les écrans de l'équipe qui montrent l'état de validation. Un échec ici n'annule rien. */
function rafraichirEcransEquipe(): void {
  for (const [chemin, type] of [
    ["/", undefined],
    ["/planner/calendrier", undefined],
    ["/planner/publications", undefined],
    ["/planner/publications/[id]", "page"],
    ["/planner/espace", undefined],
    ["/planner/espace/[marqueId]", "page"],
  ] as const) {
    try {
      if (type) revalidatePath(chemin, type);
      else revalidatePath(chemin);
    } catch {
      // Hors d'une requête (tests, scripts) : rien à rafraîchir.
    }
  }
}
