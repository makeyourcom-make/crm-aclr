"use server";

/**
 * Actions de la médiathèque : fines enveloppes autour de lib/medias.
 * Chacune valide la forme, retrouve l'acteur, appelle la logique, revalide et
 * traduit les erreurs en message français. Seules des vues sont renvoyées.
 *
 * Le sélecteur de médias de l'éditeur (components/commun/selecteur-medias.tsx)
 * passe par ces mêmes actions.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import {
  listerMedias,
  mediaPourBibliotheque,
  renommerMedia,
  supprimerMedia,
  utilisationsMedia,
} from "@planner/lib/medias";
import { confirmerEnvoiBlob } from "@planner/lib/medias/blob";
import { creerDossier, deplacerDansDossier, renommerDossier, supprimerDossier } from "@planner/lib/medias/dossiers";
import { LOT_MAX } from "@planner/lib/medias/dossiers-regles";
import type { MediaBibliotheque, ModeStockage, PageMedias, UtilisationMedia } from "@planner/lib/medias/vues";
import { estEquipe } from "@planner/lib/permissions";
import { mediaVersVue } from "@planner/lib/publications/requetes";
import type { MediaVue } from "@planner/lib/publications/vues";
import { acteurCourant, messageSansSession } from "@planner/lib/session";
import { modeStockage } from "@planner/lib/stockage";

const FICHIER_INTROUVABLE = "Ce fichier est introuvable. Recharge la page.";

const Identifiant = z.string().trim().min(1).max(80);
const TypeDeMedia = z.enum(["IMAGE", "VIDEO", "DOCUMENT"]);

async function equipeCourante() {
  const acteur = await acteurCourant();
  return acteur && estEquipe(acteur) ? acteur : null;
}

function echec(nom: string, erreur: unknown): { ok: false; erreur: string } {
  if (!(erreur instanceof ErreurMetier)) console.error(`[${nom}]`, erreur);
  return { ok: false, erreur: messageErreur(erreur) };
}

// ───────────────────────── Lister (sélecteur de l'éditeur) ─────────────────────────

const SaisieListe = z.object({
  marqueId: Identifiant,
  type: TypeDeMedia.nullish(),
  types: z.array(TypeDeMedia).max(3).nullish(),
  recherche: z.string().max(200).nullish(),
  page: z.number().int().min(1).max(10_000).optional(),
});

export async function listerMediasAction(
  saisie: unknown,
): Promise<ResultatAction<{ page: PageMedias; mode: ModeStockage }>> {
  const lu = SaisieListe.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "La médiathèque n'a pas pu être chargée. Recharge la page." };
  const acteur = await equipeCourante();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const page = await listerMedias(acteur, { ...lu.data, parPage: 24 });
    return { ok: true, page, mode: modeStockage() };
  } catch (erreur) {
    return echec("listerMediasAction", erreur);
  }
}

// ───────────────────────── Où un média est utilisé ─────────────────────────

export async function utilisationsMediaAction(
  saisie: unknown,
): Promise<ResultatAction<{ utilisations: UtilisationMedia[] }>> {
  const lu = z.object({ id: Identifiant }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: FICHIER_INTROUVABLE };
  const acteur = await equipeCourante();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    return { ok: true, utilisations: await utilisationsMedia(acteur, lu.data.id) };
  } catch (erreur) {
    return echec("utilisationsMediaAction", erreur);
  }
}

// ───────────────────────── Renommer ─────────────────────────

export async function renommerMediaAction(
  saisie: unknown,
): Promise<ResultatAction<{ media: MediaBibliotheque }>> {
  const lu = z.object({ id: Identifiant, nom: z.string().max(400) }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Ce nom n'est pas valide. Raccourcis-le, puis réessaie." };
  const acteur = await equipeCourante();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const media = await renommerMedia(acteur, lu.data.id, lu.data.nom);
    revalidatePath("/planner/medias");
    return { ok: true, media: await mediaPourBibliotheque(acteur, media.id) };
  } catch (erreur) {
    return echec("renommerMediaAction", erreur);
  }
}

// ───────────────────────── Supprimer ─────────────────────────

export async function supprimerMediaAction(saisie: unknown): Promise<ResultatAction<{ id: string }>> {
  const lu = z.object({ id: Identifiant }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: FICHIER_INTROUVABLE };
  const acteur = await equipeCourante();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const media = await supprimerMedia(acteur, lu.data.id);
    revalidatePath("/planner/medias");
    return { ok: true, id: media.id };
  } catch (erreur) {
    return echec("supprimerMediaAction", erreur);
  }
}

// ───────────────────────── Dossiers (contrat, section 96) ─────────────────────────

const Parent = Identifiant.nullable();
const GesteDossier = z.discriminatedUnion("geste", [
  z.object({ geste: z.literal("creer"), marqueId: Identifiant, nom: z.string().max(400), parent: Parent }),
  z.object({ geste: z.literal("renommer"), marqueId: Identifiant, id: Identifiant, nom: z.string().max(400) }),
  z.object({ geste: z.literal("supprimer"), marqueId: Identifiant, id: Identifiant }),
  z.object({
    geste: z.literal("deplacer"),
    marqueId: Identifiant,
    medias: z.array(Identifiant).max(LOT_MAX),
    dossiers: z.array(Identifiant).max(LOT_MAX),
    vers: Parent,
  }),
]);
export type SaisieGesteDossier = z.infer<typeof GesteDossier>;

export async function rangerMediasAction(saisie: SaisieGesteDossier): Promise<ResultatAction<object>> {
  const lu = GesteDossier.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "La demande n'est pas complète. Recharge la page, puis réessaie." };
  const acteur = await equipeCourante();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  const d = lu.data;
  try {
    if (d.geste === "creer") await creerDossier(acteur, d.marqueId, d.nom, d.parent);
    else if (d.geste === "renommer") await renommerDossier(acteur, d.marqueId, d.id, d.nom);
    else if (d.geste === "supprimer") await supprimerDossier(acteur, d.marqueId, d.id);
    else await deplacerDansDossier(acteur, d.marqueId, d, d.vers);
    revalidatePath("/planner/medias");
    return { ok: true };
  } catch (erreur) {
    return echec("rangerMediasAction", erreur);
  }
}

// ───────────────────────── Fin d'un envoi direct (Vercel Blob) ─────────────────────────

const Mesure = z.number().finite().nullish();
const SaisieConfirmation = z.object({
  marqueId: Identifiant,
  url: z.string().url().max(2_000),
  nom: z.string().max(1_000),
  largeur: Mesure,
  hauteur: Mesure,
  dureeSecondes: Mesure,
  vignetteUrl: z.string().url().max(2_000).nullish(),
});

export async function confirmerEnvoiBlobAction(saisie: unknown): Promise<ResultatAction<{ media: MediaVue }>> {
  const lu = SaisieConfirmation.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "L'envoi n'a pas pu être enregistré. Renvoie le fichier." };
  const acteur = await equipeCourante();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (modeStockage() !== "blob") {
    return { ok: false, erreur: "L'envoi direct n'est pas activé sur ce serveur. Recharge la page, puis réessaie." };
  }
  try {
    const media = await confirmerEnvoiBlob(acteur, lu.data);
    revalidatePath("/planner/medias");
    return { ok: true, media: mediaVersVue(media) };
  } catch (erreur) {
    return echec("confirmerEnvoiBlobAction", erreur);
  }
}
