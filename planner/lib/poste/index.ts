/**
 * Poste de publication : fenêtres de navigateur connectées (contrat, section 14).
 *
 * Le poste (`npm run poste`) tourne sur une machine allumée en permanence. Il
 * vient chercher son travail ici et rend ses résultats ici ; l'application ne
 * l'appelle jamais. Ce fichier tient :
 *
 *   - la file de travail (`prendreTravail`, `rendreResultat`) ;
 *   - l'état des fenêtres (`signalerSession`, `battement`, `etatPoste`) ;
 *   - ce que l'équipe fait depuis l'écran « Connexions » (créer une fenêtre,
 *     demander son ouverture pour s'y connecter, y rattacher un canal).
 *
 * Aucun mot de passe ni cookie ne passe par ici : la session vit dans le
 * dossier du profil du navigateur, sur la machine du poste.
 */
import { Prisma, type Reseau, type StatutConnexion, type TypeTravailPoste } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import { instantSql } from "@planner/lib/moteur/sql";
import { estEquipe, exigerAccesMarque, whereMarques, type Acteur } from "@planner/lib/permissions";
import {
  FORMAT_CONFIRMER,
  FORMAT_PROGRAMMER,
  marquerPrise,
  poursuivre,
  rabattreEnRetard,
  reprendreInterrompu,
  RETARD_MAX_MINUTES,
} from "@planner/lib/poste/avance";

// ───────────────────────── Constantes ─────────────────────────

/** Réseaux qu'une fenêtre connectée peut publier (un site web se publie à la main). */
export const RESEAUX_FENETRE = [
  "INSTAGRAM",
  "FACEBOOK",
  "LINKEDIN",
  "TIKTOK",
  "YOUTUBE",
  "GBP",
] as const satisfies readonly Reseau[];

/** Le poste est « en ligne » s'il a appelé il y a moins de tant de secondes. */
export const POSTE_EN_LIGNE_SECONDES = 90;

/**
 * Version du poste à partir de laquelle il sait lire les chiffres d'un compte
 * (travail LIRE_STATISTIQUES). Un poste plus ancien ne reçoit jamais ce travail :
 * il le prendrait pour une publication.
 */
export const VERSION_POSTE_STATISTIQUES = 2;

/**
 * Version du poste à partir de laquelle il sait faire les travaux « de fenêtre »
 * écrits dans les parcours (chercher des sons, suivre les activités).
 */
export const VERSION_POSTE_TRAVAUX = 3;

/** Travaux qui ne publient rien et ne changent pas l'état d'une fenêtre : interrompus, ils échouent simplement. */
export const TRAVAUX_SANS_SUITE = ["LIRE_STATISTIQUES", "CHERCHER_SONS", "SUIVRE_ACTIVITE"] as const satisfies readonly TypeTravailPoste[];

/** Un travail « en cours » depuis plus longtemps est considéré comme interrompu. */
export const TRAVAIL_INTERROMPU_MINUTES = 15;

export const ISSUES_POSTE = ["publie", "a_blanc", "fait", "intervention", "a_verifier", "erreur", "programme", "non_programmable", "pas_encore"] as const;
export type IssuePoste = (typeof ISSUES_POSTE)[number];

const ISSUES_REUSSIES: readonly IssuePoste[] = ["publie", "a_blanc", "fait"];

// ───────────────────────── Vues ─────────────────────────

export interface SessionVue {
  id: string;
  reseau: Reseau;
  libelle: string;
  compte: string | null;
  statut: StatutConnexion;
  incident: string | null;
  fenetreOuverte: boolean;
  derniereVerifLe: string | null;
  /** `complement` : le compte publie par la connexion Meta, la fenêtre ne pose que ce que Meta ne sait pas poser. */
  canaux: { id: string; libelle: string; marqueId: string; marqueNom: string; complement: boolean }[];
  /** Un ordre (ouvrir, vérifier, fermer) attend que le poste le prenne. */
  ordreEnAttente: boolean;
}

export interface EtatPoste {
  /** ISO 8601, ou null si le poste n'a jamais appelé. */
  vuLe: string | null;
  enLigne: boolean;
  version: string | null;
}

/** Ce que le poste reçoit pour une publication. */
export interface ChargePublication {
  cibleId: string;
  publicationId: string;
  marque: string;
  compte: { libelle: string; identifiant: string | null; url: string | null; sousType: string | null };
  format: string;
  texte: string;
  textePublie: boolean;
  titre: string | null;
  options: Prisma.JsonValue;
  premierCommentaire: string | null;
  /** `id` : pour rattacher un texte alternatif à son image. */
  medias: { id?: string; nom: string; type: string; mime: string; url: string }[];
  /** Image de couverture choisie dans la médiathèque (Reel d'une page Facebook, Reel Instagram), hors médias publiés. */
  couverture?: { nom: string; mime: string; url: string } | null;
  /** LinkedIn et TikTok : l'instant prévu (ISO). Le reste de la programmation d'avance est dans lib/poste/avance.ts. */
  heurePrevue?: string;
}

/** Ce que le poste reçoit pour lire les chiffres d'un compte (travail LIRE_STATISTIQUES). */
export interface ChargeStatistiques {
  canalId: string;
  compte: { libelle: string; identifiant: string | null; url: string | null; sousType: string | null };
  /** TikTok : lire aussi les vues de chaque vidéo dans « Publications » (contrat, section 41). */
  resultats?: boolean;
}

/** Ce que le poste reçoit pour un travail de fenêtre (CHERCHER_SONS, SUIVRE_ACTIVITE) : le compte et la demande. */
export interface ChargeFenetre {
  canalId: string;
  [cle: string]: unknown;
}

export interface TravailPourPoste {
  id: string;
  type: TypeTravailPoste;
  sessionId: string;
  reseau: Reseau;
  libelleSession: string;
  aBlanc: boolean;
  charge: ChargePublication | ChargeStatistiques | ChargeFenetre | null;
}

// ───────────────────────── Battement ─────────────────────────

export async function battement(version: string | null, maintenant: Date = new Date()): Promise<void> {
  await prisma.battementPoste.upsert({
    where: { id: "poste" },
    create: { id: "poste", vuLe: maintenant, version },
    update: { vuLe: maintenant, version },
  });
}

export async function etatPoste(maintenant: Date = new Date()): Promise<EtatPoste> {
  const ligne = await prisma.battementPoste.findUnique({ where: { id: "poste" } });
  if (!ligne) return { vuLe: null, enLigne: false, version: null };
  return {
    vuLe: ligne.vuLe.toISOString(),
    enLigne: maintenant.getTime() - ligne.vuLe.getTime() <= POSTE_EN_LIGNE_SECONDES * 1000,
    version: ligne.version,
  };
}

/** Identifiants des fenêtres qui existent : le poste efface de son disque les profils des autres. */
export async function sessionsConnues(): Promise<string[]> {
  const sessions = await prisma.sessionNavigateur.findMany({ select: { id: true } });
  return sessions.map((s) => s.id);
}

// ───────────────────────── File de travail (côté poste) ─────────────────────────

/**
 * Donne au poste son prochain travail, ou null. Un seul travail à la fois, et
 * jamais deux en même temps dans la même fenêtre. Les ordres (ouvrir une
 * fenêtre, vérifier) passent avant les publications ; une publication n'est
 * donnée qu'à partir de son heure. Un montage passe juste après : sa vidéo a une heure de parution, alors qu'au
 * réveil de l'ordinateur des dizaines de lectures attendent. La lecture des chiffres vient ensuite, et
 * n'est donnée qu'à un poste qui sait la faire (`versionPoste`).
 */
export async function prendreTravail(
  maintenant: Date = new Date(),
  /** `sessionIds` (tests) : ne regarder que ces fenêtres, pour ne jamais toucher à la vraie file. */
  portee: { sessionIds?: string[]; versionPoste?: number } = {},
): Promise<TravailPourPoste | null> {
  const saitLire = (portee.versionPoste ?? 0) >= VERSION_POSTE_STATISTIQUES;
  const sansLecture = saitLire ? Prisma.empty : Prisma.sql`AND t2.type <> 'LIRE_STATISTIQUES'`;
  const sansTravaux =
    (portee.versionPoste ?? 0) >= VERSION_POSTE_TRAVAUX
      ? Prisma.empty
      : Prisma.sql`AND t2.type NOT IN ('CHERCHER_SONS', 'SUIVRE_ACTIVITE')`;
  const seulement = portee.sessionIds?.length
    ? Prisma.sql`AND t2."sessionId" IN (${Prisma.join(portee.sessionIds)})`
    : Prisma.empty;
  const memesFenetres = portee.sessionIds?.length
    ? Prisma.sql`AND e."sessionId" IN (${Prisma.join(portee.sessionIds)})`
    : Prisma.empty;
  // Un travail resté « en cours » trop longtemps a été interrompu (poste arrêté
  // en plein parcours). On ne le redonne jamais : pour une publication, il faut
  // regarder le réseau avant de relancer.
  const limite = new Date(maintenant.getTime() - TRAVAIL_INTERROMPU_MINUTES * 60_000);
  const interrompus = {
    statut: "EN_COURS" as const,
    prisLe: { lt: limite },
    ...(portee.sessionIds?.length ? { sessionId: { in: portee.sessionIds } } : {}),
  };
  // Une lecture de chiffres interrompue n'a rien laissé derrière elle : simple échec.
  await prisma.travailPoste.updateMany({
    where: { ...interrompus, type: { in: [...TRAVAUX_SANS_SUITE] } },
    data: {
      statut: "ECHEC",
      termineLe: maintenant,
      issue: "erreur",
      message: "Le poste s'est arrêté pendant ce travail. Rien n'a été relevé.",
    },
  });
  // Un post en cours de programmation : repris s'il est sûr que rien n'est parti.
  const coupes = await prisma.travailPoste.findMany({ where: { ...interrompus, type: "PUBLIER" } });
  for (const coupe of coupes) await reprendreInterrompu(coupe, maintenant);
  await rabattreEnRetard(maintenant, seulement);
  await prisma.travailPoste.updateMany({
    where: { ...interrompus, type: { notIn: [...TRAVAUX_SANS_SUITE] } },
    data: {
      statut: "ECHEC",
      termineLe: maintenant,
      issue: "a_verifier",
      message:
        "Le poste de publication s'est arrêté pendant ce travail. Regarde sur le réseau si la publication est partie avant de relancer.",
    },
  });

  const pris = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    UPDATE travaux_poste t
       SET statut = 'EN_COURS', "prisLe" = ${instantSql(maintenant)}
     WHERE t.id IN (
       SELECT t2.id
         FROM travaux_poste t2
        WHERE t2.statut = 'EN_ATTENTE'
          AND (t2."pasAvant" IS NULL OR t2."pasAvant" <= ${instantSql(maintenant)})
          ${seulement}
          ${sansLecture}
          ${sansTravaux}
          AND (t2.charge->>'heurePrevue' IS NULL OR t2.charge->>'format' = ${FORMAT_CONFIRMER}
               OR (t2.charge->>'heurePrevue')::timestamptz AT TIME ZONE 'UTC' > ${instantSql(new Date(maintenant.getTime() - RETARD_MAX_MINUTES * 60_000))})
          AND NOT EXISTS (SELECT 1 FROM travaux_poste e WHERE e.statut = 'EN_COURS' ${memesFenetres})
        ORDER BY (CASE WHEN t2.type = 'PUBLIER' THEN 1 WHEN t2.charge->>'mode' IN ('monter', 'exemple') THEN 2 WHEN t2.type = 'LIRE_STATISTIQUES' THEN 3 WHEN t2.type = 'SUIVRE_ACTIVITE' THEN 4 ELSE 0 END) ASC,
                 (CASE WHEN t2.charge->>'format' IN (${FORMAT_PROGRAMMER}, ${FORMAT_CONFIRMER}) THEN 1 ELSE 0 END) ASC,
                 t2."pasAvant" ASC NULLS FIRST, t2."createdAt" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
    RETURNING t.id
  `);
  const id = pris[0]?.id;
  if (!id) return null;

  const travail = await prisma.travailPoste.findUnique({
    where: { id },
    include: { session: { select: { reseau: true, libelle: true } } },
  });
  if (!travail) return null;
  const charge = await marquerPrise(travail);
  return {
    id: travail.id,
    type: travail.type,
    sessionId: travail.sessionId,
    reseau: travail.session.reseau,
    libelleSession: travail.session.libelle,
    aBlanc: travail.aBlanc,
    charge: (charge as unknown as TravailPourPoste["charge"]) ?? null,
  };
}

export const SchemaResultat = z.object({
  travailId: z.string().trim().min(1).max(80),
  issue: z.enum(ISSUES_POSTE),
  message: z.string().trim().max(2000).nullish(),
  urlPublique: z.string().trim().url().max(2000).nullish(),
  /** Capture JPEG en base64 (sans préfixe data:). 3 Mo au plus. */
  preuve: z.string().max(4_200_000).nullish(),
  /** Chiffres lus dans la fenêtre (travail LIRE_STATISTIQUES). */
  chiffres: z.object({ abonnes: z.number().int().min(0).max(2_000_000_000) }).nullish(),
  /** Données rendues par un travail de fenêtre (sons trouvés, activités lues). */
  donnees: z.record(z.string(), z.unknown()).nullish(),
});
export type SaisieResultat = z.input<typeof SchemaResultat>;

/**
 * Enregistre ce que le poste a fait. Le moteur lit ensuite ce résultat à son
 * prochain passage (fournisseur NAVIGATEUR, `verifier`). Un contrôle de
 * sécurité ou une déconnexion met la fenêtre « à reconnecter ».
 */
export async function rendreResultat(saisie: SaisieResultat, maintenant: Date = new Date()): Promise<boolean> {
  const lu = SchemaResultat.parse(saisie);
  const reussi = ISSUES_REUSSIES.includes(lu.issue);
  const preuve = lu.preuve ? Buffer.from(lu.preuve, "base64") : null;

  const enCours = await prisma.travailPoste.findUnique({ where: { id: lu.travailId } });
  if (enCours?.statut === "EN_COURS" && enCours.type === "PUBLIER" && (await poursuivre(enCours, lu.issue, preuve, maintenant))) {
    // Une étape de plus à faire plus tard ; seule une fenêtre bloquée est signalée tout de suite.
    if (lu.issue === "intervention") await signalerBlocage(enCours.sessionId, lu.message, maintenant);
    return true;
  }

  const maj = await prisma.travailPoste.updateMany({
    where: { id: lu.travailId, statut: "EN_COURS" },
    data: {
      statut: reussi ? "FAIT" : "ECHEC",
      termineLe: maintenant,
      issue: lu.issue,
      message: lu.message ?? null,
      urlPublique: lu.urlPublique ?? null,
      ...(preuve ? { preuve } : {}),
      ...(lu.donnees ? { resultat: lu.donnees as Prisma.InputJsonValue } : {}),
    },
  });
  if (maj.count !== 1) return false;

  if (lu.issue === "intervention") {
    const travail = await prisma.travailPoste.findUnique({
      where: { id: lu.travailId },
      select: { sessionId: true, type: true },
    });
    // Une lecture de chiffres arrêtée par un contrôle ne change pas l'état d'une
    // fenêtre qui publie : la déconnexion réelle est signalée à part par le poste.
    if (travail && !(TRAVAUX_SANS_SUITE as readonly TypeTravailPoste[]).includes(travail.type)) {
      await signalerBlocage(travail.sessionId, lu.message, maintenant);
    }
  }
  return true;
}

function signalerBlocage(sessionId: string, message: string | null | undefined, maintenant: Date): Promise<void> {
  return marquerSession(sessionId, {
    statut: "A_RECONNECTER",
    incident: message ?? "Le réseau demande une vérification dans la fenêtre. Ouvre-la et règle ce qu'il demande.",
    maintenant,
  });
}

export const SchemaSignalSession = z.object({
  sessionId: z.string().trim().min(1).max(80),
  connecte: z.boolean(),
  compte: z.string().trim().max(200).nullish(),
  fenetreOuverte: z.boolean().optional(),
  incident: z.string().trim().max(1000).nullish(),
});
export type SaisieSignalSession = z.input<typeof SchemaSignalSession>;

/** Le poste dit dans quel état est une fenêtre (connectée ou non, ouverte ou non). */
export async function signalerSession(saisie: SaisieSignalSession, maintenant: Date = new Date()): Promise<void> {
  const lu = SchemaSignalSession.parse(saisie);
  const actuelle = await prisma.sessionNavigateur.findUnique({
    where: { id: lu.sessionId },
    select: { statut: true },
  });
  if (!actuelle) return;
  // Une fenêtre jamais connectée reste « non connectée » ; une fenêtre qui
  // l'a été et ne l'est plus passe « à reconnecter ».
  const statut: StatutConnexion = lu.connecte
    ? "CONNECTE"
    : actuelle.statut === "NON_CONNECTE"
      ? "NON_CONNECTE"
      : "A_RECONNECTER";
  await marquerSession(lu.sessionId, {
    statut,
    compte: lu.compte ?? undefined,
    fenetreOuverte: lu.fenetreOuverte,
    incident: lu.connecte ? null : (lu.incident ?? undefined),
    maintenant,
  });
}

async function marquerSession(
  sessionId: string,
  p: {
    statut: StatutConnexion;
    compte?: string;
    fenetreOuverte?: boolean;
    incident?: string | null;
    maintenant: Date;
  },
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.sessionNavigateur.update({
      where: { id: sessionId },
      data: {
        statut: p.statut,
        derniereVerifLe: p.maintenant,
        ...(p.compte !== undefined ? { compte: p.compte } : {}),
        ...(p.fenetreOuverte !== undefined ? { fenetreOuverte: p.fenetreOuverte } : {}),
        ...(p.incident !== undefined ? { incident: p.incident } : {}),
      },
    });
    // Les canaux rattachés suivent l'état de leur fenêtre.
    await tx.canal.updateMany({
      where: { sessionId, fournisseur: "NAVIGATEUR" },
      data: {
        statutConnexion: p.statut,
        derniereVerifLe: p.maintenant,
        erreurConnexion:
          p.statut === "A_RECONNECTER"
            ? (p.incident ?? "La fenêtre connectée de ce compte est à reconnecter (écran « Connexions »).")
            : null,
      },
    });
  });
}

/** La capture de fin d'un travail, pour l'équipe uniquement. */
export async function preuveDuTravail(acteur: Acteur, travailId: string): Promise<Buffer | null> {
  if (!estEquipe(acteur)) throw new ErreurAcces("introuvable", "Cette capture est introuvable.");
  const travail = await prisma.travailPoste.findUnique({
    where: { id: travailId },
    select: { preuve: true, cibleId: true },
  });
  if (!travail?.preuve) return null;
  if (travail.cibleId) {
    // La capture montre un compte client : seul qui a accès à ce client la voit.
    const cible = await prisma.cible.findFirst({
      where: { id: travail.cibleId, publication: { marque: whereMarques(acteur) } },
      select: { id: true },
    });
    if (!cible) throw new ErreurAcces("introuvable", "Cette capture est introuvable.");
  }
  return Buffer.from(travail.preuve);
}

/**
 * Pour chaque cible, l'identifiant du dernier travail qui a rendu une capture
 * (elle se lit par `/api/planner/poste/preuve/[id]`). À n'appeler que pour des cibles
 * que l'acteur a déjà le droit de voir ; réservé à l'équipe.
 */
export async function preuvesDesCibles(acteur: Acteur, cibleIds: string[]): Promise<Record<string, string>> {
  if (!estEquipe(acteur) || cibleIds.length === 0) return {};
  const travaux = await prisma.travailPoste.findMany({
    where: { cibleId: { in: cibleIds }, preuve: { not: null } },
    orderBy: { tentative: "asc" },
    select: { id: true, cibleId: true },
  });
  const parCible: Record<string, string> = {};
  for (const travail of travaux) {
    if (travail.cibleId) parCible[travail.cibleId] = travail.id; // la tentative la plus récente gagne
  }
  return parCible;
}

// ───────────────────────── Écran « Connexions » (équipe) ─────────────────────────

function exigerEquipe(acteur: Acteur): void {
  if (!estEquipe(acteur)) {
    throw new ErreurAcces("interdit", "Cette action est réservée à l'équipe.");
  }
}

export async function listerSessions(acteur: Acteur): Promise<SessionVue[]> {
  exigerEquipe(acteur);
  const sessions = await prisma.sessionNavigateur.findMany({
    orderBy: [{ reseau: "asc" }, { libelle: "asc" }],
    include: {
      canaux: {
        where: { fournisseur: { in: ["NAVIGATEUR", "META"] }, marque: whereMarques(acteur) },
        orderBy: { libelle: "asc" },
        select: { id: true, libelle: true, marqueId: true, fournisseur: true, marque: { select: { nom: true } } },
      },
      travaux: {
        where: { statut: { in: ["EN_ATTENTE", "EN_COURS"] }, type: { notIn: ["PUBLIER", ...TRAVAUX_SANS_SUITE] } },
        select: { id: true },
        take: 1,
      },
    },
  });
  return sessions.map((s) => ({
    id: s.id,
    reseau: s.reseau,
    libelle: s.libelle,
    compte: s.compte,
    statut: s.statut,
    incident: s.incident,
    fenetreOuverte: s.fenetreOuverte,
    derniereVerifLe: s.derniereVerifLe ? s.derniereVerifLe.toISOString() : null,
    canaux: s.canaux.map((c) => ({
      id: c.id,
      libelle: c.libelle,
      marqueId: c.marqueId,
      marqueNom: c.marque.nom,
      complement: c.fournisseur === "META",
    })),
    ordreEnAttente: s.travaux.length > 0,
  }));
}

const SchemaSession = z.object({
  reseau: z.enum(RESEAUX_FENETRE),
  libelle: z.string().trim().min(2, "Donne un nom à cette fenêtre (2 caractères au moins).").max(80),
});

export async function creerSession(
  acteur: Acteur,
  saisie: { reseau: string; libelle: string },
): Promise<{ id: string }> {
  exigerEquipe(acteur);
  const lu = SchemaSession.safeParse(saisie);
  if (!lu.success) {
    throw new ErreurMetier(lu.error.issues[0]?.message ?? "Choisis un réseau et donne un nom à la fenêtre.");
  }
  const session = await prisma.sessionNavigateur.create({
    data: { reseau: lu.data.reseau, libelle: lu.data.libelle },
    select: { id: true },
  });
  await audit("fenetre.creee", {
    userId: acteur.type === "utilisateur" ? acteur.id : undefined,
    entite: "SessionNavigateur",
    entiteId: session.id,
    metadata: { reseau: lu.data.reseau, libelle: lu.data.libelle },
  });
  return session;
}

export async function supprimerSession(acteur: Acteur, sessionId: string): Promise<void> {
  exigerEquipe(acteur);
  const session = await prisma.sessionNavigateur.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      libelle: true,
      reseau: true,
      _count: { select: { canaux: { where: { fournisseur: { in: ["NAVIGATEUR", "META"] } } } } },
    },
  });
  if (!session) throw new ErreurAcces("introuvable", "Cette fenêtre est introuvable.");
  if (session._count.canaux > 0) {
    throw new ErreurMetier(
      "Des canaux publient encore par cette fenêtre. Détache-les d'abord, puis supprime la fenêtre.",
    );
  }
  await prisma.sessionNavigateur.delete({ where: { id: sessionId } });
  await audit("fenetre.supprimee", {
    userId: acteur.type === "utilisateur" ? acteur.id : undefined,
    entite: "SessionNavigateur",
    entiteId: sessionId,
    metadata: { reseau: session.reseau, libelle: session.libelle },
  });
}

/**
 * Demande au poste d'ouvrir la fenêtre (pour s'y connecter soi-même), de
 * vérifier la connexion, ou de fermer la fenêtre. Un seul ordre en attente
 * par fenêtre.
 */
export async function demanderOrdre(
  acteur: Acteur,
  sessionId: string,
  type: Exclude<TypeTravailPoste, "PUBLIER" | (typeof TRAVAUX_SANS_SUITE)[number]>,
  maintenant: Date = new Date(),
): Promise<void> {
  exigerEquipe(acteur);
  const session = await prisma.sessionNavigateur.findUnique({ where: { id: sessionId }, select: { id: true } });
  if (!session) throw new ErreurAcces("introuvable", "Cette fenêtre est introuvable.");

  const poste = await etatPoste(maintenant);
  if (!poste.enLigne) {
    throw new ErreurMetier(
      "Le poste de publication ne répond pas. Sur l'ordinateur qui porte les fenêtres, lance « npm run poste », puis réessaie.",
    );
  }
  const dejaLa = await prisma.travailPoste.findFirst({
    where: { sessionId, type, statut: { in: ["EN_ATTENTE", "EN_COURS"] } },
    select: { id: true },
  });
  if (dejaLa) return;
  await prisma.travailPoste.create({ data: { type, sessionId, aBlanc: true } });
}

/**
 * Rattache un canal à une fenêtre (il publiera par elle), ou l'en détache (`sessionId` null : retour à la main).
 * `complement` : le canal reste sur la connexion officielle Meta ; la fenêtre ne sert qu'aux publications
 * qui demandent un réglage que Meta ne pose pas (lib/poste/relais.ts). Détacher un complément laisse Meta en place.
 */
export async function rattacherCanal(
  acteur: Acteur,
  canalId: string,
  sessionId: string | null,
  complement = false,
): Promise<void> {
  exigerEquipe(acteur);
  const canal = await prisma.canal.findUnique({
    where: { id: canalId },
    select: { id: true, marqueId: true, reseau: true, libelle: true, sessionId: true, fournisseur: true },
  });
  if (!canal) throw new ErreurAcces("introuvable", "Ce canal est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  const surMeta = canal.fournisseur === "META";
  if (complement && !surMeta) {
    throw new ErreurMetier(
      "Une fenêtre en complément ne se rattache qu'à un compte relié par la connexion officielle Meta.",
    );
  }

  if (sessionId === null && surMeta) {
    // Fin du complément : le compte continue de publier par Meta.
    await prisma.canal.update({ where: { id: canalId }, data: { sessionId: null } });
  } else if (sessionId === null) {
    await prisma.canal.update({
      where: { id: canalId },
      data: { sessionId: null, fournisseur: "MANUEL", statutConnexion: "NON_CONNECTE", erreurConnexion: null },
    });
  } else if (complement) {
    const session = await prisma.sessionNavigateur.findUnique({
      where: { id: sessionId },
      select: { id: true, reseau: true },
    });
    if (!session) throw new ErreurAcces("introuvable", "Cette fenêtre est introuvable.");
    if (session.reseau !== canal.reseau) {
      throw new ErreurMetier(
        `Cette fenêtre est connectée à ${LIBELLES_RESEAU[session.reseau]} : elle ne peut pas servir un compte ${LIBELLES_RESEAU[canal.reseau]}.`,
      );
    }
    // Rien d'autre ne change : fournisseur, accord Meta et état de connexion restent ceux de Meta.
    await prisma.canal.update({ where: { id: canalId }, data: { sessionId } });
  } else {
    const session = await prisma.sessionNavigateur.findUnique({
      where: { id: sessionId },
      select: { id: true, reseau: true, statut: true, incident: true },
    });
    if (!session) throw new ErreurAcces("introuvable", "Cette fenêtre est introuvable.");
    if (session.reseau !== canal.reseau) {
      throw new ErreurMetier(
        `Cette fenêtre est connectée à ${LIBELLES_RESEAU[session.reseau]} : elle ne peut pas publier un canal ${LIBELLES_RESEAU[canal.reseau]}.`,
      );
    }
    await prisma.canal.update({
      where: { id: canalId },
      data: {
        sessionId,
        fournisseur: "NAVIGATEUR",
        metricoolBlogId: null,
        statutConnexion: session.statut,
        erreurConnexion: session.statut === "A_RECONNECTER" ? session.incident : null,
      },
    });
  }
  await audit(sessionId ? "canal.rattache_fenetre" : "canal.detache_fenetre", {
    userId: acteur.type === "utilisateur" ? acteur.id : undefined,
    entite: "Canal",
    entiteId: canalId,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle, sessionId, complement: complement || (sessionId === null && surMeta) },
  });
}

/** Canaux que l'acteur peut rattacher à une fenêtre de ce réseau (ceux qui n'en ont pas encore). */
export async function canauxRattachables(
  acteur: Acteur,
  reseau: Reseau,
): Promise<{ id: string; libelle: string; marqueNom: string; surMeta: boolean }[]> {
  exigerEquipe(acteur);
  // Une fiche Google ne publie jamais par une fenêtre du poste (contrat, section 35).
  if (reseau === "GBP") return [];
  const canaux = await prisma.canal.findMany({
    where: {
      reseau,
      actif: true,
      // Pas encore rattaché, ou rattaché autrefois puis repassé « à la main » ; un compte sur Meta
      // qui a déjà sa fenêtre de complément n'est plus proposé.
      OR: [{ sessionId: null }, { fournisseur: { notIn: ["NAVIGATEUR", "META"] } }],
      marque: { AND: [whereMarques(acteur), { archive: false }] },
    },
    orderBy: [{ marque: { nom: "asc" } }, { libelle: "asc" }],
    select: { id: true, libelle: true, fournisseur: true, marque: { select: { nom: true } } },
  });
  return canaux.map((c) => ({
    id: c.id,
    libelle: c.libelle,
    marqueNom: c.marque.nom,
    surMeta: c.fournisseur === "META",
  }));
}
