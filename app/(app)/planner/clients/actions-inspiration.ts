"use server";

/** Comptes d'inspiration d'un client (contrat, section 36). Fines enveloppes autour de `lib/inspiration`. */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { activerInspiration, ajouterInspiration, modifierInspiration, supprimerInspiration } from "@planner/lib/inspiration";
import type { ActeurUtilisateur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const identifiant = z.string().trim().min(1).max(80);
const SaisieMarque = z.object({ marqueId: identifiant, donnees: z.record(z.string(), z.unknown()) });
const SaisieCompte = z.object({ marqueId: identifiant, id: identifiant });

async function executer<S extends { marqueId: string }, T extends object>(
  nom: string,
  schema: z.ZodType<S>,
  saisie: unknown,
  geste: (acteur: ActeurUtilisateur, lu: S) => Promise<T>,
): Promise<ResultatAction<T>> {
  const lu = schema.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." };
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const resultat = await geste(acteur, lu.data);
    revalidatePath(`/planner/clients/${lu.data.marqueId}`);
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[inspiration.${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function ajouterComptesInspiration(saisie: unknown): Promise<ResultatAction<{ nombre: number }>> {
  return executer("ajouter", SaisieMarque, saisie, (acteur, lu) => ajouterInspiration(acteur, lu.marqueId, lu.donnees));
}

export async function modifierCompteInspiration(saisie: unknown): Promise<ResultatAction> {
  return executer("modifier", SaisieMarque.extend({ id: identifiant }), saisie, async (acteur, lu) => {
    await modifierInspiration(acteur, lu.marqueId, lu.id, lu.donnees);
    return {};
  });
}

export async function activerCompteInspiration(saisie: unknown): Promise<ResultatAction> {
  return executer("activer", SaisieCompte.extend({ actif: z.boolean() }), saisie, async (acteur, lu) => {
    await activerInspiration(acteur, lu.marqueId, lu.id, lu.actif);
    return {};
  });
}

export async function supprimerCompteInspiration(saisie: unknown): Promise<ResultatAction> {
  return executer("supprimer", SaisieCompte, saisie, async (acteur, lu) => {
    await supprimerInspiration(acteur, lu.marqueId, lu.id);
    return {};
  });
}
