"use server";

/**
 * Actions de l'écran « Statistiques » (contrat, section 19) : relever les
 * chiffres maintenant, saisir à la main le nombre d'abonnés d'un compte.
 * Fines enveloppes : forme de la saisie, session, appel à `lib/statistiques`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { estEquipe, exigerAccesMarque } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";
import { ABONNES_MAX, enregistrerReleveManuel, releverTout } from "@planner/lib/statistiques/releve";

const ILLISIBLE = "Les informations envoyées ne sont pas lisibles. Recharge la page et réessaie.";
const Identifiant = z.string().trim().min(1).max(80);

/** Relève tout de suite les comptes reliés (ceux d'un client, ou tous ceux que la personne voit). */
export async function releverMaintenant(saisie: unknown): Promise<
  ResultatAction<{
    releves: number;
    echecs: string[];
    /** Comptes relevés sans leurs vues ni leur portée, et le premier motif donné. */
    sansVues: number;
    motifSansVues: string | null;
    fenetres: { comptes: number; demandees: number; enAttente: number; posteAJour: boolean; posteEnLigne: boolean };
  }>
> {
  const lu = z.object({ marqueId: Identifiant.nullable() }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    if (lu.data.marqueId) await exigerAccesMarque(acteur, lu.data.marqueId, "lecture");
    const resume = await releverTout({ acteur, marqueId: lu.data.marqueId });
    revalidatePath("/planner/statistiques", "layout");
    // Les fiches clients montrent l'état « synchronisé » et la ligne Bing (sections 27 et 31) :
    // un relevé peut les faire changer, on les rafraîchit aussi.
    revalidatePath("/planner/clients", "layout");
    return {
      ok: true,
      releves: resume.releves,
      echecs: resume.echecs.map((e) => e.libelle),
      sansVues: resume.sansVues.length,
      motifSansVues: resume.sansVues[0]?.motif ?? null,
      fenetres: resume.fenetres,
    };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[statistiques.releverMaintenant]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** Nombre d'abonnés lu sur le compte et saisi par l'équipe : il vaut pour aujourd'hui. */
export async function saisirAbonnes(saisie: unknown): Promise<ResultatAction> {
  const lu = z.object({ canalId: Identifiant, abonnes: z.number().int().min(0).max(ABONNES_MAX) }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Le nombre d'abonnés doit être un nombre entier, sans virgule." };
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    await enregistrerReleveManuel(acteur, lu.data);
    revalidatePath("/planner/statistiques", "layout");
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[statistiques.saisirAbonnes]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}
