/**
 * Relevé d'un site web par Search Console (contrat, section 27).
 *
 * Chaque nuit, pour les sites reliés à Search Console, le Planner lit les
 * chiffres jour par jour chez Google et les range dans `ReleveCanal`, comme les
 * autres comptes, sans rien changer au schéma :
 *   - clics (visites venues de la recherche)  → `vuesJour`  (comptés dans « Vues » et « Clics »)
 *   - impressions (fois où le site est apparu) → `portee`    (comptées dans « Portée par jour »)
 *
 * Google corrige les derniers jours pendant deux ou trois jours et garde plus
 * d'un an d'historique : on relit donc une large fenêtre à chaque fois, et
 * `rangerParJour` n'écrit que les jours nouveaux ou corrigés.
 */
import { prisma } from "@planner/lib/db";
import type { Requeteur } from "@planner/lib/google/oauth";
import { enParallele } from "@planner/lib/parallele";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import { chiffresParJour } from "@planner/lib/recherche/api";
import { etatRecherche, jetonAccesRecherche } from "@planner/lib/recherche/connexion";
import { decalerJour } from "@planner/lib/statistiques/calcul";
import { rangerParJour, type ChiffresDuJour } from "@planner/lib/statistiques/rangement";

/** Jours d'historique Search Console relus à chaque relevé. */
const JOURS_HISTORIQUE_SITE = 95;
const EN_PARALLELE = 4;

export interface EchecSite {
  canalId: string;
  libelle: string;
  motif: string;
}

export interface ResumeSites {
  /** Sites reliés dont les chiffres ont été relus. */
  releves: number;
  echecs: EchecSite[];
}

/**
 * Relève les sites reliés à Search Console. Un site qui n'est pas relié est
 * ignoré ; un site qui échoue est noté sans arrêter les autres.
 */
export async function releverRechercheSites(
  options: { acteur?: Acteur; marqueId?: string | null },
  jour: string,
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<ResumeSites> {
  const sites = await prisma.canal.findMany({
    where: {
      reseau: "SITE_WEB",
      actif: true,
      ...(options.marqueId ? { marqueId: options.marqueId } : {}),
      marque: { AND: [{ archive: false }, options.acteur ? whereMarques(options.acteur, maintenant) : {}] },
    },
    select: { id: true, libelle: true, configChiffree: true },
    orderBy: { createdAt: "asc" },
  });

  const resume: ResumeSites = { releves: 0, echecs: [] };
  await enParallele(sites, EN_PARALLELE, async (site) => {
    if (etatRecherche(site.configChiffree).etat !== "RELIE") return;
    try {
      const { jeton, accord } = await jetonAccesRecherche(site.id, requeteur, maintenant);
      const parJour = await chiffresParJour(jeton, accord.propriete, decalerJour(jour, -JOURS_HISTORIQUE_SITE), jour, requeteur);
      const map = new Map<string, ChiffresDuJour>(parJour.map((j) => [j.jour, { vues: j.clics, portee: j.impressions }]));
      await rangerParJour(site.id, "RECHERCHE", map, maintenant);
      resume.releves++;
    } catch (erreur) {
      resume.echecs.push({ canalId: site.id, libelle: site.libelle, motif: erreur instanceof Error ? erreur.message : "Erreur inconnue." });
    }
  });
  return resume;
}
