"use server";

/**
 * Actions « Synchroniser » de Bing, dans l'onglet Canaux d'un client (contrat,
 * section 31). Fines enveloppes : forme de la saisie, session, appel à `lib/`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { synchroniserSite } from "@planner/lib/bing/releve";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { estEquipe, exigerAccesMarque, type ActeurUtilisateur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";
import { demanderFicheBing, etatFicheBing, type DemandeFicheBing, type EtatFicheBing } from "@planner/lib/statistiques/fenetres";

const Identifiant = z.string().trim().min(1).max(80);
const SaisieCanal = z.object({ marqueId: Identifiant, canalId: Identifiant });
type Saisie = z.infer<typeof SaisieCanal>;

async function executer<T extends object>(
  nom: string,
  saisie: unknown,
  geste: (acteur: ActeurUtilisateur, lu: Saisie) => Promise<T>,
): Promise<ResultatAction<T>> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." };
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    await exigerAccesMarque(acteur, lu.data.marqueId, "lecture");
    return { ok: true, ...(await geste(acteur, lu.data)) };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** Lit tout de suite les chiffres d'un site dans Bing Webmaster. `trouve` : faux s'il n'est pas dans le compte. */
export async function synchroniserSiteBing(saisie: unknown): Promise<ResultatAction<{ trouve: boolean }>> {
  return executer("synchroniserSiteBing", saisie, async (acteur, lu) => {
    const trouve = await synchroniserSite(acteur, lu);
    revalidatePath(`/planner/clients/${lu.marqueId}`);
    revalidatePath("/planner/statistiques", "layout");
    return { trouve };
  });
}

/** Demande à la fenêtre connectée de lire la fiche Bing Places. */
export async function synchroniserFicheBing(saisie: unknown): Promise<ResultatAction<DemandeFicheBing>> {
  return executer("synchroniserFicheBing", saisie, (acteur, lu) => demanderFicheBing(acteur, lu));
}

/** Où en est la lecture demandée. */
export async function suivreFicheBing(saisie: unknown): Promise<ResultatAction<EtatFicheBing>> {
  return executer("suivreFicheBing", saisie, async (acteur, lu) => {
    const etat = await etatFicheBing(acteur, lu);
    if (etat.etat !== "attente") {
      revalidatePath(`/planner/clients/${lu.marqueId}`);
      revalidatePath("/planner/statistiques", "layout");
    }
    return etat;
  });
}
