/**
 * Ce qu'un canal « site web » garde, chiffré, dans `Canal.configChiffree`
 * (contrat, section 23) : l'accord Search Console du site, et les réglages de
 * son blog. Les deux vivent dans le même bloc et s'écrivent l'un sans l'autre :
 * relier Search Console ne touche jamais au blog, et inversement.
 *
 *   lireConfigSite      le bloc d'un canal (vide s'il n'y en a pas)
 *   modifierConfigSite  change une partie du bloc, dans une transaction
 */
import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { chiffrer, dechiffrer } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";

const SchemaRecherche = z.object({
  /** Jeton de renouvellement Google (lecture seule de Search Console). */
  jeton: z.string().min(10),
  /** Propriété Search Console du site : `sc-domain:exemple.ch` ou `https://www.exemple.ch/`. */
  propriete: z.string().min(1),
  /** ISO 8601. */
  connecteLe: z.string(),
  /** Vrai : Google a dit que l'accord n'est plus valable, il faut le redonner. */
  aRefaire: z.boolean().optional(),
});
export type AccordRecherche = z.infer<typeof SchemaRecherche>;

const SchemaBlog = z.object({
  /** Adresse publique de la rubrique sur le site, sans barre finale : `https://exemple.ch/actualites`. */
  adresse: z.string().url(),
  /** Nom du site, montré dans le titre des pages. */
  nomSite: z.string().max(80).optional(),
  /** Gabarit de la page d'un article (HTML du site, avec les repères du Planner). */
  gabaritArticle: z.string().max(200_000).optional(),
  /** Gabarit de la page qui liste les articles. */
  gabaritListe: z.string().max(200_000).optional(),
  /** ISO 8601. */
  activeLe: z.string(),
});
export type ReglagesBlog = z.infer<typeof SchemaBlog>;

/** Connexion à l'administration d'un site WordPress (section 81). La clé est un mot de passe d'application. */
const SchemaWordpress = z.object({
  origine: z.string().url(),
  utilisateur: z.string().min(1).max(200),
  cle: z.string().min(1).max(200),
  /** Nom du compte, lu sur le site. */
  compte: z.string().max(120),
  arrivee: z.enum(["brouillon", "publie"]),
  connecteLe: z.string(),
  verifieLe: z.string(),
  /** Vrai : WordPress a refusé la clé, il faut la refaire. */
  aRefaire: z.boolean().optional(),
});

/** Site trouvé dans le compte Netlify de l'agence (section 83). La clé, commune aux sites, est rangée à part. */
const SchemaNetlify = z.object({ siteId: z.string().min(1).max(80), nom: z.string().max(120), connecteLe: z.string(), verifieLe: z.string() });

const SchemaConfigSite = z.object({
  v: z.literal(1),
  type: z.literal("site"),
  recherche: SchemaRecherche.optional(),
  blog: SchemaBlog.optional(),
  wordpress: SchemaWordpress.optional(),
  netlify: SchemaNetlify.optional(),
});
export type ConfigSite = z.infer<typeof SchemaConfigSite>;

const VIDE: ConfigSite = { v: 1, type: "site" };

/** Le bloc rangé dans un canal « site web » ; bloc vide s'il est absent ou illisible. */
export function lireConfigSite(configChiffree: string | null | undefined): ConfigSite {
  if (!configChiffree) return VIDE;
  try {
    const lu = SchemaConfigSite.safeParse(JSON.parse(dechiffrer(configChiffree)));
    return lu.success ? lu.data : VIDE;
  } catch {
    return VIDE;
  }
}

function ecrire(config: ConfigSite): string | null {
  return config.recherche || config.blog || config.wordpress || config.netlify ? chiffrer(JSON.stringify(config)) : null;
}

/**
 * La façon de publier d'un site suit son blog (ou sa connexion WordPress) :
 * réglé, le Planner met les articles en ligne lui-même (SITE) ; retiré, le site revient à la main. Un
 * site réglé autrement (simulation) et sans blog n'est pas touché.
 */
function faconDePublier(actuelle: string, blogRegle: boolean): Prisma.CanalUpdateInput {
  if (blogRegle) return actuelle === "SITE" ? {} : { fournisseur: "SITE", statutConnexion: "CONNECTE" };
  return actuelle === "SITE" ? { fournisseur: "MANUEL" } : {};
}

/**
 * Change une partie du bloc d'un canal « site web ». Le bloc est relu sous
 * verrou : deux changements simultanés ne s'écrasent pas. Rend le bloc écrit,
 * ou null si le canal n'existe pas ou n'est pas un site.
 */
export async function modifierConfigSite(
  canalId: string,
  changer: (config: ConfigSite) => ConfigSite,
): Promise<ConfigSite | null> {
  return prisma.$transaction(async (tx) => {
    const lignes = await tx.$queryRaw<{ configChiffree: string | null; reseau: string; fournisseur: string }[]>`
      SELECT "configChiffree", "reseau"::text AS "reseau", "fournisseur"::text AS "fournisseur" FROM "canaux" WHERE "id" = ${canalId} FOR UPDATE`;
    const ligne = lignes[0];
    if (!ligne || ligne.reseau !== "SITE_WEB") return null;
    const suivant = changer(lireConfigSite(ligne.configChiffree));
    await tx.canal.update({
      where: { id: canalId },
      data: { configChiffree: ecrire(suivant), ...faconDePublier(ligne.fournisseur, Boolean(suivant.blog || suivant.wordpress)) },
    });
    return suivant;
  });
}
