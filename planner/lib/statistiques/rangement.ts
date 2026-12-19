/**
 * Rangement des chiffres relevés dans `ReleveCanal` (contrat, section 19) : un
 * relevé par compte et par jour suisse. Partagé par le relevé officiel
 * (lib/statistiques/releve.ts) et par la lecture dans les fenêtres
 * (lib/statistiques/fenetres.ts).
 */
import { prisma } from "@planner/lib/db";
import { cleDeDate, dateDeCle } from "@planner/lib/statistiques/calcul";

/**
 * D'où vient un relevé. FENETRE : lu dans la fenêtre connectée du compte.
 * RECHERCHE : Search Console d'un site web (clics rangés en `vuesJour`,
 * impressions en `portee` ; contrat, section 27).
 */
export type SourceReleve = "YOUTUBE" | "META" | "FENETRE" | "MANUEL" | "RECHERCHE";

export interface Chiffres {
  abonnes: number | null;
  vuesTotales: number | null;
  contenus: number | null;
  interactions: number | null;
}

export const SANS_CHIFFRES: Chiffres = { abonnes: null, vuesTotales: null, contenus: null, interactions: null };

/** Range les chiffres du jour ; un chiffre absent ne remplace pas un chiffre déjà relevé ce jour-là. */
export async function ranger(canalId: string, jour: string, source: SourceReleve, chiffres: Chiffres, maintenant: Date): Promise<void> {
  const connus = {
    ...(chiffres.abonnes !== null && { abonnes: chiffres.abonnes }),
    ...(chiffres.vuesTotales !== null && { vuesTotales: BigInt(chiffres.vuesTotales) }),
    ...(chiffres.contenus !== null && { contenus: chiffres.contenus }),
    ...(chiffres.interactions !== null && { interactions: chiffres.interactions }),
  };
  await prisma.releveCanal.upsert({
    where: { canalId_jour: { canalId, jour: dateDeCle(jour) } },
    create: { canalId, jour: dateDeCle(jour), source, releveLe: maintenant, ...connus },
    update: { source, releveLe: maintenant, ...connus },
  });
}

/** Chiffres propres à un jour : vues de ce jour-là, comptes touchés ce jour-là. */
export interface ChiffresDuJour {
  vues?: number | null;
  portee?: number | null;
}

/**
 * Range les chiffres jour par jour (les plateformes les donnent pour les jours
 * passés, et les corrigent pendant deux ou trois jours). Seuls les jours nouveaux
 * ou corrigés sont écrits : les jours nouveaux d'un seul coup (une reprise
 * d'historique en apporte des centaines), les jours corrigés un par un. Rend le
 * nombre de jours écrits.
 */
export async function rangerParJour(
  canalId: string,
  source: SourceReleve,
  parJour: ReadonlyMap<string, ChiffresDuJour>,
  maintenant: Date,
): Promise<number> {
  const jours = [...parJour.keys()].sort();
  if (jours.length === 0) return 0;
  const existants = await prisma.releveCanal.findMany({
    where: { canalId, jour: { gte: dateDeCle(jours[0]), lte: dateDeCle(jours[jours.length - 1]) } },
    select: { jour: true, vuesJour: true, portee: true },
  });
  const connus = new Map(existants.map((r) => [cleDeDate(r.jour), r]));

  let ecrits = 0;
  const aCreer: { canalId: string; jour: Date; source: SourceReleve; releveLe: Date; vuesJour?: number; portee?: number }[] = [];
  for (const jour of jours) {
    const lu = parJour.get(jour) ?? {};
    const deja = connus.get(jour);
    const nouveau = {
      ...(typeof lu.vues === "number" && lu.vues !== deja?.vuesJour && { vuesJour: lu.vues }),
      ...(typeof lu.portee === "number" && lu.portee !== deja?.portee && { portee: lu.portee }),
    };
    if (Object.keys(nouveau).length === 0) continue;
    if (deja) {
      await prisma.releveCanal.update({ where: { canalId_jour: { canalId, jour: dateDeCle(jour) } }, data: nouveau });
      ecrits++;
    } else {
      aCreer.push({ canalId, jour: dateDeCle(jour), source, releveLe: maintenant, ...nouveau });
    }
  }
  if (aCreer.length > 0) {
    // Un relevé du même jour peut avoir créé la ligne entre-temps : elle est alors laissée telle quelle.
    ecrits += (await prisma.releveCanal.createMany({ data: aCreer, skipDuplicates: true })).count;
  }
  return ecrits;
}
