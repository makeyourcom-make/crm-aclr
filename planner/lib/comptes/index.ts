/**
 * Comptes : équipe, contacts des clients, invitations, liens de connexion.
 *
 * CONTRAT ENTRE MODULES. Les signatures exportées ici sont utilisées par les
 * écrans « Équipe », « Clients » et « Connexion ». Le module « Connexion et
 * équipe » en écrit le corps ; il ne change ni les noms ni les formes.
 *
 * Toutes les fonctions lèvent `ErreurMetier` (message français affichable) ou
 * `ErreurAcces`. Aucune ne renvoie de ligne Prisma : uniquement des vues.
 *
 * Le corps vit dans les fichiers voisins :
 *   equipe.ts    comptes de l'équipe (inviter, modifier, activer, débloquer)
 *   contacts.ts  contacts des clients
 *   liens.ts     demande de lien, lecture d'un lien, choix du mot de passe
 *   suite.ts     où aller après la connexion (pur)
 *   regles.ts    schémas de saisie, état d'un compte, codes du journal (pur)
 *
 * Une `ErreurEnvoi` (sous-classe d'`ErreurMetier`) signale que l'action a
 * réussi mais que l'e-mail n'a pas pu partir : son message le dit, et l'écran
 * doit se rafraîchir comme après une réussite.
 */
import type { DroitClient, Role } from "@myc/planner-prisma";

import { versVueContrat } from "@planner/lib/comptes/commun";
import {
  definirClientsContactInterne,
  inviterContactInterne,
  inviterContactSurClientsInterne,
  listerContactsInterne,
  modifierContactInterne,
  retirerContactInterne,
} from "@planner/lib/comptes/contacts";
import {
  debloquerCompteInterne,
  definirActifInterne,
  inviterMembreInterne,
  listerComptesEquipe,
  modifierMembreInterne,
  renvoyerInvitationInterne,
} from "@planner/lib/comptes/equipe";
import { apercuJetonInterne, choisirMotDePasseInterne, demanderLien } from "@planner/lib/comptes/liens";
import type {
  ApercuJeton,
  BilanClientsContact,
  CompteVue,
  ContactInvite,
  ContactVue,
  SaisieClientsContact,
  SaisieContact,
  SaisieContactClients,
  SaisieMembre,
} from "@planner/lib/comptes/types";
import type { Acteur } from "@planner/lib/permissions";

export type {
  ApercuJeton,
  BilanClientsContact,
  CompteEquipe,
  CompteVue,
  ContactInvite,
  ContactVue,
  SaisieClientsContact,
  SaisieContact,
  SaisieContactClients,
  SaisieMembre,
} from "@planner/lib/comptes/types";
export { ErreurEnvoi } from "@planner/lib/comptes/commun";
export { listerComptesEquipe, listerEquipeDeLaMarque } from "@planner/lib/comptes/equipe";
export { ajouterSuite, cheminApresConnexion, cheminDepuisRetour, cheminInterne } from "@planner/lib/comptes/suite";

// ───────────────────────── Équipe ─────────────────────────

/** Tous les comptes (équipe et contacts). Administrateur uniquement. */
export async function listerComptes(acteur: Acteur): Promise<CompteVue[]> {
  return (await listerComptesEquipe(acteur)).map(versVueContrat);
}

/** Crée un compte d'équipe et envoie l'invitation (choix du mot de passe). Administrateur uniquement. */
export async function inviterMembre(acteur: Acteur, saisie: SaisieMembre): Promise<CompteVue> {
  return versVueContrat(await inviterMembreInterne(acteur, saisie));
}

/** Modifie le nom, le rôle ou les clients attribués d'un compte d'équipe. Administrateur uniquement. */
export async function modifierMembre(
  acteur: Acteur,
  userId: string,
  saisie: Partial<Omit<SaisieMembre, "email">>,
): Promise<CompteVue> {
  return versVueContrat(await modifierMembreInterne(acteur, userId, saisie));
}

/** Active ou désactive un compte. Administrateur uniquement ; jamais soi-même, jamais le dernier administrateur. */
export async function definirActif(acteur: Acteur, userId: string, actif: boolean): Promise<CompteVue> {
  return versVueContrat(await definirActifInterne(acteur, userId, actif));
}

/** Lève le blocage d'un compte après trop d'essais. Administrateur uniquement. */
export async function debloquerCompte(acteur: Acteur, userId: string): Promise<CompteVue> {
  return versVueContrat(await debloquerCompteInterne(acteur, userId));
}

/**
 * Renvoie une invitation (ou un lien pour choisir un nouveau mot de passe).
 * Administrateur pour un compte d'équipe ; équipe ayant accès au client pour un contact.
 */
export async function renvoyerInvitation(acteur: Acteur, userId: string): Promise<void> {
  await renvoyerInvitationInterne(acteur, userId);
}

// ───────────────────────── Contacts des clients ─────────────────────────

/** Contacts d'un client. Équipe ayant accès à ce client. */
export async function listerContacts(acteur: Acteur, marqueId: string): Promise<ContactVue[]> {
  return listerContactsInterne(acteur, marqueId);
}

/**
 * Rattache un contact à un client et lui envoie l'invitation. Crée le compte
 * CLIENT s'il n'existe pas ; refuse une adresse qui appartient à l'équipe.
 */
export async function inviterContact(acteur: Acteur, saisie: SaisieContact): Promise<ContactVue> {
  return inviterContactInterne(acteur, saisie);
}

/**
 * Invite un contact sur plusieurs clients d'un coup, avec le même droit : un
 * seul compte CLIENT, un seul e-mail. Équipe ayant accès à chacun des clients.
 */
export async function inviterContactSurClients(
  acteur: Acteur,
  saisie: SaisieContactClients,
): Promise<ContactInvite> {
  return inviterContactSurClientsInterne(acteur, saisie);
}

/** Change le droit d'un contact sur un client (valider ou lecture seule). */
export async function modifierContact(
  acteur: Acteur,
  saisie: { marqueId: string; userId: string; droit: DroitClient },
): Promise<ContactVue> {
  return modifierContactInterne(acteur, saisie);
}

/** Retire un contact d'un client. Le compte reste s'il suit d'autres clients. */
export async function retirerContact(
  acteur: Acteur,
  saisie: { marqueId: string; userId: string },
): Promise<void> {
  await retirerContactInterne(acteur, saisie);
}

/**
 * Règle d'un coup les clients suivis par un contact : ajoute, retire, change
 * le droit. À tout moment ; aucun e-mail ne part. Équipe ayant accès à chacun
 * des clients touchés.
 */
export async function definirClientsContact(
  acteur: Acteur,
  saisie: SaisieClientsContact,
): Promise<BilanClientsContact> {
  return definirClientsContactInterne(acteur, saisie);
}

// ───────────────────────── Connexion par lien ─────────────────────────

/**
 * Envoie un lien de connexion à cette adresse si un compte client actif existe.
 * Ne dit jamais si le compte existe : l'appelant affiche toujours le même message.
 * `suite` : chemin interne à ouvrir après la connexion (ex. « /espace/abc »).
 */
export async function demanderLienConnexion(email: string, suite?: string | null): Promise<void> {
  await demanderLien(email, suite);
}

/**
 * Hors contrat (page `/connexion/lien`) : dit à qui appartient un lien et s'il
 * est encore utilisable, sans le consommer.
 */
export async function apercuJeton(jeton: string): Promise<ApercuJeton> {
  return apercuJetonInterne(jeton);
}

/**
 * Hors contrat (page `/connexion/lien`) : enregistre le mot de passe choisi
 * par un membre de l'équipe à partir de son lien d'invitation. Le lien n'est
 * pas consommé : la session s'ouvre ensuite avec lui.
 */
export async function choisirMotDePasse(jeton: string, motDePasse: string): Promise<{ role: Role }> {
  return choisirMotDePasseInterne(jeton, motDePasse);
}
