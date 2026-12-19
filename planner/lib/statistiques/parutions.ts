/**
 * Publications réellement parues sur un compte, jour par jour (contrat, section
 * 39) : celles du Planner et celles postées autrement (téléphone, autre outil).
 * Facebook, Instagram et YouTube donnent les dates de leurs contenus ; les autres
 * réseaux non, et n'ont donc pas de casier ici.
 *
 * Rangées dans `Reglage`, clé `parutions:<canalId>`, sans changer le schéma.
 */
import { z } from "zod";

import { prisma } from "@planner/lib/db";
import { cleDuJour, decalerJour } from "@planner/lib/statistiques/calcul";

const PREFIXE_CLE = "parutions:";
/** Jours demandés à chaque relevé. */
export const JOURS_PARUTIONS = 90;
/** Jours gardés : de quoi regarder une période d'un an. */
const JOURS_GARDES = 400;

const Jour = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SchemaParutions = z.object({
  /** Premier et dernier jours comptés : en dehors, on ne sait pas. */
  depuis: Jour,
  jusqua: Jour,
  jours: z.record(Jour, z.number().int().min(0)),
});
export type Parutions = z.infer<typeof SchemaParutions>;

/** Ce qu'une plateforme a rendu ; `complet` faux : la liste était pleine, les plus anciens contenus manquent. */
export interface DatesLues {
  dates: Date[];
  complet: boolean;
}

/**
 * Ajoute une lecture à ce qui est déjà gardé. Les jours relus remplacent les
 * anciens (un contenu supprimé disparaît). S'il y a un trou entre les deux,
 * l'ancien est oublié plutôt que de faire passer le trou pour des jours sans rien.
 */
export function fusionnerParutions(avant: Parutions | null, lues: DatesLues, maintenant: Date): Parutions {
  const jusqua = cleDuJour(maintenant);
  const demande = decalerJour(jusqua, -(JOURS_PARUTIONS - 1));
  const cles = lues.dates.map((d) => cleDuJour(d)).sort();
  // Liste pleine : le jour du plus ancien contenu rendu peut être incomplet, on commence au lendemain.
  const suivant = cles.length > 0 ? decalerJour(cles[0], 1) : demande;
  const debut = lues.complet || suivant < demande ? demande : suivant;

  const suite = avant !== null && avant.jusqua >= decalerJour(debut, -1) && avant.depuis < debut;
  const limite = decalerJour(jusqua, -(JOURS_GARDES - 1));
  const jours: Record<string, number> = {};
  if (suite) for (const [jour, n] of Object.entries(avant.jours)) if (jour < debut && jour >= limite) jours[jour] = n;
  for (const cle of cles) if (cle >= debut && cle <= jusqua) jours[cle] = (jours[cle] ?? 0) + 1;
  const depuis = suite ? avant.depuis : debut;
  return { depuis: depuis < limite ? limite : depuis, jusqua, jours };
}

export async function lirePlusieursParutions(canalIds: string[]): Promise<Map<string, Parutions>> {
  const map = new Map<string, Parutions>();
  if (canalIds.length === 0) return map;
  const lignes = await prisma.reglage.findMany({
    where: { cle: { in: canalIds.map((id) => PREFIXE_CLE + id) } },
    select: { cle: true, valeur: true },
  });
  for (const ligne of lignes) {
    try {
      const lu = SchemaParutions.safeParse(JSON.parse(ligne.valeur));
      if (lu.success) map.set(ligne.cle.slice(PREFIXE_CLE.length), lu.data);
    } catch {
      // casier illisible : ignoré, il sera refait au prochain relevé
    }
  }
  return map;
}

export async function rangerParutions(canalId: string, lues: DatesLues, maintenant: Date): Promise<void> {
  const avant = (await lirePlusieursParutions([canalId])).get(canalId) ?? null;
  const valeur = JSON.stringify(fusionnerParutions(avant, lues, maintenant));
  const cle = PREFIXE_CLE + canalId;
  await prisma.reglage.upsert({ where: { cle }, create: { cle, valeur }, update: { valeur } });
}
