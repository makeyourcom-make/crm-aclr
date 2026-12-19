/**
 * Ce que le Planner garde des chiffres Bing d'un site (contrat, section 28).
 *
 * Bing vit dans son propre casier, à côté de Google : un site a déjà, dans
 * `ReleveCanal`, ses chiffres Search Console (clics → Vues, impressions →
 * Portée). On ne peut pas y ranger Bing sans écraser Google. Les chiffres Bing
 * sont donc gardés à part, dans la table clé-valeur `Reglage`, sous la clé
 * `recherche_bing:<canalId>` — un seul bloc par site, sans rien changer au
 * schéma Prisma. Ils s'affichent en face de Google, jamais mélangés.
 */
import { z } from "zod";

import { prisma } from "@planner/lib/db";

const PREFIXE_CLE = "recherche_bing:";

export function cleBingStore(canalId: string): string {
  return `${PREFIXE_CLE}${canalId}`;
}

const SchemaJour = z.object({ clics: z.number().int().min(0), impressions: z.number().int().min(0) });
const SchemaMot = z.object({
  mot: z.string().min(1).max(200),
  clics: z.number().int().min(0),
  impressions: z.number().int().min(0),
  position: z.number().min(0).nullable(),
});

const SchemaBing = z.object({
  /** Adresse exacte vérifiée dans Bing, telle qu'il la rend. */
  siteUrl: z.string().min(1),
  /** Clics et impressions par jour (2026-12-07), les derniers mois. */
  jours: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), SchemaJour),
  /** Les requêtes qui ressortent le plus, triées. */
  mots: z.array(SchemaMot).max(100),
  /** Dernier relevé, ISO 8601. */
  majLe: z.string(),
});
export type ChiffresBing = z.infer<typeof SchemaBing>;

/** Lit le casier Bing d'un site ; null s'il n'y en a pas (ou s'il est illisible). */
export async function lireBing(canalId: string): Promise<ChiffresBing | null> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: cleBingStore(canalId) }, select: { valeur: true } });
  if (!ligne) return null;
  try {
    const lu = SchemaBing.safeParse(JSON.parse(ligne.valeur));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

/** Lit en une fois les casiers Bing de plusieurs sites ; clé = canalId. Les illisibles sont ignorés. */
export async function lirePlusieursBing(canalIds: string[]): Promise<Map<string, ChiffresBing>> {
  const map = new Map<string, ChiffresBing>();
  if (canalIds.length === 0) return map;
  const lignes = await prisma.reglage.findMany({
    where: { cle: { in: canalIds.map(cleBingStore) } },
    select: { cle: true, valeur: true },
  });
  for (const ligne of lignes) {
    const canalId = ligne.cle.slice(PREFIXE_CLE.length);
    try {
      const lu = SchemaBing.safeParse(JSON.parse(ligne.valeur));
      if (lu.success) map.set(canalId, lu.data);
    } catch {
      // casier illisible : ignoré
    }
  }
  return map;
}

/** Range le casier Bing d'un site (remplace le précédent). */
export async function garderBing(canalId: string, chiffres: ChiffresBing): Promise<void> {
  const valeur = JSON.stringify(chiffres);
  await prisma.reglage.upsert({
    where: { cle: cleBingStore(canalId) },
    create: { cle: cleBingStore(canalId), valeur },
    update: { valeur },
  });
}

/** Oublie le casier Bing d'un site (le site n'est plus vérifié dans le compte Bing). */
export async function oublierBing(canalId: string): Promise<void> {
  await prisma.reglage.deleteMany({ where: { cle: cleBingStore(canalId) } });
}
