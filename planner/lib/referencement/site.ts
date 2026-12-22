/**
 * Lire les pages publiques d'un site (contrat, section 82), comme un visiteur :
 * https, adresse publique vérifiée, renvois revérifiés, taille bornée.
 */
import { ErreurMetier } from "@planner/lib/erreurs";
import { lireAdresse, ouvrir, telechargerParDefaut } from "@planner/lib/medias/import-url";
import { decoder, memeAdresse } from "@planner/lib/referencement/page";

export interface PagePublique {
  /** 0 : pas de réponse. */
  statut: number;
  /** Adresse d'arrivée, après les renvois. */
  arrivee: string;
  corps: string;
}
export type LireAdresse = (adresse: string) => Promise<PagePublique>;

const TAILLE_MAX = 4 * 1024 * 1024;

export const lirePublique: LireAdresse = async (adresse) => {
  let statut = 0;
  let arrivee = adresse;
  try {
    const { corps } = await ouvrir(lireAdresse(adresse), {
      telecharger: async (url, ip) => {
        const r = await telechargerParDefaut(url, ip);
        statut = r.statut;
        arrivee = url.toString();
        return r;
      },
    });
    const morceaux: Buffer[] = [];
    let taille = 0;
    for await (const m of corps as AsyncIterable<Buffer>) {
      taille += m.length;
      if (taille > TAILLE_MAX) {
        corps.destroy();
        break;
      }
      morceaux.push(m);
    }
    return { statut, arrivee, corps: Buffer.concat(morceaux).toString("utf8") };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) return { statut: 0, arrivee, corps: "" };
    return { statut: statut === 200 ? 0 : statut, arrivee, corps: "" };
  }
};

/** Exécute par petits groupes : le site du client n'est jamais bousculé. */
export async function parGroupes<T, R>(liste: readonly T[], nombre: number, faire: (x: T) => Promise<R>): Promise<R[]> {
  const rendus: R[] = new Array(liste.length);
  let suivant = 0;
  await Promise.all(
    Array.from({ length: Math.min(nombre, liste.length) }, async () => {
      while (suivant < liste.length) {
        const i = suivant++;
        rendus[i] = await faire(liste[i]);
      }
    }),
  );
  return rendus;
}

const adressesDe = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map((m) => decoder(m[1]));

/** Les pages annoncées dans le plan du site (sitemap) : pages, produits, puis articles ; jamais les rubriques ni les étiquettes. */
export async function pagesDuPlan(origine: string, lire: LireAdresse): Promise<string[]> {
  const hote = memeAdresse(origine);
  let plan = await lire(`${origine}/sitemap_index.xml`);
  if (plan.statut !== 200 || !plan.corps.includes("<loc>")) plan = await lire(`${origine}/sitemap.xml`);
  if (plan.statut !== 200) return [];
  const duSite = (a: string) => a.startsWith("https://") && memeAdresse(a).split("/")[0] === hote.split("/")[0];
  const premieres = adressesDe(plan.corps).filter(duSite);
  if (!/<sitemapindex/i.test(plan.corps)) return premieres;
  const rang = (a: string) => (/page/.test(a) ? 0 : /produ/.test(a) ? 1 : /post/.test(a) ? 2 : 3);
  const sous = premieres
    .filter((a) => !/(categor|_cat|tag|author|auteur|attribute|pa_|image|video|elementor|template)/i.test(new URL(a).pathname))
    .sort((a, b) => rang(a) - rang(b))
    .slice(0, 6);
  return (await parGroupes(sous, 3, lire)).flatMap((p) => (p.statut === 200 ? adressesDe(p.corps) : [])).filter(duSite);
}
