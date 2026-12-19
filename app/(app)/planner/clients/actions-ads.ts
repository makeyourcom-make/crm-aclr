"use server";

/**
 * Actions de la fiche d'un client pour Google Ads (contrat, section 32) : lire
 * la liste des comptes publicitaires, relier ou délier celui du client. Fines
 * enveloppes : forme de la saisie, session, appel à `lib/` (qui vérifie que
 * c'est un administrateur).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { delierCompteAds, listerComptesAds, relierCompteAds } from "@planner/lib/google-ads/connexion";
import { estEquipe, type ActeurUtilisateur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const ILLISIBLE = "Les informations envoyées ne sont pas valides. Recharge la page et réessaie.";
const SaisieMarque = z.object({ marqueId: z.string().trim().min(1).max(80) });
const SaisieCompte = SaisieMarque.extend({ compteId: z.string().regex(/^\d{3,20}$/) });

type Issue<T> = { ok: true; valeur: T } | { ok: false; erreur: string };

async function executer<T>(nom: string, geste: (acteur: ActeurUtilisateur) => Promise<T>): Promise<Issue<T>> {
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    return { ok: true, valeur: await geste(acteur) };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

function rafraichir(marqueId: string): void {
  revalidatePath(`/planner/clients/${marqueId}`);
  revalidatePath("/planner/statistiques", "layout");
  revalidatePath(`/planner/espace/${marqueId}`);
}

export interface CompteAChoisir {
  compteId: string;
  nom: string;
}

/** Les comptes publicitaires que l'agence peut relier. */
export async function comptesGoogleAds(): Promise<{ ok: true; comptes: CompteAChoisir[] } | { ok: false; erreur: string }> {
  const issue = await executer("comptesGoogleAds", (acteur) => listerComptesAds(acteur));
  if (!issue.ok) return issue;
  return { ok: true, comptes: issue.valeur.map(({ compteId, nom }) => ({ compteId, nom })) };
}

export async function relierGoogleAds(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCompte.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  const issue = await executer("relierGoogleAds", (acteur) => relierCompteAds(acteur, lu.data.marqueId, lu.data.compteId));
  if (!issue.ok) return issue;
  rafraichir(lu.data.marqueId);
  return { ok: true };
}

export async function delierGoogleAds(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieMarque.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  const issue = await executer("delierGoogleAds", (acteur) => delierCompteAds(acteur, lu.data.marqueId));
  if (!issue.ok) return issue;
  rafraichir(lu.data.marqueId);
  return { ok: true };
}
