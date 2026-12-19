/**
 * Relevé des sites par Bing Webmaster Tools (contrat, section 28).
 *
 * Chaque nuit, avec le reste des statistiques, le Planner lit chez Bing les
 * chiffres des sites web qui sont vérifiés dans le compte Bing de l'agence. Une
 * seule clé API (BING_WEBMASTER_API_KEY, côté serveur, voir
 * docs/CONNEXION-BING.md) donne accès à tous ces sites : pas de liaison à faire
 * site par site. Un site dont le domaine correspond à un site vérifié est lu ;
 * les autres sont ignorés.
 *
 * Bing vit à côté de Google, jamais mélangé : ses chiffres vont dans leur propre
 * casier (lib/bing/stockage.ts), pas dans `ReleveCanal` où un site garde déjà
 * ses chiffres Search Console. Aucune donnée n'est inventée : sans clé, ou si un
 * site n'est pas dans le compte Bing, rien n'est rangé pour lui.
 */
import { prisma } from "@planner/lib/db";
import { ErreurMetier } from "@planner/lib/erreurs";
import { enParallele } from "@planner/lib/parallele";
import { whereMarques, type Acteur } from "@planner/lib/permissions";
import { domaineDe } from "@planner/lib/recherche/api";
import { chiffresParJourBing, ErreurBing, motsClesBing, sitesVerifies, type Requeteur, type SiteBing } from "@planner/lib/bing/api";
import { garderBing, oublierBing } from "@planner/lib/bing/stockage";
import { cleDuJour, decalerJour } from "@planner/lib/statistiques/calcul";

/** Jours gardés dans le casier Bing (Bing en rend environ six mois). */
const JOURS_GARDES = 180;
/** Mots-clés gardés par site. */
const MOTS_GARDES = 25;
const EN_PARALLELE = 4;

/** La clé API Bing Webmaster du serveur, ou null si elle n'est pas réglée. */
export function cleBing(): string | null {
  const brut = process.env.PLANNER_BING_WEBMASTER_API_KEY ?? process.env.apikey;
  const cle = brut?.trim();
  return cle ? cle : null;
}

export interface ResumeBing {
  /** La clé API est-elle réglée sur ce serveur ? */
  regle: boolean;
  /** Sites lus chez Bing. */
  releves: number;
  echecs: { canalId: string; libelle: string; motif: string }[];
}

/** Le site vérifié du compte dont le domaine correspond, la racine la plus courte d'abord. */
function siteCorrespondant(parDomaine: Map<string, SiteBing[]>, canal: { urlPublique: string | null; libelle: string; siteWeb: string | null }): string | null {
  for (const valeur of [canal.urlPublique, canal.siteWeb, canal.libelle]) {
    const domaine = domaineDe(valeur);
    const sites = domaine ? parDomaine.get(domaine) : undefined;
    if (sites && sites.length > 0) return sites[0].url;
  }
  return null;
}

/**
 * Relève les sites web présents dans le compte Bing Webmaster. Sans clé, rien
 * n'est fait. Un site qui échoue est noté sans arrêter les autres.
 */
export async function releverBing(
  options: { acteur?: Acteur; marqueId?: string | null; canalId?: string },
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<ResumeBing> {
  const cle = cleBing();
  if (!cle) return { regle: false, releves: 0, echecs: [] };

  const resume: ResumeBing = { regle: true, releves: 0, echecs: [] };

  let verifies: SiteBing[];
  try {
    verifies = await sitesVerifies(cle, requeteur);
  } catch (erreur) {
    const motif =
      erreur instanceof ErreurBing && erreur.code === "CLE_REFUSEE"
        ? "Bing n'accepte pas la clé API (BING_WEBMASTER_API_KEY) : vérifie-la dans Bing Webmaster Tools."
        : "Bing n'a pas répondu à la liste des sites.";
    resume.echecs.push({ canalId: "", libelle: "Bing Webmaster", motif });
    return resume;
  }

  // Les sites vérifiés, rangés par domaine (racine la plus courte d'abord).
  const parDomaine = new Map<string, SiteBing[]>();
  for (const site of verifies) {
    if (!site.verifie) continue;
    const domaine = domaineDe(site.url);
    if (!domaine) continue;
    const liste = parDomaine.get(domaine) ?? [];
    liste.push(site);
    liste.sort((a, b) => a.url.length - b.url.length);
    parDomaine.set(domaine, liste);
  }

  const sites = await prisma.canal.findMany({
    where: {
      reseau: "SITE_WEB",
      actif: true,
      ...(options.marqueId ? { marqueId: options.marqueId } : {}),
      ...(options.canalId ? { id: options.canalId } : {}),
      marque: { AND: [{ archive: false }, options.acteur ? whereMarques(options.acteur, maintenant) : {}] },
    },
    select: { id: true, libelle: true, urlPublique: true, marque: { select: { siteWeb: true } } },
    orderBy: { createdAt: "asc" },
  });

  const limiteJour = decalerJour(cleDuJour(maintenant), -JOURS_GARDES);
  await enParallele(sites, EN_PARALLELE, async (site) => {
    const siteUrl = siteCorrespondant(parDomaine, { urlPublique: site.urlPublique, libelle: site.libelle, siteWeb: site.marque.siteWeb });
    if (!siteUrl) {
      // Pas dans le compte Bing : on oublie un éventuel ancien casier plutôt que de montrer de vieux chiffres.
      await oublierBing(site.id).catch(() => undefined);
      return;
    }
    try {
      const [parJour, mots] = await Promise.all([
        chiffresParJourBing(cle, siteUrl, requeteur),
        motsClesBing(cle, siteUrl, MOTS_GARDES, requeteur).catch(() => []),
      ]);
      const jours: Record<string, { clics: number; impressions: number }> = {};
      for (const j of parJour) {
        if (j.jour >= limiteJour) jours[j.jour] = { clics: j.clics, impressions: j.impressions };
      }
      await garderBing(site.id, { siteUrl, jours, mots, majLe: maintenant.toISOString() });
      resume.releves++;
    } catch (erreur) {
      resume.echecs.push({
        canalId: site.id,
        libelle: site.libelle,
        motif: erreur instanceof Error ? erreur.message : "Erreur inconnue.",
      });
    }
  });
  return resume;
}

/**
 * Bouton « Synchroniser » d'un site (onglet Canaux) : le même relevé, pour ce site
 * seul et tout de suite. Rend faux si le site n'est pas vérifié dans le compte Bing.
 */
export async function synchroniserSite(
  acteur: Acteur,
  site: { marqueId: string; canalId: string },
  requeteur: Requeteur = fetch,
  maintenant: Date = new Date(),
): Promise<boolean> {
  const resume = await releverBing({ acteur, ...site }, requeteur, maintenant);
  if (!resume.regle) throw new ErreurMetier("La clé Bing Webmaster n'est pas réglée sur le Planner : rien n'a été lu.");
  if (resume.echecs.length > 0) throw new ErreurMetier(`Les chiffres Bing n'ont pas été lus. ${resume.echecs[0].motif}`);
  return resume.releves > 0;
}
