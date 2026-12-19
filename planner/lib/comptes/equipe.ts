/**
 * Comptes de l'équipe : inviter, modifier, activer ou désactiver, débloquer,
 * renvoyer une invitation ou un lien de nouveau mot de passe.
 *
 * Règles :
 *  - seul un administrateur gère les comptes de l'équipe ;
 *  - personne ne se désactive ni ne change son propre rôle ;
 *  - le dernier administrateur actif ne peut être ni désactivé ni rétrogradé ;
 *  - une adresse e-mail n'appartient qu'à un seul compte ;
 *  - un collaborateur limité à « certains clients » peut n'en avoir aucun : il
 *    ne voit alors rien, jusqu'à ce qu'un administrateur lui en attribue ;
 *  - chaque changement laisse une ligne dans le journal d'activité.
 *
 * Les opérations qui touchent aux rôles et à l'activation passent l'une après
 * l'autre (`verrouillerComptes`) : deux gestes simultanés ne peuvent pas
 * laisser l'outil sans administrateur.
 */
import { Prisma } from "@myc/planner-prisma";

import { audit } from "@planner/lib/audit";
import {
  INTROUVABLE_COMPTE,
  adressesNonServies,
  comparerNoms,
  creerLien,
  envoyerOuSignaler,
  exigerActeurAdmin,
  exigerActeurEquipe,
  exigerAdminEnBase,
  lireCompte,
  perimerLiens,
  SELECTION_COMPTE,
  verrouillerComptes,
  versCompte,
  type CompteLu,
  type Tx,
} from "@planner/lib/comptes/commun";
import { emailNouveauMotDePasse } from "@planner/lib/comptes/emails";
import {
  premierMessage,
  resteUnAdministrateur,
  SchemaMembre,
  SchemaModificationMembre,
} from "@planner/lib/comptes/regles";
import type { CompteEquipe, SaisieMembre } from "@planner/lib/comptes/types";
import { JETON_INVITATION_JOURS } from "@planner/lib/constants";
import { prisma } from "@planner/lib/db";
import { emailInvitation } from "@planner/lib/emails";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { whereMarques, type Acteur } from "@planner/lib/permissions";

export interface OptionsComptes {
  /** Instant de référence (tests). */
  maintenant?: Date;
  /**
   * Limite le décompte des administrateurs à une partie des comptes. Réservé
   * aux tests, qui partagent la base avec les comptes de démonstration.
   */
  perimetreAdmins?: Prisma.UserWhereInput;
}

const ORDRE_ROLES = { ADMIN: 0, COLLABORATEUR: 1, CLIENT: 2 } as const;

const DERNIER_ADMIN =
  "C'est le dernier administrateur actif. Nomme d'abord un autre administrateur.";
const ADRESSE_PRISE = "Un compte existe déjà avec cette adresse e-mail.";
const ADRESSE_CLIENT =
  "Cette adresse est déjà celle d'un contact client. Un compte d'équipe doit avoir une autre adresse.";

function estDoublon(erreur: unknown): boolean {
  return erreur instanceof Prisma.PrismaClientKnownRequestError && erreur.code === "P2002";
}

async function autresAdminsActifs(
  tx: Tx,
  saufUserId: string,
  perimetre: Prisma.UserWhereInput | undefined,
): Promise<number> {
  return tx.user.count({
    where: { AND: [{ role: "ADMIN", actif: true, id: { not: saufUserId } }, perimetre ?? {}] },
  });
}

async function exigerMarquesExistantes(tx: Tx, marqueIds: string[]): Promise<void> {
  if (marqueIds.length === 0) return;
  const trouvees = await tx.marque.count({ where: { id: { in: marqueIds } } });
  if (trouvees !== marqueIds.length) {
    throw new ErreurMetier("Un des clients choisis est introuvable. Recharge la page.");
  }
}

async function lireCompteOuRefuser(tx: Tx, userId: string): Promise<CompteLu> {
  const compte = await lireCompte(tx, userId);
  if (!compte) throw new ErreurAcces("introuvable", INTROUVABLE_COMPTE);
  return compte;
}

// ───────────────────────── Lister ─────────────────────────

/** Tous les comptes : l'équipe d'abord (administrateurs, collaborateurs), puis les contacts. */
export async function listerComptesEquipe(
  acteur: Acteur,
  options: OptionsComptes = {},
): Promise<CompteEquipe[]> {
  exigerActeurAdmin(acteur);
  const maintenant = options.maintenant ?? new Date();
  const comptes = await prisma.user.findMany({ select: SELECTION_COMPTE });
  const nonServies = await adressesNonServies(comptes.map((c) => c.email));
  return comptes
    .map((c) => versCompte(c, maintenant, nonServies))
    .sort(
      (a, b) => ORDRE_ROLES[a.role] - ORDRE_ROLES[b.role] || comparerNoms(a.nom, b.nom),
    );
}

/**
 * Membres de l'équipe (administrateurs, collaborateurs) qui ont accès à ce
 * client : les administrateurs — qui voient tous les clients — et les
 * collaborateurs dont les clients incluent cette marque (ou qui ont accès à
 * tout). Réservé aux administrateurs, comme la liste de l'équipe. Sert à
 * montrer « qui a accès à ce client » sur la fiche, à côté des contacts.
 */
export async function listerEquipeDeLaMarque(
  acteur: Acteur,
  marqueId: string,
  options: OptionsComptes = {},
): Promise<CompteEquipe[]> {
  const comptes = await listerComptesEquipe(acteur, options);
  return comptes.filter(
    (c) =>
      c.role !== "CLIENT" &&
      c.actif &&
      (c.toutesLesMarques || c.marques.some((m) => m.id === marqueId)),
  );
}

// ───────────────────────── Inviter ─────────────────────────

export async function inviterMembreInterne(
  acteur: Acteur,
  saisie: SaisieMembre,
  options: OptionsComptes = {},
): Promise<CompteEquipe> {
  const admin = exigerActeurAdmin(acteur);
  const lu = SchemaMembre.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(premierMessage(lu.error));
  const donnees = lu.data;
  const maintenant = options.maintenant ?? new Date();

  const toutesLesMarques = donnees.role === "ADMIN" ? true : donnees.toutesLesMarques;
  // Une liste vide est permise : le compte ne voit rien tant qu'aucun client ne lui est attribué.
  const marqueIds = toutesLesMarques ? [] : [...new Set(donnees.marqueIds ?? [])];

  let resultat: { compte: CompteLu; lien: string };
  try {
    resultat = await prisma.$transaction(async (tx) => {
      await verrouillerComptes(tx);
      await exigerAdminEnBase(tx, admin);

      const existant = await tx.user.findUnique({
        where: { email: donnees.email },
        select: { role: true },
      });
      if (existant) {
        throw new ErreurMetier(existant.role === "CLIENT" ? ADRESSE_CLIENT : ADRESSE_PRISE);
      }
      await exigerMarquesExistantes(tx, marqueIds);

      const cree = await tx.user.create({
        data: {
          email: donnees.email,
          nom: donnees.nom,
          role: donnees.role,
          toutesLesMarques,
          appartenances: { create: marqueIds.map((marqueId) => ({ marqueId })) },
        },
        select: { id: true },
      });
      const lien = await creerLien(tx, cree.id, "INVITATION", null, maintenant);
      return { compte: await lireCompteOuRefuser(tx, cree.id), lien };
    });
  } catch (erreur) {
    if (estDoublon(erreur)) throw new ErreurMetier(ADRESSE_PRISE);
    throw erreur;
  }

  const { compte, lien } = resultat;
  await audit("compte.invite", {
    userId: admin.id,
    entite: "User",
    entiteId: compte.id,
    metadata: { role: compte.role, toutesLesMarques, clients: marqueIds.length },
  });

  await envoyerOuSignaler(
    compte.email,
    emailInvitation({
      nom: compte.nom,
      lien,
      invitePar: admin.nom,
      pourEquipe: true,
      joursValidite: JETON_INVITATION_JOURS,
    }),
    "Le compte est créé, mais l'e-mail d'invitation n'a pas pu partir. Renvoie l'invitation depuis la liste.",
  );
  return versCompte(compte, maintenant);
}

// ───────────────────────── Modifier ─────────────────────────

export async function modifierMembreInterne(
  acteur: Acteur,
  userId: string,
  saisie: Partial<Omit<SaisieMembre, "email">>,
  options: OptionsComptes = {},
): Promise<CompteEquipe> {
  const admin = exigerActeurAdmin(acteur);
  const lu = SchemaModificationMembre.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(premierMessage(lu.error));
  const donnees = lu.data;
  const maintenant = options.maintenant ?? new Date();

  const { compte, champs } = await prisma.$transaction(async (tx) => {
    await verrouillerComptes(tx);
    await exigerAdminEnBase(tx, admin);
    const cible = await lireCompteOuRefuser(tx, userId);
    if (cible.role === "CLIENT") {
      throw new ErreurMetier(
        "Ce compte est un contact client : il se gère depuis la fiche du client.",
      );
    }

    const role = donnees.role ?? cible.role;
    if (role !== cible.role) {
      if (cible.id === admin.id) {
        throw new ErreurMetier(
          "Tu ne peux pas changer ton propre rôle. Demande à un autre administrateur.",
        );
      }
      if (cible.role === "ADMIN") {
        const autres = await autresAdminsActifs(tx, cible.id, options.perimetreAdmins);
        if (!resteUnAdministrateur(cible, autres)) throw new ErreurMetier(DERNIER_ADMIN);
      }
    }

    const toutesLesMarques =
      role === "ADMIN" ? true : (donnees.toutesLesMarques ?? cible.toutesLesMarques);
    const actuelles = cible.appartenances.map((a) => a.marque.id);
    const voulues = toutesLesMarques
      ? []
      : donnees.marqueIds
        ? [...new Set(donnees.marqueIds)]
        : actuelles;

    const aAjouter = voulues.filter((id) => !actuelles.includes(id));
    const aRetirer = actuelles.filter((id) => !voulues.includes(id));
    await exigerMarquesExistantes(tx, aAjouter);

    const champs: string[] = [];
    const nom = donnees.nom ?? cible.nom;
    if (nom !== cible.nom) champs.push("nom");
    if (role !== cible.role) champs.push("role");
    if (toutesLesMarques !== cible.toutesLesMarques) champs.push("toutesLesMarques");
    if (aAjouter.length > 0 || aRetirer.length > 0) champs.push("clients");
    if (champs.length === 0) return { compte: cible, champs };

    if (aRetirer.length > 0) {
      await tx.appartenance.deleteMany({ where: { userId: cible.id, marqueId: { in: aRetirer } } });
    }
    if (aAjouter.length > 0) {
      await tx.appartenance.createMany({
        data: aAjouter.map((marqueId) => ({ userId: cible.id, marqueId })),
        skipDuplicates: true,
      });
    }
    await tx.user.update({
      where: { id: cible.id },
      data: { nom, role, toutesLesMarques },
    });
    return { compte: await lireCompteOuRefuser(tx, cible.id), champs };
  });

  if (champs.length > 0) {
    await audit("compte.modifie", {
      userId: admin.id,
      entite: "User",
      entiteId: compte.id,
      metadata: { champs, role: compte.role },
    });
  }
  return versCompte(compte, maintenant);
}

// ───────────────────────── Activer, désactiver ─────────────────────────

export async function definirActifInterne(
  acteur: Acteur,
  userId: string,
  actif: boolean,
  options: OptionsComptes = {},
): Promise<CompteEquipe> {
  const admin = exigerActeurAdmin(acteur);
  const maintenant = options.maintenant ?? new Date();

  const { compte, change } = await prisma.$transaction(async (tx) => {
    await verrouillerComptes(tx);
    await exigerAdminEnBase(tx, admin);
    const cible = await lireCompteOuRefuser(tx, userId);
    if (cible.actif === actif) return { compte: cible, change: false };

    if (!actif) {
      if (cible.id === admin.id) {
        throw new ErreurMetier(
          "Tu ne peux pas désactiver ton propre compte. Demande à un autre administrateur.",
        );
      }
      const autres = await autresAdminsActifs(tx, cible.id, options.perimetreAdmins);
      if (!resteUnAdministrateur(cible, autres)) throw new ErreurMetier(DERNIER_ADMIN);
      // Un lien envoyé avant la désactivation ne doit pas resservir après une
      // réactivation : il faudra en renvoyer un.
      await perimerLiens(tx, cible.id, maintenant);
    }

    await tx.user.update({ where: { id: cible.id }, data: { actif } });
    return { compte: await lireCompteOuRefuser(tx, cible.id), change: true };
  });

  if (change) {
    await audit(actif ? "compte.reactive" : "compte.desactive", {
      userId: admin.id,
      entite: "User",
      entiteId: compte.id,
      metadata: { role: compte.role },
    });
  }
  return versCompte(compte, maintenant);
}

// ───────────────────────── Débloquer ─────────────────────────

export async function debloquerCompteInterne(
  acteur: Acteur,
  userId: string,
  options: OptionsComptes = {},
): Promise<CompteEquipe> {
  const admin = exigerActeurAdmin(acteur);
  const maintenant = options.maintenant ?? new Date();

  const compte = await prisma.$transaction(async (tx) => {
    await verrouillerComptes(tx);
    await exigerAdminEnBase(tx, admin);
    await lireCompteOuRefuser(tx, userId);
    await tx.user.update({
      where: { id: userId },
      data: { failedLoginCount: 0, lastFailedAt: null, lockedUntil: null },
    });
    return lireCompteOuRefuser(tx, userId);
  });

  await audit("compte.debloque", { userId: admin.id, entite: "User", entiteId: compte.id });
  return versCompte(compte, maintenant);
}

// ───────────────────────── Renvoyer un lien ─────────────────────────

/**
 * Renvoie l'invitation, ou envoie un lien pour choisir un nouveau mot de passe
 * si le compte d'équipe a déjà été activé. Pour un contact client : nouvelle
 * invitation vers son espace.
 */
export async function renvoyerInvitationInterne(
  acteur: Acteur,
  userId: string,
  options: OptionsComptes = {},
): Promise<void> {
  const equipe = exigerActeurEquipe(acteur);
  const maintenant = options.maintenant ?? new Date();
  const cible = await lireCompte(prisma, userId);
  if (!cible) throw new ErreurAcces("introuvable", INTROUVABLE_COMPTE);

  const echec =
    "L'e-mail n'a pas pu partir. Réessaie dans un instant ; si cela continue, regarde le journal des e-mails dans les réglages.";

  // ── Contact d'un client : toute personne de l'équipe qui a accès à l'un de ses clients.
  if (cible.role === "CLIENT") {
    const accessibles = await prisma.marque.count({
      where: { AND: [whereMarques(equipe), { appartenances: { some: { userId: cible.id } } }] },
    });
    if (accessibles === 0 && equipe.role !== "ADMIN") {
      throw new ErreurAcces("introuvable", INTROUVABLE_COMPTE);
    }
    if (!cible.actif) {
      throw new ErreurMetier(
        "Ce contact est désactivé. Un administrateur doit le réactiver avant de lui envoyer un lien.",
      );
    }
    const clients = await prisma.marque.findMany({
      where: { archive: false, appartenances: { some: { userId: cible.id } } },
      select: { id: true, nom: true },
      orderBy: { nom: "asc" },
    });
    if (clients.length === 0) {
      throw new ErreurMetier(
        "Ce contact ne suit aucun client pour l'instant. Invite-le depuis la fiche d'un client.",
      );
    }
    const suite = clients.length === 1 ? `/planner/espace/${clients[0].id}` : "/planner/espace";
    const lien = await creerLien(prisma, cible.id, "INVITATION", suite, maintenant);
    await audit("compte.invitation_renvoyee", {
      userId: equipe.id,
      entite: "User",
      entiteId: cible.id,
      metadata: { role: cible.role },
    });
    await envoyerOuSignaler(
      cible.email,
      emailInvitation({
        nom: cible.nom,
        lien,
        invitePar: equipe.nom,
        pourEquipe: false,
        clients: clients.map((c) => c.nom),
        joursValidite: JETON_INVITATION_JOURS,
      }),
      echec,
    );
    return;
  }

  // ── Compte de l'équipe : administrateur uniquement.
  const admin = exigerActeurAdmin(acteur);
  if (!cible.actif) {
    throw new ErreurMetier("Ce compte est désactivé. Réactive-le avant de lui envoyer un lien.");
  }
  const dejaActive = cible.passwordHash !== null;
  const lien = await creerLien(prisma, cible.id, "INVITATION", null, maintenant);
  await audit(dejaActive ? "compte.lien_mot_de_passe_envoye" : "compte.invitation_renvoyee", {
    userId: admin.id,
    entite: "User",
    entiteId: cible.id,
    metadata: { role: cible.role },
  });
  await envoyerOuSignaler(
    cible.email,
    dejaActive
      ? emailNouveauMotDePasse({
          nom: cible.nom,
          lien,
          envoyePar: admin.nom,
          joursValidite: JETON_INVITATION_JOURS,
        })
      : emailInvitation({
          nom: cible.nom,
          lien,
          invitePar: admin.nom,
          pourEquipe: true,
          joursValidite: JETON_INVITATION_JOURS,
        }),
    echec,
  );
}
