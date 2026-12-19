/**
 * Bilan du lundi (contrat, section 41) : écrit par Claude à partir des résultats,
 * pour l'équipe seulement. `Reglage`, clé `bilan:<marqueId>`, les douze derniers.
 */
import { z } from "zod";

import { prisma } from "@planner/lib/db";
import { ErreurMetier } from "@planner/lib/erreurs";
import { exigerAccesMarque, type Acteur } from "@planner/lib/permissions";
import { cleDuJour } from "@planner/lib/statistiques/calcul";

const BILANS_GARDES = 12;
/** Longueurs permises : au-delà, le dépôt est refusé, jamais coupé. */
export const BILAN_TEXTE_MAX = 450;
export const BILAN_ESSAI_MAX = 200;
export const cleBilan = (marqueId: string) => `bilan:${marqueId}`;

const SchemaBilan = z.object({
  jour: z.string(),
  aMarche: z.string(),
  aMoinsMarche: z.string(),
  aEssayer: z.array(z.string()),
});
export type Bilan = z.infer<typeof SchemaBilan>;

/** Du plus récent au plus ancien. */
export async function lireBilans(marqueId: string): Promise<Bilan[]> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: cleBilan(marqueId) }, select: { valeur: true } });
  return ligne ? z.array(SchemaBilan).parse(JSON.parse(ligne.valeur)) : [];
}

export async function deposerBilan(
  acteur: Acteur,
  saisie: { marqueId: string; aMarche: string; aMoinsMarche: string; aEssayer: string[] },
  maintenant: Date = new Date(),
): Promise<Bilan> {
  await exigerAccesMarque(acteur, saisie.marqueId, "ecriture");
  const propre = (texte: string) => texte.trim();
  const bilan: Bilan = {
    jour: cleDuJour(maintenant),
    aMarche: propre(saisie.aMarche),
    aMoinsMarche: propre(saisie.aMoinsMarche),
    aEssayer: saisie.aEssayer.map(propre).filter(Boolean).slice(0, 3),
  };
  if (!bilan.aMarche || !bilan.aMoinsMarche || bilan.aEssayer.length === 0) {
    throw new ErreurMetier("Le bilan doit dire ce qui a marché, ce qui a moins marché et quoi essayer.");
  }
  if ([bilan.aMarche, bilan.aMoinsMarche].some((t) => t.length > BILAN_TEXTE_MAX) || bilan.aEssayer.some((t) => t.length > BILAN_ESSAI_MAX)) {
    throw new ErreurMetier(`Trop long : ${BILAN_TEXTE_MAX} caractères au plus par partie, ${BILAN_ESSAI_MAX} par essai. Raccourcis et dépose à nouveau.`);
  }
  const avant = (await lireBilans(saisie.marqueId)).filter((b) => b.jour !== bilan.jour);
  const valeur = JSON.stringify([bilan, ...avant].slice(0, BILANS_GARDES));
  const cle = cleBilan(saisie.marqueId);
  await prisma.reglage.upsert({ where: { cle }, create: { cle, valeur }, update: { valeur } });
  return bilan;
}
