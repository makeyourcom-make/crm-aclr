"use server";

/**
 * Rapport des fiches Google (contrat, section 34) : l'importer, le supprimer,
 * dire à quel client appartient chaque fiche. Administrateurs seulement
 * (vérifié dans `lib/fiches-google/stockage.ts`).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { importerRapport, relierFiches, supprimerRapport } from "@planner/lib/fiches-google/stockage";
import { acteurPourEcriture, messageSansSession, type ActeurConnecte } from "@planner/lib/session";

const ILLISIBLE = "Les informations envoyées ne sont pas lisibles. Recharge la page et réessaie.";
const Jour = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SchemaImport = z.object({ texte: z.string().min(1).max(2_000_000), debut: Jour, fin: Jour });
const SchemaPeriode = z.object({ debut: Jour, fin: Jour });
const SchemaChoix = z.record(z.string().min(1).max(600), z.string().min(1).max(80).nullable());

async function executer<T extends object>(nom: string, agir: (acteur: ActeurConnecte) => Promise<T>): Promise<ResultatAction<T>> {
  const acteur = await acteurPourEcriture();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const resultat = await agir(acteur);
    revalidatePath("/planner/statistiques", "layout");
    revalidatePath("/planner/clients", "layout");
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[statistiques.${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function importerRapportFiches(saisie: unknown): Promise<ResultatAction<{ fiches: number }>> {
  const lu = SchemaImport.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("importerRapportFiches", (acteur) => importerRapport(acteur, lu.data));
}

export async function supprimerRapportFiches(saisie: unknown): Promise<ResultatAction> {
  const lu = SchemaPeriode.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("supprimerRapportFiches", async (acteur) => {
    await supprimerRapport(acteur, lu.data);
    return {};
  });
}

export async function enregistrerLiensFiches(saisie: unknown): Promise<ResultatAction> {
  const lu = SchemaChoix.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("enregistrerLiensFiches", async (acteur) => {
    await relierFiches(acteur, lu.data);
    return {};
  });
}
