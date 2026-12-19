/**
 * Ce que le Planner garde de la fiche Bing Places d'un client (contrat, section 31).
 *
 * Bing Places est le pendant Microsoft de la fiche Google Business. On ne peut pas
 * en publier (Bing Places n'a pas de « posts »), mais on peut en lire : s'il est
 * publié et synchronisé avec Google, ce qu'il manque pour qu'il soit complet, et
 * son tableau d'analyses (vues jour par jour, interactions par élément).
 *
 * Comme pour Bing Webmaster (section 28), ces chiffres sont gardés à part, dans la
 * table clé-valeur `Reglage`, sous la clé `fiche_bing:<canalId>` — le canal étant
 * la fiche Google (`GBP`) du même client, sous laquelle Bing est replié. Aucun
 * changement de schéma Prisma. La lecture se fait par la fenêtre connectée
 * (`lib/bing-places/lecture.ts`), jamais par publication.
 */
import { z } from "zod";

import { prisma } from "@planner/lib/db";

const PREFIXE_CLE = "fiche_bing:";

export function cleFicheBingStore(canalId: string): string {
  return `${PREFIXE_CLE}${canalId}`;
}

const SchemaInteraction = z.object({
  /** Élément cliqué, tel que Bing Places le nomme (« InfoCard », « Site Web », « Numéro De Téléphone »…). */
  element: z.string().min(1).max(60),
  nombre: z.number().int().min(0),
});

const SchemaFicheBing = z.object({
  /** Nom de l'établissement tel que Bing Places l'affiche. */
  nom: z.string().min(1).max(200).nullable(),
  /** La fiche est-elle publiée sur Bing ? */
  publie: z.boolean(),
  /** La fiche reprend-elle automatiquement les données de Google (« Synchronisé avec Google ») ? */
  synchroniseGoogle: z.boolean(),
  /** Vues jour par jour (2026-12-07), les derniers mois rendus par Bing Places. */
  vuesParJour: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.number().int().min(0)),
  /** Interactions par élément cliqué, triées. */
  interactions: z.array(SchemaInteraction).max(20),
  /** Ce qu'il manque pour que la fiche soit complète (suggestions de Bing Places), tel quel. */
  infosManquantes: z.array(z.string().min(1).max(400)).max(20),
  /** Dernier relevé, ISO 8601. */
  majLe: z.string(),
});
export type FicheBing = z.infer<typeof SchemaFicheBing>;

/** Lit le casier Bing Places d'un client ; null s'il n'y en a pas (ou s'il est illisible). */
export async function lireFicheBing(canalId: string): Promise<FicheBing | null> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: cleFicheBingStore(canalId) }, select: { valeur: true } });
  if (!ligne) return null;
  try {
    const lu = SchemaFicheBing.safeParse(JSON.parse(ligne.valeur));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

/** Lit en une fois les casiers Bing Places de plusieurs fiches ; clé = canalId. Les illisibles sont ignorés. */
export async function lirePlusieursFicheBing(canalIds: string[]): Promise<Map<string, FicheBing>> {
  const map = new Map<string, FicheBing>();
  if (canalIds.length === 0) return map;
  const lignes = await prisma.reglage.findMany({
    where: { cle: { in: canalIds.map(cleFicheBingStore) } },
    select: { cle: true, valeur: true },
  });
  for (const ligne of lignes) {
    const canalId = ligne.cle.slice(PREFIXE_CLE.length);
    try {
      const lu = SchemaFicheBing.safeParse(JSON.parse(ligne.valeur));
      if (lu.success) map.set(canalId, lu.data);
    } catch {
      // casier illisible : ignoré
    }
  }
  return map;
}

/** Range le casier Bing Places d'un client (remplace le précédent). */
export async function garderFicheBing(canalId: string, fiche: FicheBing): Promise<void> {
  const valeur = JSON.stringify(fiche);
  await prisma.reglage.upsert({
    where: { cle: cleFicheBingStore(canalId) },
    create: { cle: cleFicheBingStore(canalId), valeur },
    update: { valeur },
  });
}

/** Oublie le casier Bing Places d'un client (la fiche n'est plus dans le compte Bing Places). */
export async function oublierFicheBing(canalId: string): Promise<void> {
  await prisma.reglage.deleteMany({ where: { cle: cleFicheBingStore(canalId) } });
}
