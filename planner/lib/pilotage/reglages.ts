/**
 * Lectures des réglages : journal des e-mails, journal d'activité, chiffres.
 *
 * Toutes sont réservées à l'administrateur et commencent par
 * `exigerAdministrateur(acteur)`, qui lève `ErreurAcces("interdit")` pour tout
 * autre acteur. En mode essai, le journal des e-mails contient des liens de
 * connexion entiers : il ne doit sortir nulle part ailleurs.
 *
 * Côté serveur uniquement (charge Prisma). Résultats sérialisables.
 */
import type { Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { libelleEvenement } from "@planner/lib/labels";
import type { Acteur } from "@planner/lib/permissions";
import { exigerAdministrateur } from "@planner/lib/pilotage/acces";
import { extraireLiens, htmlPourApercu } from "@planner/lib/pilotage/apercu-email";
import {
  conditionApres,
  ecrireCurseur,
  fusionner,
  lireCurseur,
} from "@planner/lib/pilotage/curseur";
import {
  AUDIT_HORS_HISTORIQUE,
  FAMILLES_AUDIT_DANS_L_HISTORIQUE,
  libelleAudit,
  precisionAudit,
  precisionEvenement,
} from "@planner/lib/pilotage/textes";
import type {
  ApercuEmail,
  ChiffresDonnees,
  ChoixFiltresActivite,
  FiltresActivite,
  LigneActivite,
  LigneEmail,
  PageActivite,
  PageEmails,
} from "@planner/lib/pilotage/types";
import { nomPublication } from "@planner/lib/publications/nom";

export const EMAILS_PAR_PAGE = 20;
export const ACTIVITE_PAR_PAGE = 30;
const PAR_PAGE_MAX = 100;
/** Valeur du filtre « personne » pour les gestes automatiques. */
export const PERSONNE_MOTEUR = "moteur";

function borner(valeur: number | undefined, defaut: number): number {
  return Math.min(PAR_PAGE_MAX, Math.max(1, Math.floor(valeur ?? defaut)));
}

// ───────────────────────── E-mails ─────────────────────────

const SELECTION_EMAIL = {
  id: true,
  createdAt: true,
  destinataire: true,
  sujet: true,
  mode: true,
  ok: true,
  erreur: true,
} satisfies Prisma.EmailLogSelect;

type EmailLu = Prisma.EmailLogGetPayload<{ select: typeof SELECTION_EMAIL }>;

function versLigneEmail(email: EmailLu): LigneEmail {
  return {
    id: email.id,
    quand: email.createdAt.toISOString(),
    destinataire: email.destinataire,
    sujet: email.sujet,
    issue: !email.ok ? "echec" : email.mode === "ESSAI" ? "simule" : "envoye",
    erreur: email.ok ? null : (email.erreur ?? "").trim() || null,
  };
}

/** Journal des e-mails, du plus récent au plus ancien. */
export async function journalEmails(
  acteur: Acteur,
  options: { page?: number; parPage?: number } = {},
): Promise<PageEmails> {
  exigerAdministrateur(acteur);
  const parPage = borner(options.parPage, EMAILS_PAR_PAGE);
  const total = await prisma.emailLog.count();
  const nbPages = Math.max(1, Math.ceil(total / parPage));
  // Une page au-delà de la fin retombe sur la dernière.
  const page = Math.min(nbPages, Math.max(1, Math.floor(options.page ?? 1)));
  const emails = await prisma.emailLog.findMany({
    select: SELECTION_EMAIL,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * parPage,
    take: parPage,
  });
  return { emails: emails.map(versLigneEmail), total, page, parPage, nbPages };
}

/** Un e-mail du journal, prêt pour l'aperçu ; null s'il n'existe pas (ou plus). */
export async function emailPourApercu(acteur: Acteur, id: string): Promise<ApercuEmail | null> {
  exigerAdministrateur(acteur);
  if (!id) return null;
  const email = await prisma.emailLog.findUnique({
    where: { id },
    select: { ...SELECTION_EMAIL, html: true },
  });
  if (!email) return null;
  return {
    ...versLigneEmail(email),
    html: htmlPourApercu(email.html),
    liens: extraireLiens(email.html),
  };
}

// ───────────────────────── Journal d'activité ─────────────────────────

const SELECTION_EVENEMENT = {
  id: true,
  action: true,
  auteurNom: true,
  detail: true,
  createdAt: true,
  marque: { select: { id: true, nom: true } },
  publication: {
    select: { id: true, titre: true, texte: true, marque: { select: { id: true, nom: true } } },
  },
} satisfies Prisma.EvenementSelect;

const SELECTION_AUDIT = {
  id: true,
  action: true,
  userId: true,
  entite: true,
  entiteId: true,
  metadata: true,
  createdAt: true,
  user: { select: { nom: true } },
} satisfies Prisma.AuditLogSelect;

type EvenementLu = Prisma.EvenementGetPayload<{ select: typeof SELECTION_EVENEMENT }>;
type AuditLu = Prisma.AuditLogGetPayload<{ select: typeof SELECTION_AUDIT }>;

/** Sans les lignes d'audit que l'historique raconte déjà (voir lib/pilotage/textes.ts). */
const AUDIT_SANS_DOUBLON: Prisma.AuditLogWhereInput = {
  OR: [
    { action: { in: [...AUDIT_HORS_HISTORIQUE] } },
    {
      NOT: {
        OR: FAMILLES_AUDIT_DANS_L_HISTORIQUE.map((famille) => ({
          action: { startsWith: famille },
        })),
      },
    },
  ],
};

/** Client auquel une ligne d'audit se rattache, d'après ce que les modules y écrivent. */
function marqueDeLAudit(a: Pick<AuditLu, "entite" | "entiteId" | "metadata">): string | null {
  if (a.entite === "Marque" && a.entiteId) return a.entiteId;
  const m = a.metadata;
  if (m !== null && typeof m === "object" && !Array.isArray(m)) {
    const id = (m as Record<string, unknown>).marqueId;
    if (typeof id === "string" && id) return id;
  }
  return null;
}

/** Noms des clients et des comptes que les lignes d'audit d'une page désignent. */
interface ContexteAudit {
  marques: Map<string, { id: string; nom: string }>;
  comptes: Map<string, string>;
}

async function lireContexteAudit(audits: readonly AuditLu[]): Promise<ContexteAudit> {
  const idsMarques = [...new Set(audits.flatMap((a) => marqueDeLAudit(a) ?? []))];
  const idsComptes = [
    ...new Set(audits.flatMap((a) => (a.entite === "User" && a.entiteId ? [a.entiteId] : []))),
  ];
  const [marques, comptes] = await Promise.all([
    idsMarques.length > 0
      ? prisma.marque.findMany({ where: { id: { in: idsMarques } }, select: { id: true, nom: true } })
      : Promise.resolve([]),
    idsComptes.length > 0
      ? prisma.user.findMany({ where: { id: { in: idsComptes } }, select: { id: true, nom: true } })
      : Promise.resolve([]),
  ]);
  return {
    marques: new Map(marques.map((m) => [m.id, m])),
    comptes: new Map(comptes.map((c) => [c.id, c.nom])),
  };
}

function ligneEvenement(e: EvenementLu): LigneActivite {
  const marque = e.marque ?? e.publication?.marque ?? null;
  return {
    cle: `e-${e.id}`,
    quand: e.createdAt.toISOString(),
    qui: (e.auteurNom ?? "").trim() || "Automatique (moteur de publication)",
    quoi: libelleEvenement(e.action),
    precision: precisionEvenement(e.action, e.detail),
    marque,
    publication: e.publication
      ? { id: e.publication.id, nom: nomPublication(e.publication, 80) }
      : null,
  };
}

/** Qui afficher pour une ligne d'audit qui n'a pas, ou plus, de compte. */
function quiSansCompte(a: AuditLu): string {
  if (a.userId !== null) return "Compte supprimé";
  if (a.action === "connexion.lien_refuse") return "Personne non identifiée";
  // Une connexion a toujours un compte : il a été supprimé depuis.
  if (a.action.startsWith("connexion.")) return "Compte supprimé depuis";
  return "Automatique";
}

function ligneAudit(a: AuditLu, contexte: ContexteAudit): LigneActivite {
  const nom = (a.user?.nom ?? "").trim();
  const marqueId = marqueDeLAudit(a);
  const cible = a.entite === "User" && a.entiteId ? contexte.comptes.get(a.entiteId) : null;
  return {
    cle: `a-${a.id}`,
    quand: a.createdAt.toISOString(),
    qui: nom || quiSansCompte(a),
    quoi: libelleAudit(a.action),
    precision: precisionAudit(a.action, a.metadata, { cible }),
    marque: (marqueId ? contexte.marques.get(marqueId) : null) ?? null,
    publication: null,
  };
}

/**
 * Journal d'activité : historique des publications et des clients, et journal
 * d'audit, réunis du plus récent au plus ancien.
 *
 * Une action écrite dans les deux journaux (création d'un client, d'un canal,
 * d'un lien de partage, invitation d'un contact) n'apparaît qu'une fois, par
 * l'historique.
 *
 * Filtre par client : son historique, celui de ses publications, et les
 * lignes d'audit qui le désignent (médias, par exemple).
 * Filtre par personne : ses gestes dans les deux journaux ; « moteur » montre
 * les gestes automatiques.
 */
export async function journalActivite(
  acteur: Acteur,
  filtres: FiltresActivite = {},
): Promise<PageActivite> {
  exigerAdministrateur(acteur);
  const parPage = borner(filtres.parPage, ACTIVITE_PAR_PAGE);
  const curseur = lireCurseur(filtres.curseur);
  const marqueId = (filtres.marqueId ?? "").trim() || null;
  const personne = (filtres.personne ?? "").trim() || null;

  const whereEvenements: Prisma.EvenementWhereInput[] = [conditionApres(curseur, "e")];
  const whereAudits: Prisma.AuditLogWhereInput[] = [
    conditionApres(curseur, "a"),
    AUDIT_SANS_DOUBLON,
  ];
  if (marqueId) {
    whereEvenements.push({ OR: [{ marqueId }, { publication: { marqueId } }] });
    whereAudits.push({
      OR: [
        { entite: "Marque", entiteId: marqueId },
        { metadata: { path: ["marqueId"], equals: marqueId } },
      ],
    });
  }
  if (personne === PERSONNE_MOTEUR) {
    whereEvenements.push({ auteurId: null, auteurNom: null });
    // Sans compte et hors connexions : ce qui s'est fait tout seul. (Une
    // connexion sans compte est celle d'un compte supprimé depuis.)
    whereAudits.push({ userId: null, NOT: { action: { startsWith: "connexion." } } });
  } else if (personne) {
    whereEvenements.push({ auteurId: personne });
    whereAudits.push({ userId: personne });
  }

  const [evenements, audits] = await Promise.all([
    prisma.evenement.findMany({
      where: { AND: whereEvenements },
      select: SELECTION_EVENEMENT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: parPage + 1,
    }),
    prisma.auditLog.findMany({
      where: { AND: whereAudits },
      select: SELECTION_AUDIT,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: parPage + 1,
    }),
  ]);

  const fusion = fusionner(
    evenements.map((e) => ({ instant: e.createdAt.getTime(), lu: e })),
    audits.map((a) => ({ instant: a.createdAt.getTime(), lu: a })),
  );
  const page = fusion.slice(0, parPage);
  const derniere = page[page.length - 1];
  const contexte = await lireContexteAudit(
    page.flatMap((entree) => (entree.source === "a" ? [entree.ligne.lu] : [])),
  );

  return {
    lignes: page.map((entree) =>
      entree.source === "e"
        ? ligneEvenement(entree.ligne.lu)
        : ligneAudit(entree.ligne.lu, contexte),
    ),
    suite:
      fusion.length > parPage && derniere
        ? ecrireCurseur({
            instant: derniere.ligne.instant,
            source: derniere.source,
            id: derniere.ligne.lu.id,
          })
        : null,
  };
}

/** Clients et personnes proposés dans les filtres du journal d'activité. */
export async function choixFiltresActivite(acteur: Acteur): Promise<ChoixFiltresActivite> {
  exigerAdministrateur(acteur);
  const [marques, personnes] = await Promise.all([
    prisma.marque.findMany({
      select: { id: true, nom: true, archive: true },
      orderBy: [{ archive: "asc" }, { nom: "asc" }],
    }),
    prisma.user.findMany({
      select: { id: true, nom: true, role: true, actif: true },
      orderBy: [{ role: "asc" }, { nom: "asc" }],
    }),
  ]);
  return { marques, personnes };
}

// ───────────────────────── Données ─────────────────────────

/** Ce que contient la base, en chiffres. Lecture seule. */
export async function chiffresDonnees(acteur: Acteur): Promise<ChiffresDonnees> {
  exigerAdministrateur(acteur);
  const [
    clientsActifs,
    clientsArchives,
    canauxParMoteur,
    canauxAReconnecter,
    publicationsParStatut,
    medias,
    equipe,
    contacts,
    emails,
  ] = await Promise.all([
    prisma.marque.count({ where: { archive: false } }),
    prisma.marque.count({ where: { archive: true } }),
    prisma.canal.groupBy({ by: ["fournisseur"], _count: { _all: true } }),
    prisma.canal.count({ where: { actif: true, statutConnexion: "A_RECONNECTER" } }),
    prisma.publication.groupBy({ by: ["statut"], _count: { _all: true } }),
    prisma.media.aggregate({ _count: { _all: true }, _sum: { tailleOctets: true } }),
    prisma.user.count({ where: { role: { in: ["ADMIN", "COLLABORATEUR"] }, actif: true } }),
    prisma.user.count({ where: { role: "CLIENT", actif: true } }),
    prisma.emailLog.count(),
  ]);

  const parMoteur = canauxParMoteur
    .map((g) => ({ fournisseur: g.fournisseur, nombre: g._count._all }))
    .sort((a, b) => b.nombre - a.nombre);
  const parStatut = publicationsParStatut
    .map((g) => ({ statut: g.statut, nombre: g._count._all }))
    .sort((a, b) => b.nombre - a.nombre);

  return {
    clients: { actifs: clientsActifs, archives: clientsArchives },
    canaux: {
      total: parMoteur.reduce((somme, g) => somme + g.nombre, 0),
      aReconnecter: canauxAReconnecter,
      parMoteur,
    },
    publications: { total: parStatut.reduce((somme, g) => somme + g.nombre, 0), parStatut },
    medias: { total: medias._count._all, tailleOctets: Number(medias._sum.tailleOctets ?? 0) },
    comptes: { equipe, contacts },
    emails,
  };
}
