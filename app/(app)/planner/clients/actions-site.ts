"use server";

/**
 * Actions de la fiche d'un client pour un canal « site web » (contrat,
 * sections 23 et 24) : délier Search Console, régler ou retirer le blog.
 * Fines enveloppes : forme de la saisie, session, appel à `lib/`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { arreterBlog, GABARIT_MAX, reglerBlog } from "@planner/lib/blog/reglages";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { detecterHebergement, enregistrerHebergement } from "@planner/lib/hebergement";
import { NOTE_MAX } from "@planner/lib/hebergement/regles";
import { delierNetlify, relierNetlify, testerNetlify } from "@planner/lib/netlify/connexion";
import { estEquipe, type ActeurUtilisateur } from "@planner/lib/permissions";
import { delierRecherche } from "@planner/lib/recherche/connexion";
import { acteurCourant, messageSansSession } from "@planner/lib/session";
import { choisirArrivee, delierWordpress, relierWordpress, testerWordpress } from "@planner/lib/wordpress/connexion";

const ILLISIBLE = "Les informations envoyées ne sont pas valides. Recharge la page et réessaie.";
const Identifiant = z.string().trim().min(1).max(80);
const SaisieCanal = z.object({ marqueId: Identifiant, canalId: Identifiant });

async function executer(nom: string, marqueId: string, geste: (acteur: ActeurUtilisateur) => Promise<void>): Promise<ResultatAction> {
  const acteur = await acteurCourant();
  if (!acteur || !estEquipe(acteur)) return { ok: false, erreur: await messageSansSession() };
  try {
    await geste(acteur);
    revalidatePath(`/planner/clients/${marqueId}`);
    revalidatePath("/planner/statistiques", "layout");
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error(`[${nom}]`, erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** Oublie l'accord Search Console d'un site. */
export async function delierSearchConsole(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("delierSearchConsole", lu.data.marqueId, (acteur) => delierRecherche(acteur, lu.data.canalId));
}

/** Règle ou corrige le blog d'un site (adresse de la rubrique, nom du site, gabarits). */
export async function enregistrerBlog(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.extend({
    adresse: z.string().max(300),
    nomSite: z.string().max(80).optional(),
    gabaritArticle: z.string().max(GABARIT_MAX).optional(),
    gabaritListe: z.string().max(GABARIT_MAX).optional(),
  }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Les réglages du blog ne sont pas lisibles : un gabarit est peut-être trop long." };
  const { marqueId, canalId, ...reglages } = lu.data;
  return executer("enregistrerBlog", marqueId, async (acteur) => {
    await reglerBlog(acteur, canalId, reglages);
  });
}

/** Retire le blog d'un site : ses pages ne sont plus servies. */
export async function retirerBlog(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("retirerBlog", lu.data.marqueId, (acteur) => arreterBlog(acteur, lu.data.canalId));
}

const SaisieArrivee = SaisieCanal.extend({ arrivee: z.enum(["brouillon", "publie"]) });

/** Essaie la clé d'un site WordPress, puis la garde chiffrée (section 81). */
export async function connecterWordpress(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieArrivee.extend({ utilisateur: z.string().max(200), cle: z.string().max(200) }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  const { marqueId, canalId, ...reste } = lu.data;
  return executer("connecterWordpress", marqueId, async (acteur) => {
    await relierWordpress(acteur, canalId, reste);
  });
}

export async function testerConnexionWordpress(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("testerConnexionWordpress", lu.data.marqueId, (acteur) => testerWordpress(acteur, lu.data.canalId));
}

/** Brouillon dans WordPress, ou en ligne directement. */
export async function choisirArriveeWordpress(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieArrivee.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("choisirArriveeWordpress", lu.data.marqueId, (acteur) => choisirArrivee(acteur, lu.data.canalId, lu.data.arrivee));
}

export async function deconnecterWordpress(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("deconnecterWordpress", lu.data.marqueId, (acteur) => delierWordpress(acteur, lu.data.canalId));
}

/** Retrouve le site chez Netlify et l'essaie sur une copie invisible (section 83). */
export async function connecterNetlify(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.extend({ cle: z.string().max(200) }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("connecterNetlify", lu.data.marqueId, async (acteur) => {
    await relierNetlify(acteur, lu.data.canalId, { cle: lu.data.cle });
  });
}

export async function testerConnexionNetlify(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("testerConnexionNetlify", lu.data.marqueId, (acteur) => testerNetlify(acteur, lu.data.canalId));
}

export async function deconnecterNetlify(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  return executer("deconnecterNetlify", lu.data.marqueId, (acteur) => delierNetlify(acteur, lu.data.canalId));
}

/** Où le site est hébergé et comment l'agent y entre (section 64). */
export async function enregistrerHebergementSite(saisie: unknown): Promise<ResultatAction> {
  const lu = SaisieCanal.extend({ plateforme: z.string().max(40), acces: z.string().max(40), administration: z.string().max(300), note: z.string().max(NOTE_MAX) }).safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  const { marqueId, canalId, ...reste } = lu.data;
  return executer("enregistrerHebergementSite", marqueId, async (acteur) => {
    await enregistrerHebergement(acteur, canalId, reste);
  });
}

/** Reconnaît la plateforme du site sur sa page d'accueil. */
export async function detecterHebergementSite(saisie: unknown): Promise<ResultatAction<{ reconnue: string }>> {
  const lu = SaisieCanal.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: ILLISIBLE };
  let reconnue = "inconnu";
  const resultat = await executer("detecterHebergementSite", lu.data.marqueId, async (acteur) => {
    reconnue = (await detecterHebergement(acteur, lu.data.canalId)).reconnue;
  });
  return resultat.ok ? { ok: true, reconnue } : resultat;
}
