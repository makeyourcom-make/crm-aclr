"use server";

/**
 * Fiches Google par l'extension Chrome (contrat, section 35) : clé, reprise, liste,
 * liaison d'un canal à sa fiche. Fines enveloppes ; `lib/` exige un administrateur.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { creerCleChrome, demanderListe, relierCanalAFiche, reprendre, supprimerCleChrome } from "@planner/lib/fiches-google/chrome";
import type { ActeurUtilisateur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const Saisie = z.object({
  marqueId: z.string().trim().min(1).max(80),
  canalId: z.string().trim().min(1).max(80),
  ficheId: z.string().regex(/^\d{6,25}$/).nullable(),
});

async function executer<T extends object>(nom: string, geste: (acteur: ActeurUtilisateur) => Promise<T>): Promise<ResultatAction<T>> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const resultat = await geste(acteur);
    revalidatePath("/planner/connexions");
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[fiches-google.${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** Rend la clé une seule fois ; l'ancienne s'arrête. */
export async function creerCleFichesGoogle(): Promise<ResultatAction<{ valeur: string }>> {
  return executer("creerCle", (acteur) => creerCleChrome(acteur));
}

export async function supprimerCleFichesGoogle(): Promise<ResultatAction> {
  return executer("supprimerCle", async (acteur) => {
    await supprimerCleChrome(acteur);
    return {};
  });
}

export async function reprendreFichesGoogle(): Promise<ResultatAction> {
  return executer("reprendre", async (acteur) => {
    await reprendre(acteur);
    return {};
  });
}

export async function relireFichesGoogle(): Promise<ResultatAction> {
  return executer("relire", async (acteur) => {
    await demanderListe(acteur);
    return {};
  });
}

export async function relierFicheGoogle(saisie: unknown): Promise<ResultatAction> {
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." };
  return executer("relier", async (acteur) => {
    await relierCanalAFiche(acteur, lu.data);
    revalidatePath(`/planner/clients/${lu.data.marqueId}`);
    return {};
  });
}
