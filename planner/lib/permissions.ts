/**
 * Cloisonnement : toute lecture ou écriture passe par ce module (contrat §3).
 *
 * | Acteur            | Voit                                              |
 * | ADMIN             | tout                                              |
 * | COLLABORATEUR     | tout, ou ses appartenances si toutesLesMarques=false |
 * | CLIENT            | ses appartenances, hors brouillons et « à envoyer » |
 * | Lien de partage   | une marque, comme un CLIENT, selon le droit du lien |
 *
 * Un lien de partage est revérifié en base à chaque requête (il existe, il
 * porte sur cette marque, il n'est ni révoqué ni expiré) : l'objet `Acteur`
 * ne suffit jamais à lui seul.
 *
 * Règle de visibilité côté client :
 *   statut ∉ { BROUILLON, ANNULE }  et  validation ≠ A_ENVOYER
 *
 * Les fonctions `where…` sont pures (testées sans base ; `maintenant` sert à
 * écarter un lien de partage expiré). Les fonctions
 * `exiger…` interrogent la base et lèvent `ErreurAcces`.
 */
import type {
  DroitClient,
  Marque,
  Prisma,
  Publication,
  Role,
} from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { ErreurAcces } from "@planner/lib/erreurs";

export type ActeurUtilisateur = {
  type: "utilisateur";
  id: string;
  nom: string;
  role: Role;
  toutesLesMarques: boolean;
};

export type ActeurLien = {
  type: "lien";
  lienId: string;
  marqueId: string;
  nom: string;
  droit: DroitClient;
};

export type Acteur = ActeurUtilisateur | ActeurLien;

export type NiveauAcces = "lecture" | "ecriture" | "validation";

/** Statuts qu'un client ne voit jamais. */
export const STATUTS_CACHES_AU_CLIENT = ["BROUILLON", "ANNULE"] as const;

// ───────────────────────── Qui est qui ─────────────────────────

/** Vrai pour un membre de l'équipe (administrateur ou collaborateur). */
export function estEquipe(acteur: Acteur): acteur is ActeurUtilisateur {
  return (
    acteur.type === "utilisateur" &&
    (acteur.role === "ADMIN" || acteur.role === "COLLABORATEUR")
  );
}

export function estAdmin(acteur: Acteur): boolean {
  return acteur.type === "utilisateur" && acteur.role === "ADMIN";
}

/** Vrai si l'acteur voit toutes les marques sans passer par ses appartenances. */
function voitTout(acteur: Acteur): boolean {
  if (acteur.type !== "utilisateur") return false;
  if (acteur.role === "ADMIN") return true;
  return acteur.role === "COLLABORATEUR" && acteur.toutesLesMarques;
}

// ───────────────────────── Filtres Prisma (purs) ─────────────────────────

/**
 * Un lien de partage encore valable : celui de l'acteur, ni révoqué ni expiré.
 * Fait partie de chaque filtre : un lien révoqué ne donne plus accès à rien,
 * même si un acteur « lien » a été gardé en mémoire, et un acteur fabriqué
 * avec la marque d'un autre client ne trouve rien.
 */
function whereLienValable(acteur: ActeurLien, maintenant: Date): Prisma.LienPartageWhereInput {
  return {
    id: acteur.lienId,
    revoqueLe: null,
    OR: [{ expireLe: null }, { expireLe: { gt: maintenant } }],
  };
}

/** Marques accessibles à l'acteur. */
export function whereMarques(acteur: Acteur, maintenant: Date = new Date()): Prisma.MarqueWhereInput {
  if (acteur.type === "lien") {
    return {
      id: acteur.marqueId,
      archive: false,
      liensPartage: { some: whereLienValable(acteur, maintenant) },
    };
  }
  if (voitTout(acteur)) return {};
  if (acteur.role === "COLLABORATEUR") {
    return { appartenances: { some: { userId: acteur.id } } };
  }
  if (acteur.role === "CLIENT") {
    // Un client ne voit pas une marque archivée.
    return { archive: false, appartenances: { some: { userId: acteur.id } } };
  }
  // Rôle inattendu : rien.
  return { id: { in: [] } };
}

/** Publications accessibles à l'acteur, règle de visibilité client comprise. */
export function wherePublications(
  acteur: Acteur,
  maintenant: Date = new Date(),
): Prisma.PublicationWhereInput {
  if (estEquipe(acteur)) {
    return voitTout(acteur) ? {} : { marque: whereMarques(acteur, maintenant) };
  }
  return {
    marque: whereMarques(acteur, maintenant),
    statut: { notIn: [...STATUTS_CACHES_AU_CLIENT] },
    validation: { not: "A_ENVOYER" },
  };
}

/** Commentaires visibles : un client ne voit jamais un commentaire interne. */
export function whereCommentaires(acteur: Acteur): Prisma.CommentaireWhereInput {
  return estEquipe(acteur) ? {} : { interne: false };
}

/**
 * Une publication est-elle visible d'un client ou d'un lien de partage ?
 * Même règle que `wherePublications`, pour revérifier une ligne déjà lue (par
 * exemple après l'avoir verrouillée dans une transaction).
 */
export function visibleParClient(publication: {
  statut: Publication["statut"];
  validation: Publication["validation"];
}): boolean {
  return (
    !(STATUTS_CACHES_AU_CLIENT as readonly string[]).includes(publication.statut) &&
    publication.validation !== "A_ENVOYER"
  );
}

/**
 * Le niveau demandé est-il permis, une fois l'accès à la marque acquis ?
 * `droitEnBase` : droit relu en base, celui de l'appartenance (client) ou du
 * lien de partage ; ignoré pour l'équipe. Pour un lien, le droit porté par
 * l'acteur ET celui relu en base doivent tous deux permettre de valider.
 */
export function niveauPermis(
  acteur: Acteur,
  niveau: NiveauAcces,
  droitEnBase: DroitClient | null,
): boolean {
  if (estEquipe(acteur)) return true; // l'équipe peut aussi approuver en interne
  if (niveau === "lecture") return true;
  if (niveau === "ecriture") return false;
  if (acteur.type === "lien" && acteur.droit !== "VALIDATION") return false;
  return droitEnBase === "VALIDATION";
}

// ───────────────────────── Contrôles avec la base ─────────────────────────

// Messages sans tutoiement ni vouvoiement : ils s'affichent aussi bien à
// l'équipe qu'aux clients.
const INTROUVABLE_MARQUE = "Ce client est introuvable ou n'est pas accessible avec ce compte.";
export const INTROUVABLE_PUBLICATION =
  "Cette publication est introuvable ou n'est pas accessible avec ce compte.";

function messageInterdit(niveau: NiveauAcces): string {
  return niveau === "validation"
    ? "Cet accès permet de consulter les publications, pas de les valider."
    : "Cet accès ne permet pas de faire cette modification.";
}

/**
 * Droit relu en base : celui du lien de partage (s'il porte bien sur cette
 * marque) ou de l'appartenance du client. Null pour l'équipe ou sans droit.
 */
async function droitSurMarque(acteur: Acteur, marqueId: string): Promise<DroitClient | null> {
  if (acteur.type === "lien") {
    const lien = await prisma.lienPartage.findFirst({
      where: { AND: [whereLienValable(acteur, new Date()), { marqueId }] },
      select: { droit: true },
    });
    return lien?.droit ?? null;
  }
  if (acteur.role !== "CLIENT") return null;
  const appartenance = await prisma.appartenance.findUnique({
    where: { userId_marqueId: { userId: acteur.id, marqueId } },
    select: { droit: true },
  });
  return appartenance?.droit ?? null;
}

/**
 * Renvoie la marque si l'acteur y a accès au niveau demandé, sinon lève
 * `ErreurAcces`. Une marque hors de portée est « introuvable » : on ne révèle
 * pas son existence.
 */
export async function exigerAccesMarque(
  acteur: Acteur,
  marqueId: string,
  niveau: NiveauAcces,
): Promise<Marque> {
  if (!marqueId) throw new ErreurAcces("introuvable", INTROUVABLE_MARQUE);
  const marque = await prisma.marque.findFirst({
    where: { AND: [{ id: marqueId }, whereMarques(acteur)] },
  });
  if (!marque) throw new ErreurAcces("introuvable", INTROUVABLE_MARQUE);

  const droit = await droitSurMarque(acteur, marque.id);
  if (!niveauPermis(acteur, niveau, droit)) {
    throw new ErreurAcces("interdit", messageInterdit(niveau));
  }
  return marque;
}

/**
 * Renvoie la publication si l'acteur y a accès au niveau demandé, sinon lève
 * `ErreurAcces`. Un brouillon ou une publication pas encore envoyée en
 * validation est « introuvable » pour un client.
 */
export async function exigerAccesPublication(
  acteur: Acteur,
  publicationId: string,
  niveau: NiveauAcces,
): Promise<Publication> {
  if (!publicationId) throw new ErreurAcces("introuvable", INTROUVABLE_PUBLICATION);
  const publication = await prisma.publication.findFirst({
    where: { AND: [{ id: publicationId }, wherePublications(acteur)] },
  });
  if (!publication) throw new ErreurAcces("introuvable", INTROUVABLE_PUBLICATION);

  const droit = await droitSurMarque(acteur, publication.marqueId);
  if (!niveauPermis(acteur, niveau, droit)) {
    throw new ErreurAcces("interdit", messageInterdit(niveau));
  }
  return publication;
}
