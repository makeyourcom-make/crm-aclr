/** Résultats post par post, pour l'équipe (contrat, section 41). */
import { prisma } from "@planner/lib/db";
import { ErreurAcces } from "@planner/lib/erreurs";
import { estEquipe, whereMarques, type Acteur } from "@planner/lib/permissions";
import { lireBilans, type Bilan } from "@planner/lib/resultats/bilan";
import { cleDuContenu } from "@planner/lib/resultats/cle";
import { comparer, type LigneResultat } from "@planner/lib/resultats/classement";
import { marquesSuivies } from "@planner/lib/resultats/stockage";

export interface Resultats {
  lignes: LigneResultat[];
  bilans: Bilan[];
}

/** Les contenus parus ces `jours` derniers jours, du plus récent au plus ancien ; null : ce client n'est pas encore suivi. */
export async function chargerResultats(acteur: Acteur, marqueId: string, jours = 30, maintenant: Date = new Date()): Promise<Resultats | null> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Les résultats sont réservés à l'équipe.");
  if (!(await marquesSuivies()).has(marqueId)) return null;
  const marque = await prisma.marque.findFirst({ where: { AND: [{ id: marqueId }, whereMarques(acteur, maintenant)] }, select: { id: true } });
  if (!marque) throw new ErreurAcces("introuvable", "Ce client est introuvable.");

  const depuis = new Date(maintenant.getTime() - jours * 86_400_000);
  const [rangees, cibles, bilans] = await Promise.all([
    prisma.resultatPost.findMany({
      where: { canal: { marqueId }, publieLe: { gte: depuis } },
      orderBy: { publieLe: "desc" },
      omit: { vuesParJour: true },
      include: { canal: { select: { reseau: true, libelle: true } } },
    }),
    prisma.cible.findMany({
      where: { canal: { marqueId }, urlPublique: { not: null } },
      select: { canalId: true, urlPublique: true, publicationId: true, canal: { select: { reseau: true } } },
    }),
    lireBilans(marqueId),
  ]);
  const duPlanner = new Map(cibles.map((c) => [`${c.canalId}|${cleDuContenu(c.canal.reseau, c.urlPublique)}`, c.publicationId]));
  const lignes = rangees.map(({ canal, cle, ...r }) => ({
    ...r,
    reseau: canal.reseau,
    compte: canal.libelle,
    publicationId: duPlanner.get(`${r.canalId}|${cle}`) ?? null,
  }));
  return { lignes: comparer(lignes), bilans };
}

/** Les résultats d'une publication du Planner, compte par compte (l'accès est vérifié par l'appelant). */
export async function resultatsDePublication(cibles: readonly { canalId: string; reseau: LigneResultat["reseau"]; urlPublique: string | null }[]) {
  const cles = cibles.flatMap((c) => {
    const cle = cleDuContenu(c.reseau, c.urlPublique);
    return cle ? [{ canalId: c.canalId, cle }] : [];
  });
  if (cles.length === 0) return [];
  return prisma.resultatPost.findMany({ where: { OR: cles }, include: { canal: { select: { reseau: true, libelle: true } } } });
}
