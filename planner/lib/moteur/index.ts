/**
 * Moteur de publication : point d'entrée (contrat, section 6).
 *
 * CONTRAT ENTRE MODULES. Les signatures exportées ici sont utilisées par le
 * tableau de bord, les réglages et la route /api/cron/tick. Ni les noms ni les
 * formes ne changent.
 *
 *   executerPassage(options)     un passage complet (lib/moteur/passage.ts)
 *   etatFournisseurs()           chaque fournisseur est-il prêt, et sinon pourquoi
 *   derniersPassages(nombre)     journal des passages
 *   etatMoteur(maintenant)       le moteur tourne-t-il ?
 *   annulerEnvoiDistant(cibleId) retire un envoi pas encore en ligne (lib/moteur/retrait.ts)
 */
import type { Fournisseur, Reseau } from "@myc/planner-prisma";

import { modePublicationActif } from "@planner/lib/reglages";
import { prisma } from "@planner/lib/db";
import { fournisseurParId, fournisseurPour, tousLesFournisseurs } from "@planner/lib/fournisseurs";
import { RETARD_MOTEUR_MINUTES } from "@planner/lib/moteur/constantes";
import {
  executerPassageAvec,
  type Dependances,
  type OptionsPassage,
  type ResumePassage,
} from "@planner/lib/moteur/passage";
import { retirerEnvoi } from "@planner/lib/moteur/retrait";

export type { OptionsPassage, ResumePassage } from "@planner/lib/moteur/passage";

export interface EtatFournisseur {
  id: Fournisseur;
  nom: string;
  pret: boolean;
  /** Phrase en français, sans jargon, quand `pret` est faux. */
  raison?: string;
  reseaux: Reseau[];
}

export interface PassageVue {
  id: string;
  /** ISO 8601. */
  demarreLe: string;
  termineLe: string | null;
  source: string;
  ciblesPrises: number;
  publiees: number;
  erreurs: number;
  message: string | null;
}

export interface EtatMoteur {
  dernierPassageLe: string | null;
  /** Vrai si aucun passage n'a eu lieu depuis plus de cinq minutes. */
  enRetard: boolean;
}

/** Les vrais fournisseurs, et le mode en vigueur au moment de l'appel (réglage à l'écran, sinon fichier du serveur). */
async function dependances(): Promise<Dependances> {
  return { mode: await modePublicationActif(), fournisseurPour, fournisseurParId };
}

/** Les passages lancés par les tests ne comptent pas comme des battements du moteur. */
const HORS_TESTS = { source: { not: "test" } } as const;

/** Un passage complet du moteur. Ne lève pas pour une cible en échec : tout est dans le résumé. */
export async function executerPassage(options: OptionsPassage = {}): Promise<ResumePassage> {
  return executerPassageAvec(options, await dependances());
}

/** État de chaque fournisseur (prêt ou non, et pourquoi). */
export async function etatFournisseurs(): Promise<EtatFournisseur[]> {
  const etats: EtatFournisseur[] = [];
  for (const fournisseur of tousLesFournisseurs()) {
    let etat: { pret: boolean; raison?: string };
    try {
      etat = await fournisseur.etat();
    } catch (erreur) {
      console.error(`[moteur] état du fournisseur ${fournisseur.id} illisible`, erreur);
      etat = {
        pret: false,
        raison: "L'état de ce moteur de publication n'a pas pu être vérifié. Réessaie dans un instant.",
      };
    }
    etats.push({
      id: fournisseur.id,
      nom: fournisseur.nom,
      pret: etat.pret,
      ...(etat.pret || !etat.raison ? {} : { raison: etat.raison }),
      reseaux: [...fournisseur.reseaux],
    });
  }
  return etats;
}

/** Les derniers passages, du plus récent au plus ancien. */
export async function derniersPassages(nombre = 20): Promise<PassageVue[]> {
  const combien = Math.min(200, Math.max(1, Math.trunc(Number.isFinite(nombre) ? nombre : 20)));
  const lignes = await prisma.passageMoteur.findMany({
    where: HORS_TESTS,
    orderBy: { demarreLe: "desc" },
    take: combien,
  });
  return lignes.map((l) => ({
    id: l.id,
    demarreLe: l.demarreLe.toISOString(),
    termineLe: l.termineLe ? l.termineLe.toISOString() : null,
    source: l.source,
    ciblesPrises: l.ciblesPrises,
    publiees: l.publiees,
    erreurs: l.erreurs,
    message: l.message,
  }));
}

/** Le moteur tourne-t-il ? */
export async function etatMoteur(maintenant: Date = new Date()): Promise<EtatMoteur> {
  const dernier = await prisma.passageMoteur.findFirst({
    where: HORS_TESTS,
    orderBy: { demarreLe: "desc" },
    select: { demarreLe: true },
  });
  if (!dernier) return { dernierPassageLe: null, enRetard: true };
  return {
    dernierPassageLe: dernier.demarreLe.toISOString(),
    enRetard: maintenant.getTime() - dernier.demarreLe.getTime() > RETARD_MOTEUR_MINUTES * 60_000,
  };
}

/**
 * Retire chez le fournisseur un envoi déjà remis mais pas encore publié
 * (publication annulée dans les minutes qui précèdent l'heure prévue), ou
 * arrête un envoi en attente d'un nouvel essai. La cible passe à ANNULE.
 *
 * Appelée par `annuler(acteur, publicationId)` du workflow, après la
 * vérification du droit d'écriture et avant sa transaction : un module n'a pas
 * à l'appeler lui-même.
 */
export async function annulerEnvoiDistant(cibleId: string): Promise<{ ok: boolean; raison?: string }> {
  return retirerEnvoi(cibleId, { mode: await modePublicationActif(), fournisseurParId });
}
