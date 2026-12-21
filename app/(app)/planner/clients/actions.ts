"use server";

/**
 * Actions serveur du module « Clients » : fines enveloppes autour de
 * lib/marques (clients, canaux, liens de partage) et de lib/comptes (contacts).
 *
 * Chaque action vérifie elle-même la session, laisse la logique de `lib/`
 * valider la saisie et les permissions, revalide les pages touchées et
 * traduit les erreurs en `{ ok: false, erreur }`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  inviterContact,
  modifierContact,
  renvoyerInvitation,
  retirerContact,
} from "@planner/lib/comptes";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import {
  ajouterCanal,
  archiverMarque,
  creerLienPartage,
  creerMarque,
  definirCanalActif,
  definirConfigure,
  desarchiverMarque,
  marquerCanalReconnecte,
  modifierCanal,
  modifierMarque,
  renommerGroupe,
  revoquerLienPartage,
  supprimerCanal,
  supprimerMarque,
  type SaisieCreationCanal,
  type SaisieCreationLien,
  type SaisieCreationMarque,
  type SaisieModificationCanal,
  type SaisieModificationMarque,
} from "@planner/lib/marques";
import { estEquipe, type ActeurUtilisateur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const SAISIE_ILLISIBLE = "Les informations envoyées ne sont pas valides. Recharge la page et réessaie.";

const identifiant = z.string().trim().min(1).max(80);
/** Objet quelconque : la forme précise est validée par lib/marques. */
const champs = z.record(z.string(), z.unknown());

/**
 * Trouve l'acteur, exécute le geste, revalide les pages et traduit les erreurs.
 * `chemins` nul : rien n'est revalidé (l'écran quitte la page de lui-même).
 */
async function executer<T extends object>(
  nom: string,
  chemins: string[] | null,
  geste: (acteur: ActeurUtilisateur) => Promise<T>,
): Promise<ResultatAction<T>> {
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };

  try {
    const resultat = await geste(acteur);
    if (chemins) {
      revalidatePath("/planner/clients");
      for (const chemin of chemins) revalidatePath(chemin);
    }
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/**
 * Geste de lib/comptes qui envoie un e-mail. Si le geste a réussi mais que
 * l'e-mail n'a pas pu partir, lib/comptes lève une erreur nommée
 * « ErreurEnvoi » : c'est une réussite avec un avertissement à afficher.
 */
async function avecEnvoi(geste: () => Promise<unknown>): Promise<{ avertissement?: string }> {
  try {
    await geste();
    return {};
  } catch (erreur) {
    if (erreur instanceof ErreurMetier && erreur.name === "ErreurEnvoi") {
      return { avertissement: erreur.message };
    }
    throw erreur;
  }
}

const fiche = (id: string) => `/planner/clients/${id}`;

// ───────────────────────── Clients ─────────────────────────

export async function creerClient(saisie: unknown): Promise<ResultatAction<{ id: string }>> {
  const lu = champs.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("creerClient", [], async (acteur) => {
    const marque = await creerMarque(acteur, lu.data as SaisieCreationMarque);
    return { id: marque.id };
  });
}

export async function enregistrerClient(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ id: identifiant, donnees: champs }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("enregistrerClient", [fiche(lu.data.id)], async (acteur) => {
    await modifierMarque(acteur, lu.data.id, lu.data.donnees as SaisieModificationMarque);
    return {};
  });
}

/** Déplace un client dans une rubrique (ou l'en retire avec `groupe` nul). */
export async function deplacerClient(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ id: identifiant, groupe: z.string().max(80).nullable() }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("deplacerClient", [fiche(lu.data.id)], async (acteur) => {
    await modifierMarque(acteur, lu.data.id, { groupe: lu.data.groupe });
    return {};
  });
}

/** Repère « Tout est configuré » d'une carte client (administrateur). */
export async function changerConfigure(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ id: identifiant, configure: z.boolean() }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("changerConfigure", [], async (acteur) => {
    await definirConfigure(acteur, lu.data.id, lu.data.configure);
    return {};
  });
}

/** Renomme une rubrique d'un coup : tous ses clients suivent. */
export async function renommerRubrique(
  saisie: unknown,
): Promise<ResultatAction<{ nom: string; nbClients: number }>> {
  const lu = z.object({ ancien: z.string().max(80), nouveau: z.string().max(80) }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("renommerRubrique", [], async (acteur) => {
    return renommerGroupe(acteur, lu.data.ancien, lu.data.nouveau);
  });
}

const SaisieId = z.object({ id: identifiant });

export async function archiverClient(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieId.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("archiverClient", [fiche(lu.data.id)], async (acteur) => {
    await archiverMarque(acteur, lu.data.id);
    return {};
  });
}

export async function restaurerClient(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieId.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("restaurerClient", [fiche(lu.data.id)], async (acteur) => {
    await desarchiverMarque(acteur, lu.data.id);
    return {};
  });
}

export async function supprimerClient(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieId.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  // Pas de revalidation : la fiche n'existe plus, et la relire afficherait
  // « page introuvable » un instant. L'écran repart vers la liste, relue alors.
  return executer("supprimerClient", null, async (acteur) => {
    await supprimerMarque(acteur, lu.data.id);
    return {};
  });
}

// ───────────────────────── Canaux ─────────────────────────

export async function ajouterCanalClient(saisie: unknown): Promise<ResultatAction<{ canalId: string }>> {
  const lu = z.object({ marqueId: identifiant, donnees: champs }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("ajouterCanalClient", [fiche(lu.data.marqueId)], async (acteur) => {
    const canal = await ajouterCanal(acteur, lu.data.marqueId, lu.data.donnees as SaisieCreationCanal);
    return { canalId: canal.id };
  });
}

const SaisieCanal = z.object({ marqueId: identifiant, canalId: identifiant });

export async function enregistrerCanal(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.extend({ donnees: champs }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("enregistrerCanal", [fiche(lu.data.marqueId)], async (acteur) => {
    await modifierCanal(acteur, lu.data.canalId, lu.data.donnees as SaisieModificationCanal);
    return {};
  });
}

export async function activerCanal(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.extend({ actif: z.boolean() }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("activerCanal", [fiche(lu.data.marqueId)], async (acteur) => {
    await definirCanalActif(acteur, lu.data.canalId, lu.data.actif);
    return {};
  });
}

export async function reconnecterCanal(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("reconnecterCanal", [fiche(lu.data.marqueId)], async (acteur) => {
    await marquerCanalReconnecte(acteur, lu.data.canalId);
    return {};
  });
}

export async function supprimerCanalClient(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("supprimerCanalClient", [fiche(lu.data.marqueId)], async (acteur) => {
    await supprimerCanal(acteur, lu.data.canalId);
    return {};
  });
}

// ───────────────────────── Liens de validation sans compte ─────────────────────────

/**
 * Crée un lien et renvoie son adresse, pour la copier tout de suite. L'adresse
 * ne part que vers l'équipe (l'action exige une session d'équipe).
 */
export async function creerLien(
  saisie: unknown,
): Promise<ResultatAction<{ lienId: string; adresse: string | null }>> {
  const lu = z.object({ marqueId: identifiant, donnees: champs }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("creerLien", [fiche(lu.data.marqueId)], async (acteur) => {
    const lien = await creerLienPartage(acteur, lu.data.marqueId, lu.data.donnees as SaisieCreationLien);
    return { lienId: lien.id, adresse: lien.adresse };
  });
}

export async function revoquerLien(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ marqueId: identifiant, lienId: identifiant }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("revoquerLien", [fiche(lu.data.marqueId)], async (acteur) => {
    await revoquerLienPartage(acteur, lu.data.lienId);
    return {};
  });
}

// ───────────────────────── Contacts (lib/comptes) ─────────────────────────

const droit = z.enum(["VALIDATION", "LECTURE"]);

export async function inviterContactClient(
  saisie: unknown,
): Promise<ResultatAction<{ avertissement?: string }>> {
  const lu = z
    .object({
      marqueId: identifiant,
      nom: z.string().max(200),
      email: z.string().max(320),
      droit,
    })
    .safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("inviterContactClient", [fiche(lu.data.marqueId)], async (acteur) => {
    return avecEnvoi(() => inviterContact(acteur, lu.data));
  });
}

const SaisieContactExistant = z.object({ marqueId: identifiant, userId: identifiant });

export async function changerDroitContact(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieContactExistant.extend({ droit }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("changerDroitContact", [fiche(lu.data.marqueId)], async (acteur) => {
    await modifierContact(acteur, lu.data);
    return {};
  });
}

export async function retirerContactClient(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieContactExistant.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("retirerContactClient", [fiche(lu.data.marqueId)], async (acteur) => {
    await retirerContact(acteur, lu.data);
    return {};
  });
}

export async function renvoyerInvitationContact(
  saisie: unknown,
): Promise<ResultatAction<{ avertissement?: string }>> {
  const lu = SaisieContactExistant.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: SAISIE_ILLISIBLE };
  return executer("renvoyerInvitationContact", [fiche(lu.data.marqueId)], async (acteur) => {
    return avecEnvoi(() => renvoyerInvitation(acteur, lu.data.userId));
  });
}
