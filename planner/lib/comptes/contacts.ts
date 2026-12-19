/**
 * Contacts des clients : lister, inviter, changer le droit, retirer.
 *
 * Un contact est un compte de rôle CLIENT rattaché à un ou plusieurs clients
 * (`Appartenance`). Toute personne de l'équipe qui a accès au client peut gérer
 * ses contacts. Règles :
 *  - une adresse qui appartient à l'équipe ne peut pas devenir un contact ;
 *  - inviter un contact déjà connu sur un autre client ajoute seulement le
 *    rattachement, et le prévient par e-mail ;
 *  - un contact peut être invité sur plusieurs clients d'un coup (page
 *    « Équipe », rôle Client) : un seul compte, un seul e-mail ;
 *  - un contact retiré de son dernier client garde un compte qui ne voit rien ;
 *  - les clients d'un contact se règlent aussi tous d'un coup, à tout moment
 *    (page « Équipe », bouton « Clients ») : ajouts, retraits, droits ;
 *  - chaque changement laisse une ligne dans le journal d'activité et dans
 *    l'historique du client.
 */
import { Prisma, type DroitClient, type Marque } from "@myc/planner-prisma";

import { audit } from "@planner/lib/audit";
import {
  INTROUVABLE_COMPTE,
  adressesNonServies,
  comparerNoms,
  creerLien,
  envoyerOuSignaler,
  exigerActeurEquipe,
  lireCompte,
  SELECTION_COMPTE,
  verrouillerComptes,
  versContact,
  type CompteLu,
  type Tx,
} from "@planner/lib/comptes/commun";
import {
  premierMessage,
  SchemaClientsContact,
  SchemaContact,
  SchemaContactClients,
  SchemaDroitContact,
  SchemaRetraitContact,
} from "@planner/lib/comptes/regles";
import type {
  BilanClientsContact,
  ContactInvite,
  ContactVue,
  SaisieClientsContact,
  SaisieContact,
  SaisieContactClients,
} from "@planner/lib/comptes/types";
import { JETON_INVITATION_JOURS } from "@planner/lib/constants";
import { prisma } from "@planner/lib/db";
import { emailInvitation } from "@planner/lib/emails";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

const CONTACT_INTROUVABLE = "Ce contact ne suit pas ce client. Recharge la page.";

/** L'équipe, et seulement sur un client auquel elle a accès. */
async function exigerEquipeSurMarque(
  acteur: Acteur,
  marqueId: string,
): Promise<{ equipe: ActeurUtilisateur; marque: Marque }> {
  const equipe = exigerActeurEquipe(acteur);
  const marque = await exigerAccesMarque(equipe, marqueId, "ecriture");
  return { equipe, marque };
}

async function historiser(
  tx: Tx,
  marqueId: string,
  auteur: ActeurUtilisateur,
  action: "contact.invite" | "contact.ajoute" | "contact.retire" | "contact.droit_modifie",
  detail: Prisma.InputJsonObject,
): Promise<void> {
  await tx.evenement.create({
    data: { marqueId, auteurId: auteur.id, auteurNom: auteur.nom, action, detail },
  });
}

// ───────────────────────── Lister ─────────────────────────

export async function listerContactsInterne(
  acteur: Acteur,
  marqueId: string,
  maintenant: Date = new Date(),
): Promise<ContactVue[]> {
  const { marque } = await exigerEquipeSurMarque(acteur, marqueId);
  const lignes = await prisma.appartenance.findMany({
    where: { marqueId: marque.id, user: { role: "CLIENT" } },
    select: { droit: true, user: { select: SELECTION_COMPTE } },
  });
  const nonServies = await adressesNonServies(lignes.map((l) => l.user.email));
  return lignes
    .map((l) => versContact(l.user, l.droit, maintenant, nonServies))
    .sort((a, b) => comparerNoms(a.nom, b.nom));
}

// ───────────────────────── Inviter ─────────────────────────

interface InvitationFaite {
  compte: CompteLu;
  /** Clients auxquels le contact vient d'être rattaché (au moins un). */
  rattachees: Marque[];
  nouveau: boolean;
}

/**
 * Rattache une adresse à un ou plusieurs clients, crée le compte CLIENT s'il
 * n'existe pas, puis envoie une seule invitation. L'accès de l'équipe à chaque
 * client a déjà été vérifié par l'appelant.
 */
async function rattacherEtInviter(
  equipe: ActeurUtilisateur,
  marques: Marque[],
  donnees: { nom: string; email: string; droit: DroitClient },
  maintenant: Date,
): Promise<InvitationFaite> {
  const seul = marques.length === 1;
  const archive = marques.find((m) => m.archive);
  if (archive) {
    throw new ErreurMetier(
      seul
        ? "Ce client est archivé. Restaure-le avant d'inviter un contact."
        : `${archive.nom} est archivé. Décoche-le, ou restaure-le avant d'y inviter un contact.`,
    );
  }

  let resultat: InvitationFaite & { lien: string };
  try {
    resultat = await prisma.$transaction(async (tx) => {
      // Même verrou que la création d'un compte d'équipe : une adresse ne peut
      // pas devenir à la fois un contact et un collègue.
      await verrouillerComptes(tx);

      const existant = await tx.user.findUnique({
        where: { email: donnees.email },
        select: { id: true, role: true, actif: true },
      });
      if (existant && existant.role !== "CLIENT") {
        throw new ErreurMetier(
          "Cette adresse appartient à un membre de l'équipe. Un contact client doit avoir une autre adresse.",
        );
      }
      if (existant && !existant.actif) {
        throw new ErreurMetier(
          "Ce contact existe déjà, mais son compte est désactivé. Un administrateur peut le réactiver depuis la page Équipe.",
        );
      }

      let userId: string;
      let rattachees = marques;
      if (existant) {
        const deja = await tx.appartenance.findMany({
          where: { userId: existant.id, marqueId: { in: marques.map((m) => m.id) } },
          select: { marqueId: true },
        });
        const suivis = new Set(deja.map((a) => a.marqueId));
        rattachees = marques.filter((m) => !suivis.has(m.id));
        if (rattachees.length === 0) {
          throw new ErreurMetier(
            seul ? "Ce contact suit déjà ce client." : "Ce contact suit déjà tous les clients choisis.",
          );
        }
        await tx.appartenance.createMany({
          data: rattachees.map((m) => ({ userId: existant.id, marqueId: m.id, droit: donnees.droit })),
        });
        userId = existant.id;
      } else {
        const cree = await tx.user.create({
          data: {
            email: donnees.email,
            nom: donnees.nom,
            role: "CLIENT",
            toutesLesMarques: false,
            appartenances: {
              create: marques.map((m) => ({ marqueId: m.id, droit: donnees.droit })),
            },
          },
          select: { id: true },
        });
        userId = cree.id;
      }

      // Un seul client : le lien ouvre son espace. Plusieurs : la liste de ses espaces.
      const suite = rattachees.length === 1 ? `/planner/espace/${rattachees[0].id}` : "/planner/espace";
      const lien = await creerLien(tx, userId, "INVITATION", suite, maintenant);
      // Relu après la création du lien : la vue dit « invitation en attente ».
      const compte = await lireCompte(tx, userId);
      if (!compte) throw new ErreurAcces("introuvable", INTROUVABLE_COMPTE);
      for (const marque of rattachees) {
        await historiser(tx, marque.id, equipe, "contact.invite", {
          contact: compte.nom,
          droit: donnees.droit,
        });
      }
      return { compte, lien, rattachees, nouveau: !existant };
    });
  } catch (erreur) {
    if (erreur instanceof Prisma.PrismaClientKnownRequestError && erreur.code === "P2002") {
      throw new ErreurMetier("Ce contact vient d'être ajouté. Recharge la page.");
    }
    throw erreur;
  }

  const { compte, lien, rattachees, nouveau } = resultat;
  await audit(nouveau ? "contact.invite" : "contact.rattache", {
    userId: equipe.id,
    entite: "User",
    entiteId: compte.id,
    metadata:
      rattachees.length === 1
        ? { marqueId: rattachees[0].id, droit: donnees.droit }
        : { marqueIds: rattachees.map((m) => m.id), droit: donnees.droit },
  });

  await envoyerOuSignaler(
    compte.email,
    emailInvitation({
      nom: compte.nom,
      lien,
      invitePar: equipe.nom,
      pourEquipe: false,
      clients: rattachees.map((m) => m.nom),
      joursValidite: JETON_INVITATION_JOURS,
    }),
    "Le contact est ajouté, mais l'e-mail d'invitation n'a pas pu partir. Renvoie-lui l'invitation.",
  );
  return { compte, rattachees, nouveau };
}

export async function inviterContactInterne(
  acteur: Acteur,
  saisie: SaisieContact,
  maintenant: Date = new Date(),
): Promise<ContactVue> {
  const lu = SchemaContact.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(premierMessage(lu.error));
  const donnees = lu.data;
  const { equipe, marque } = await exigerEquipeSurMarque(acteur, donnees.marqueId);
  const { compte } = await rattacherEtInviter(equipe, [marque], donnees, maintenant);
  return versContact(compte, donnees.droit, maintenant);
}

/**
 * Invite un contact sur plusieurs clients d'un coup (page « Équipe », rôle
 * Client). Un client qu'il suit déjà est laissé tel quel, avec son droit.
 */
export async function inviterContactSurClientsInterne(
  acteur: Acteur,
  saisie: SaisieContactClients,
  maintenant: Date = new Date(),
): Promise<ContactInvite> {
  const lu = SchemaContactClients.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(premierMessage(lu.error));
  const donnees = lu.data;
  const marqueIds = [...new Set(donnees.marqueIds)];

  let equipe = exigerActeurEquipe(acteur);
  const marques: Marque[] = [];
  for (const marqueId of marqueIds) {
    const acces = await exigerEquipeSurMarque(acteur, marqueId);
    equipe = acces.equipe;
    marques.push(acces.marque);
  }

  const { compte, rattachees } = await rattacherEtInviter(equipe, marques, donnees, maintenant);
  const vue = versContact(compte, donnees.droit, maintenant);
  return {
    userId: vue.userId,
    nom: vue.nom,
    email: vue.email,
    droit: donnees.droit,
    clients: rattachees
      .map((m) => ({ id: m.id, nom: m.nom }))
      .sort((a, b) => comparerNoms(a.nom, b.nom)),
    dejaSuivis: marques.length - rattachees.length,
  };
}

// ───────────────────────── Changer le droit ─────────────────────────

export async function modifierContactInterne(
  acteur: Acteur,
  saisie: { marqueId: string; userId: string; droit: DroitClient },
  maintenant: Date = new Date(),
): Promise<ContactVue> {
  const lu = SchemaDroitContact.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(premierMessage(lu.error));
  const { marqueId, userId, droit } = lu.data;
  const { equipe, marque } = await exigerEquipeSurMarque(acteur, marqueId);

  const { compte, change } = await prisma.$transaction(async (tx) => {
    const lien = await tx.appartenance.findUnique({
      where: { userId_marqueId: { userId, marqueId: marque.id } },
      select: { id: true, droit: true, user: { select: { role: true } } },
    });
    if (!lien || lien.user.role !== "CLIENT") {
      throw new ErreurAcces("introuvable", CONTACT_INTROUVABLE);
    }
    const change = lien.droit !== droit;
    if (change) {
      await tx.appartenance.update({ where: { id: lien.id }, data: { droit } });
    }
    const compte = await lireCompte(tx, userId);
    if (!compte) throw new ErreurAcces("introuvable", CONTACT_INTROUVABLE);
    if (change) {
      await historiser(tx, marque.id, equipe, "contact.droit_modifie", {
        contact: compte.nom,
        droit,
      });
    }
    return { compte, change };
  });

  if (change) {
    await audit("contact.droit_modifie", {
      userId: equipe.id,
      entite: "User",
      entiteId: compte.id,
      metadata: { marqueId: marque.id, droit },
    });
  }
  return versContact(compte, droit, maintenant);
}

// ───────────────────────── Retirer ─────────────────────────

export async function retirerContactInterne(
  acteur: Acteur,
  saisie: { marqueId: string; userId: string },
): Promise<void> {
  const lu = SchemaRetraitContact.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(premierMessage(lu.error));
  const { marqueId, userId } = lu.data;
  const { equipe, marque } = await exigerEquipeSurMarque(acteur, marqueId);

  await prisma.$transaction(async (tx) => {
    const lien = await tx.appartenance.findUnique({
      where: { userId_marqueId: { userId, marqueId: marque.id } },
      select: { id: true, user: { select: { role: true, nom: true } } },
    });
    if (!lien || lien.user.role !== "CLIENT") {
      throw new ErreurAcces("introuvable", CONTACT_INTROUVABLE);
    }
    // Le compte reste : s'il ne suit plus aucun client, il ne voit plus rien.
    await tx.appartenance.delete({ where: { id: lien.id } });
    await historiser(tx, marque.id, equipe, "contact.retire", { contact: lien.user.nom });
  });

  await audit("contact.retire", {
    userId: equipe.id,
    entite: "User",
    entiteId: userId,
    metadata: { marqueId: marque.id },
  });
}

// ───────────────────────── Régler tous les clients d'un contact ─────────────────────────

const LISTE_CHANGEE = "Les clients de ce contact ont changé entre-temps. Recharge la page, puis recommence.";

interface EcartClients {
  aAjouter: { marqueId: string; droit: DroitClient }[];
  aRetirer: string[];
  aChanger: { marqueId: string; droit: DroitClient }[];
}

function ecartClients(
  actuels: { marqueId: string; droit: DroitClient }[],
  voulus: Map<string, DroitClient>,
): EcartClients {
  const avant = new Map(actuels.map((a) => [a.marqueId, a.droit]));
  const ecart: EcartClients = { aAjouter: [], aRetirer: [], aChanger: [] };
  for (const [marqueId, droit] of voulus) {
    const droitActuel = avant.get(marqueId);
    if (droitActuel === undefined) ecart.aAjouter.push({ marqueId, droit });
    else if (droitActuel !== droit) ecart.aChanger.push({ marqueId, droit });
  }
  for (const marqueId of avant.keys()) {
    if (!voulus.has(marqueId)) ecart.aRetirer.push(marqueId);
  }
  return ecart;
}

/**
 * Règle d'un coup les clients suivis par un contact (page « Équipe », bouton
 * « Clients ») : ajoute ceux qui manquent, retire ceux qui ne sont plus dans
 * la liste, change le droit des autres. À tout moment, pas seulement à
 * l'invitation.
 *
 *  - l'équipe doit avoir accès à chaque client touché ;
 *  - un client archivé ne s'ajoute pas (il peut se retirer) ;
 *  - aucun e-mail ne part : le contact entre comme d'habitude, avec un lien ;
 *  - chaque changement laisse une ligne dans l'historique du client et dans le
 *    journal d'activité.
 */
export async function definirClientsContactInterne(
  acteur: Acteur,
  saisie: SaisieClientsContact,
): Promise<BilanClientsContact> {
  const lu = SchemaClientsContact.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(premierMessage(lu.error));
  const { userId } = lu.data;
  const voulus = new Map(lu.data.clients.map((c) => [c.marqueId, c.droit]));
  const equipe = exigerActeurEquipe(acteur);

  // Première lecture : sert à vérifier l'accès de l'équipe à chaque client touché.
  const avant = await lireCompte(prisma, userId);
  if (!avant) throw new ErreurAcces("introuvable", INTROUVABLE_COMPTE);
  if (avant.role !== "CLIENT") {
    throw new ErreurMetier(
      "Ce compte fait partie de l'équipe : ses clients se règlent sur sa ligne, dans « Équipe ».",
    );
  }
  const prevu = ecartClients(
    avant.appartenances.map((a) => ({ marqueId: a.marque.id, droit: a.droit })),
    voulus,
  );
  const touches = [
    ...prevu.aAjouter.map((c) => c.marqueId),
    ...prevu.aChanger.map((c) => c.marqueId),
    ...prevu.aRetirer,
  ];
  const marques = new Map<string, Marque>();
  for (const marqueId of touches) {
    marques.set(marqueId, await exigerAccesMarque(equipe, marqueId, "ecriture"));
  }
  for (const { marqueId } of prevu.aAjouter) {
    const marque = marques.get(marqueId);
    if (marque?.archive) {
      throw new ErreurMetier(`${marque.nom} est archivé. Décoche-le, ou restaure-le avant d'y ajouter un contact.`);
    }
  }

  const ecart = await prisma.$transaction(async (tx) => {
    await verrouillerComptes(tx);
    const compte = await lireCompte(tx, userId);
    if (!compte || compte.role !== "CLIENT") throw new ErreurAcces("introuvable", INTROUVABLE_COMPTE);
    const reel = ecartClients(
      compte.appartenances.map((a) => ({ marqueId: a.marque.id, droit: a.droit })),
      voulus,
    );
    // Rien n'est écrit sur un client dont l'accès n'a pas été vérifié.
    const tousVerifies = [
      ...reel.aAjouter.map((c) => c.marqueId),
      ...reel.aChanger.map((c) => c.marqueId),
      ...reel.aRetirer,
    ].every((marqueId) => marques.has(marqueId));
    if (!tousVerifies) throw new ErreurMetier(LISTE_CHANGEE);

    if (reel.aRetirer.length > 0) {
      await tx.appartenance.deleteMany({ where: { userId, marqueId: { in: reel.aRetirer } } });
    }
    if (reel.aAjouter.length > 0) {
      await tx.appartenance.createMany({
        data: reel.aAjouter.map((c) => ({ userId, marqueId: c.marqueId, droit: c.droit })),
      });
    }
    for (const { marqueId, droit } of reel.aChanger) {
      await tx.appartenance.update({
        where: { userId_marqueId: { userId, marqueId } },
        data: { droit },
      });
    }

    for (const { marqueId, droit } of reel.aAjouter) {
      await historiser(tx, marqueId, equipe, "contact.ajoute", { contact: compte.nom, droit });
    }
    for (const { marqueId, droit } of reel.aChanger) {
      await historiser(tx, marqueId, equipe, "contact.droit_modifie", { contact: compte.nom, droit });
    }
    for (const marqueId of reel.aRetirer) {
      await historiser(tx, marqueId, equipe, "contact.retire", { contact: compte.nom });
    }
    return reel;
  });

  for (const { marqueId, droit } of ecart.aAjouter) {
    await audit("contact.rattache", {
      userId: equipe.id,
      entite: "User",
      entiteId: userId,
      metadata: { marqueId, droit },
    });
  }
  for (const { marqueId, droit } of ecart.aChanger) {
    await audit("contact.droit_modifie", {
      userId: equipe.id,
      entite: "User",
      entiteId: userId,
      metadata: { marqueId, droit },
    });
  }
  for (const marqueId of ecart.aRetirer) {
    await audit("contact.retire", {
      userId: equipe.id,
      entite: "User",
      entiteId: userId,
      metadata: { marqueId },
    });
  }

  return {
    ajoutes: ecart.aAjouter.length,
    retires: ecart.aRetirer.length,
    droitsModifies: ecart.aChanger.length,
  };
}
