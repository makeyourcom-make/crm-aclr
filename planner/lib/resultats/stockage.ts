/**
 * Rangement des résultats, contenu par contenu (contrat, section 41). Les
 * clients suivis sont dans `Reglage`, clé `resultats:marques` : on commence par
 * Media Car (accord du propriétaire, 17 décembre 2026).
 */
import { z } from "zod";

import { prisma } from "@planner/lib/db";
import { cleDuContenu, dateTikTok } from "@planner/lib/resultats/cle";
import { cleDuJour, decalerJour } from "@planner/lib/statistiques/calcul";

export const CLE_MARQUES_SUIVIES = "resultats:marques";
/** Âge au-delà duquel un contenu n'est plus relu : ses chiffres ne bougent presque plus. */
export const JOURS_SUIVIS = 60;

/** Les clients de la liste, et tout client qui a un agent : l'agent apprend de ses propres résultats (section 57). */
export async function marquesSuivies(): Promise<Set<string>> {
  const [ligne, agents] = await Promise.all([
    prisma.reglage.findUnique({ where: { cle: CLE_MARQUES_SUIVIES }, select: { valeur: true } }),
    prisma.reglage.findMany({ where: { cle: { startsWith: "agent:" } }, select: { cle: true } }),
  ]);
  const liste = ligne ? z.array(z.string()).parse(JSON.parse(ligne.valeur)) : [];
  return new Set([...liste, ...agents.map((a) => a.cle.slice("agent:".length))]);
}

export interface ContenuLu {
  url: string;
  texte: string;
  publieLe: Date;
  vues: number | null;
  portee: number | null;
  jaime: number | null;
  commentaires: number | null;
  partages: number | null;
  enregistrements: number | null;
}

const CHIFFRES = ["vues", "portee", "jaime", "commentaires", "partages", "enregistrements"] as const;

/** Vues par jour de relevé : la dernière lecture du jour remplace la précédente, les vieux jours s'effacent. */
export function suivreVues(avant: unknown, vues: number | null, maintenant: Date): Record<string, number> {
  const lu = z.record(z.string(), z.number()).safeParse(avant);
  const jours = lu.success ? lu.data : {};
  const jour = cleDuJour(maintenant);
  const limite = decalerJour(jour, -JOURS_SUIVIS);
  const gardes = Object.fromEntries(Object.entries(jours).filter(([j]) => j >= limite));
  return vues === null ? gardes : { ...gardes, [jour]: vues };
}

/** Range les contenus lus ; un chiffre absent ne remplace jamais un chiffre connu. Rend le nombre de contenus rangés. */
export async function rangerContenus(
  canal: { id: string; reseau: Parameters<typeof cleDuContenu>[0] },
  contenus: readonly ContenuLu[],
  maintenant: Date,
): Promise<number> {
  const parCle = new Map<string, ContenuLu>();
  for (const c of contenus) {
    const cle = cleDuContenu(canal.reseau, c.url);
    if (cle && c.publieLe <= maintenant) parCle.set(cle, c);
  }
  const deja = new Map(
    (await prisma.resultatPost.findMany({ where: { canalId: canal.id, cle: { in: [...parCle.keys()] } }, select: { cle: true, vuesParJour: true } })).map((r) => [
      r.cle,
      r.vuesParJour,
    ]),
  );
  for (const [cle, c] of parCle) {
    const connus = Object.fromEntries(CHIFFRES.filter((n) => c[n] !== null).map((n) => [n, c[n]]));
    const commun = {
      url: c.url,
      texte: c.texte.slice(0, 2000),
      publieLe: c.publieLe,
      releveLe: maintenant,
      vuesParJour: suivreVues(deja.get(cle), c.vues, maintenant),
      ...connus,
    };
    await prisma.resultatPost.upsert({
      where: { canalId_cle: { canalId: canal.id, cle } },
      create: { canalId: canal.id, cle, ...commun },
      update: commun,
    });
  }
  return parCle.size;
}

const SchemaPostsTikTok = z.array(
  z.object({
    url: z.string().max(300),
    texte: z.string(),
    date: z.string(),
    vues: z.number().int().min(0),
    jaime: z.number().int().min(0),
    commentaires: z.number().int().min(0),
  }),
).max(100);

/** Vidéos lues par le poste dans « Publications » de TikTok Studio. */
export async function rangerPostsTikTok(canalId: string, brut: unknown, maintenant: Date): Promise<number> {
  const lus = SchemaPostsTikTok.safeParse(brut);
  if (!lus.success) return 0;
  const limite = maintenant.getTime() - JOURS_SUIVIS * 86_400_000;
  const contenus = lus.data.flatMap((p): ContenuLu[] => {
    const publieLe = dateTikTok(p.date, cleDuContenu("TIKTOK", p.url) ?? "", maintenant);
    if (!publieLe || publieLe.getTime() < limite) return [];
    return [{ url: p.url, texte: p.texte, publieLe, vues: p.vues, jaime: p.jaime, commentaires: p.commentaires, portee: null, partages: null, enregistrements: null }];
  });
  return rangerContenus({ id: canalId, reseau: "TIKTOK" }, contenus, maintenant);
}
