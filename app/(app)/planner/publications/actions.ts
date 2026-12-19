"use server";

/**
 * Actions de l'éditeur et de la liste des publications.
 *
 * Fines enveloppes : forme de la saisie (zod) → acteur → workflow
 * (lib/publications/workflow.ts, qui vérifie la permission et les règles) →
 * pages à rafraîchir → `{ ok: true, … } | { ok: false, erreur }`.
 * Aucune ligne de la base ne repart vers le navigateur : seulement des
 * identifiants.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ACTIONS_GROUPEES, type ResultatUnitaire } from "@planner/components/publications/textes";
import { retirerArticle } from "@planner/lib/blog/retrait";
import { ErreurMetier, messageErreur, RetraitEnCours, type ResultatAction } from "@planner/lib/erreurs";
import { chercherMusique } from "@planner/lib/meta/musique";
import { estEquipe, type ActeurUtilisateur } from "@planner/lib/permissions";
import {
  messageDeValidation,
  SchemaCreationPublication,
  SchemaDuplication,
  SchemaListeIdentifiants,
  SchemaModificationPublication,
  SchemaTexteCommentaire,
  SchemaUrlPublique,
} from "@planner/lib/publications/schemas";
import {
  ajouterCommentaire,
  annuler,
  approuver,
  creerPublication,
  dupliquer,
  envoyerEnValidation,
  marquerPublieeManuellement,
  modifierPublication,
  programmer,
  relancerCible,
  remettreEnBrouillon,
  supprimerPublication,
} from "@planner/lib/publications/workflow";
import { ONGLETS_SONS_TIKTOK, TYPES_MUSIQUE, type LectureSons, type MusiqueTrouvee } from "@planner/lib/reseaux";
import { acteurCourant, messageSansSession } from "@planner/lib/session";
import { demanderSons, lireSons } from "@planner/lib/tiktok/sons";

const INTROUVABLE = "Cette publication est introuvable. Recharge la page.";

const Identifiant = z.string().trim().min(1).max(80);
const SaisieId = z.object({ id: Identifiant });

/** Pages qui affichent des publications : à rafraîchir après chaque geste. */
function rafraichir(id?: string): void {
  revalidatePath("/planner/publications");
  if (id) revalidatePath(`/planner/publications/${id}`);
  revalidatePath("/planner/calendrier");
  revalidatePath("/planner");
}

/**
 * Trouve l'acteur, exécute le geste, traduit les erreurs. Une erreur métier
 * donne son message ; une panne donne une phrase générique (et une trace côté
 * serveur, sans donnée de la saisie).
 */
async function executer<T extends object>(
  nom: string,
  geste: (acteur: ActeurUtilisateur) => Promise<T>,
): Promise<ResultatAction<T>> {
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    const resultat = await geste(acteur);
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[publications.${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

// ───────────────────────── Enregistrer ─────────────────────────

/** Crée un brouillon. */
export async function creerBrouillon(saisie: unknown): Promise<ResultatAction<{ id: string }>> {
  const lu = SchemaCreationPublication.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: messageDeValidation(lu.error) };
  return executer("creer", async (acteur) => {
    const publication = await creerPublication(acteur, lu.data);
    rafraichir(publication.id);
    return { id: publication.id };
  });
}

const SaisieRechercheMusique = z.object({
  canalId: Identifiant,
  recherche: z.string().trim().max(100).optional(),
  type: z.enum(TYPES_MUSIQUE).optional(),
});

const SaisieRechercheSons = z.object({
  canalId: Identifiant,
  recherche: z.string().trim().max(100).optional(),
  onglet: z.enum(ONGLETS_SONS_TIKTOK).optional(),
  format: z.enum(["VIDEO", "CARROUSEL"]).optional(),
});

/** Demande la lecture de la bibliothèque de sons de TikTok dans la fenêtre du compte (rien n'y est publié). */
export async function chercherSonsTiktok(saisie: unknown): Promise<ResultatAction<{ travailId: string }>> {
  const lu = SaisieRechercheSons.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Cette recherche n'est pas reconnue. Recharge la page." };
  return executer("chercherSonsTiktok", (acteur) => demanderSons(acteur, lu.data));
}

/** Où en est la lecture demandée par `chercherSonsTiktok`, et ses sons quand elle est prête. */
export async function resultatSonsTiktok(travailId: unknown): Promise<ResultatAction<{ lecture: LectureSons }>> {
  const lu = Identifiant.safeParse(travailId);
  if (!lu.success) return { ok: false, erreur: "Cette recherche n'est pas reconnue. Recharge la page." };
  return executer("resultatSonsTiktok", async (acteur) => ({ lecture: await lireSons(acteur, lu.data) }));
}

/** Cherche une musique pour un Reel Instagram (lecture seule chez Meta). */
export async function chercherMusiqueReel(saisie: unknown): Promise<ResultatAction<{ musiques: MusiqueTrouvee[] }>> {
  const lu = SaisieRechercheMusique.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Cette recherche n'est pas reconnue. Recharge la page." };
  return executer("chercherMusique", async (acteur) => ({ musiques: await chercherMusique(acteur, lu.data) }));
}

const SaisieModification = z.object({ id: Identifiant, donnees: SchemaModificationPublication });

/** Enregistre les champs modifiés d'une publication (un champ absent n'est pas touché). */
export async function enregistrerModifications(
  saisie: unknown,
): Promise<ResultatAction<{ id: string }>> {
  const lu = SaisieModification.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: messageDeValidation(lu.error) };
  return executer("modifier", async (acteur) => {
    const publication = await modifierPublication(acteur, lu.data.id, lu.data.donnees);
    rafraichir(publication.id);
    return { id: publication.id };
  });
}

// ───────────────────────── Cycle de vie ─────────────────────────

/** Geste simple sur une publication, repérée par son identifiant. */
async function gesteSimple(
  nom: string,
  saisie: unknown,
  geste: (acteur: ActeurUtilisateur, id: string) => Promise<{ id: string }>,
): Promise<ResultatAction<{ id: string }>> {
  const lu = SaisieId.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  return executer(nom, async (acteur) => {
    const publication = await geste(acteur, lu.data.id);
    rafraichir(publication.id);
    return { id: publication.id };
  });
}

export async function programmerPublication(
  saisie: unknown,
): Promise<ResultatAction<{ id: string }>> {
  return gesteSimple("programmer", saisie, programmer);
}

export async function envoyerPublicationEnValidation(
  saisie: unknown,
): Promise<ResultatAction<{ id: string }>> {
  return gesteSimple("validation", saisie, async (acteur, id) => {
    await envoyerEnValidation(acteur, [id]);
    return { id };
  });
}

/** « Accord reçu du client » : approbation par l'équipe, tracée dans l'historique. */
export async function approuverEnInterne(saisie: unknown): Promise<ResultatAction<{ id: string }>> {
  return gesteSimple("approuver", saisie, (acteur, id) => approuver(acteur, id, { interne: true }));
}

export async function remettrePublicationEnBrouillon(
  saisie: unknown,
): Promise<ResultatAction<{ id: string }>> {
  return gesteSimple("brouillon", saisie, remettreEnBrouillon);
}

/** `attente` : la vidéo est d'abord retirée de TikTok ; la publication s'annule ensuite toute seule. */
export async function annulerPublication(saisie: unknown): Promise<ResultatAction<{ id: string; attente?: string }>> {
  let attente: string | undefined;
  const resultat = await gesteSimple("annuler", saisie, async (acteur, id) => {
    try {
      return await annuler(acteur, id);
    } catch (erreur) {
      if (!(erreur instanceof RetraitEnCours)) throw erreur;
      attente = erreur.message;
      return { id };
    }
  });
  return resultat.ok ? { ...resultat, attente } : resultat;
}

/**
 * Supprime une publication. Rien n'est rafraîchi ici : la page ouverte est
 * celle de la publication qui vient de disparaître, et l'écran repart vers la
 * liste (toujours relue à l'ouverture).
 */
export async function supprimerLaPublication(
  saisie: unknown,
): Promise<ResultatAction<{ id: string }>> {
  const lu = SaisieId.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  return executer("supprimer", async (acteur) => {
    const publication = await supprimerPublication(acteur, lu.data.id);
    return { id: publication.id };
  });
}

const SaisieDupliquer = z.object({ id: Identifiant, options: SchemaDuplication });

/** Copie en brouillon, chez le même client ou un autre ; renvoie l'identifiant de la copie. */
export async function dupliquerPublication(
  saisie: unknown,
): Promise<ResultatAction<{ id: string }>> {
  const lu = SaisieDupliquer.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: messageDeValidation(lu.error) };
  return executer("dupliquer", async (acteur) => {
    const copie = await dupliquer(acteur, lu.data.id, lu.data.options);
    rafraichir(copie.id);
    return { id: copie.id };
  });
}

// ───────────────────────── Canaux d'une publication partie ─────────────────────────

const SaisieCible = z.object({ cibleId: Identifiant });

/** Relance un canal en échec. */
export async function relancerCanal(saisie: unknown): Promise<ResultatAction<{ id: string }>> {
  const lu = SaisieCible.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  return executer("relancer", async (acteur) => {
    const publication = await relancerCible(acteur, lu.data.cibleId);
    rafraichir(publication.id);
    return { id: publication.id };
  });
}

/** Retire du site un article en ligne sur le blog (contrat, section 24). */
export async function retirerArticleDuSite(saisie: unknown): Promise<ResultatAction<{ id: string }>> {
  const lu = SaisieCible.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: INTROUVABLE };
  return executer("retirerArticle", async (acteur) => {
    const { publicationId } = await retirerArticle(acteur, lu.data.cibleId);
    rafraichir(publicationId);
    revalidatePath("/planner/statistiques", "layout");
    return { id: publicationId };
  });
}

const SaisiePubliee = z.object({ cibleId: Identifiant, urlPublique: SchemaUrlPublique.optional() });

/** Canal publié à la main : passe en « publiée », avec le lien s'il est donné. */
export async function marquerCanalPublie(saisie: unknown): Promise<ResultatAction<{ id: string }>> {
  const lu = SaisiePubliee.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: messageDeValidation(lu.error) };
  return executer("publiee", async (acteur) => {
    const publication = await marquerPublieeManuellement(
      acteur,
      lu.data.cibleId,
      lu.data.urlPublique ?? null,
    );
    rafraichir(publication.id);
    return { id: publication.id };
  });
}

// ───────────────────────── Commentaires ─────────────────────────

const SaisieCommentaire = z.object({
  id: Identifiant,
  texte: SchemaTexteCommentaire,
  interne: z.boolean(),
});

/** Ajoute un commentaire visible du client, ou une note interne. */
export async function commenterPublication(
  saisie: unknown,
): Promise<ResultatAction<{ id: string }>> {
  const lu = SaisieCommentaire.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: messageDeValidation(lu.error) };
  return executer("commenter", async (acteur) => {
    const publication = await ajouterCommentaire(acteur, lu.data.id, lu.data.texte, lu.data.interne);
    revalidatePath(`/planner/publications/${publication.id}`);
    return { id: publication.id };
  });
}

// ───────────────────────── Actions groupées (liste) ─────────────────────────

const SaisieGroupee = z.object({
  action: z.enum(ACTIONS_GROUPEES),
  ids: SchemaListeIdentifiants,
});

/**
 * Applique un geste à plusieurs publications et dit, pour chacune, si elle a
 * été traitée ou pourquoi elle a été refusée.
 *
 * Envoi en validation : tenté d'abord d'un bloc (un seul e-mail par contact) ;
 * si une publication bloque l'ensemble, chacune est envoyée à part pour que
 * les autres partent quand même.
 */
export async function appliquerActionGroupee(
  saisie: unknown,
): Promise<ResultatAction<{ resultats: ResultatUnitaire[] }>> {
  const lu = SaisieGroupee.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: messageDeValidation(lu.error) };
  const { action } = lu.data;
  const ids = [...new Set(lu.data.ids)];

  return executer(`groupe.${action}`, async (acteur) => {
    const unParUn = async (geste: (id: string) => Promise<unknown>) => {
      const resultats: ResultatUnitaire[] = [];
      for (const id of ids) {
        try {
          await geste(id);
          resultats.push({ id, ok: true });
        } catch (erreur) {
          if (!(erreur instanceof ErreurMetier)) {
            console.error(`[publications.groupe.${action}]`, erreur);
          }
          resultats.push({ id, ok: false, erreur: messageErreur(erreur) });
        }
      }
      return resultats;
    };

    let resultats: ResultatUnitaire[];
    switch (action) {
      case "validation":
        try {
          await envoyerEnValidation(acteur, ids);
          resultats = ids.map((id) => ({ id, ok: true }));
        } catch (erreur) {
          if (!(erreur instanceof ErreurMetier)) throw erreur;
          resultats = await unParUn((id) => envoyerEnValidation(acteur, [id]));
        }
        break;
      case "programmer":
        resultats = await unParUn((id) => programmer(acteur, id));
        break;
      case "annuler":
        resultats = await unParUn((id) => annuler(acteur, id));
        break;
      case "supprimer":
        resultats = await unParUn((id) => supprimerPublication(acteur, id));
        break;
    }

    rafraichir();
    revalidatePath("/planner/publications/[id]", "page");
    return { resultats };
  });
}
