/**
 * Réglages du blog d'un canal « site web » (contrat, section 24) : où vit la
 * rubrique sur le site, et avec quels gabarits ses pages sont fabriquées.
 *
 *   etatBlog       ce que montre la fiche du client
 *   reglerBlog     règle (ou corrige) le blog d'un site
 *   arreterBlog    retire le blog : ses pages ne sont plus servies
 *   regleDeRelais  la règle à poser une fois sur le site du client
 *
 * Réservé à l'équipe, avec le droit d'écrire chez le client.
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { defautsGabaritArticle, defautsGabaritListe } from "@planner/lib/blog/gabarit";
import { urlApplication } from "@planner/lib/config";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estEquipe, exigerAccesMarque, type Acteur } from "@planner/lib/permissions";
import { domaineDe } from "@planner/lib/recherche/api";
import { hebergementsDesSites } from "@planner/lib/hebergement";
import { lireConfigSite, modifierConfigSite, type ReglagesBlog } from "@planner/lib/site/config";

/** Taille maximale d'un gabarit (le HTML d'une page de site tient largement dedans). */
export const GABARIT_MAX = 200_000;

export interface EtatBlog {
  /** Adresse publique de la rubrique, sans barre finale. */
  adresse: string;
  nomSite: string | null;
  /** Gabarits du site, tels qu'ils sont enregistrés (vides : pages de base du Planner). */
  gabaritArticle: string;
  gabaritListe: string;
}

export function etatBlog(configChiffree: string | null | undefined): EtatBlog | null {
  const blog = lireConfigSite(configChiffree).blog;
  if (!blog) return null;
  return {
    adresse: blog.adresse,
    nomSite: blog.nomSite ?? null,
    gabaritArticle: blog.gabaritArticle ?? "",
    gabaritListe: blog.gabaritListe ?? "",
  };
}

const SchemaSaisie = z.object({
  adresse: z.string().trim().min(1).max(300),
  nomSite: z.string().trim().max(80).optional(),
  gabaritArticle: z.string().max(GABARIT_MAX).optional(),
  gabaritListe: z.string().max(GABARIT_MAX).optional(),
});
export type SaisieBlog = z.input<typeof SchemaSaisie>;

/**
 * L'adresse de la rubrique, remise en forme : https, sans barre finale, sans
 * question ni ancre. Lève `ErreurMetier` si elle ne désigne pas une rubrique.
 */
export function adresseDeRubrique(saisie: string): string {
  const brute = saisie.trim();
  let lue: URL;
  try {
    lue = new URL(/^https?:\/\//i.test(brute) ? brute : `https://${brute}`);
  } catch {
    throw new ErreurMetier("L'adresse de la rubrique n'est pas lisible. Exemple : https://exemple.ch/actualites");
  }
  if (lue.protocol !== "https:") throw new ErreurMetier("L'adresse de la rubrique doit commencer par https://.");
  const chemin = lue.pathname.replace(/\/+$/, "");
  if (!chemin) {
    throw new ErreurMetier(
      "Indique la rubrique du site où vivront les articles, pas l'accueil du site. Exemple : https://exemple.ch/actualites",
    );
  }
  if (!/^(\/[a-z0-9][a-z0-9._-]*)+$/i.test(chemin)) {
    throw new ErreurMetier("L'adresse de la rubrique ne doit contenir que des lettres sans accent, des chiffres et des tirets. Exemple : https://exemple.ch/actualites");
  }
  return `https://${lue.host.toLowerCase()}${chemin}`;
}

async function exigerCanalSite(acteur: Acteur, canalId: string) {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Cette action est réservée à l'équipe.");
  const canal = await prisma.canal.findUnique({
    where: { id: canalId },
    select: { id: true, marqueId: true, reseau: true, libelle: true, urlPublique: true, marque: { select: { siteWeb: true, nom: true } } },
  });
  if (!canal || canal.reseau !== "SITE_WEB") throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, "ecriture");
  return { canal, acteur };
}

/**
 * Règle ou corrige le blog d'un site. La rubrique doit être sur le domaine du
 * site ; un gabarit rempli doit porter ses repères. Rend les réglages écrits.
 */
export async function reglerBlog(acteur: Acteur, canalId: string, saisie: SaisieBlog, maintenant: Date = new Date()): Promise<ReglagesBlog> {
  const { canal } = await exigerCanalSite(acteur, canalId);
  const lu = SchemaSaisie.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier("Les réglages du blog ne sont pas lisibles (un gabarit est peut-être trop long).");

  if ((await hebergementsDesSites([canal.id])).get(canal.id)?.plateforme === "wordpress") {
    throw new ErreurMetier("Ce site est un WordPress : ses articles passent par le bouton « Connecter WordPress », pas par ce blog.");
  }
  const adresse = adresseDeRubrique(lu.data.adresse);
  const domaineSite = domaineDe(canal.urlPublique) ?? domaineDe(canal.marque.siteWeb) ?? domaineDe(canal.libelle);
  const domaineRubrique = domaineDe(adresse);
  if (domaineSite && domaineRubrique !== domaineSite) {
    throw new ErreurMetier(`La rubrique doit être sur le site de ce canal (${domaineSite}), pas sur ${domaineRubrique ?? "un autre site"}.`);
  }
  const gabaritArticle = lu.data.gabaritArticle?.trim() ? lu.data.gabaritArticle : undefined;
  const gabaritListe = lu.data.gabaritListe?.trim() ? lu.data.gabaritListe : undefined;
  const defauts = [...(gabaritArticle ? defautsGabaritArticle(gabaritArticle) : []), ...(gabaritListe ? defautsGabaritListe(gabaritListe) : [])];
  if (defauts.length > 0) throw new ErreurMetier(defauts.join(" "));

  let ecrit: ReglagesBlog | null = null;
  const config = await modifierConfigSite(canal.id, (actuelle) => {
    ecrit = {
      adresse,
      nomSite: lu.data.nomSite || undefined,
      gabaritArticle,
      gabaritListe,
      activeLe: actuelle.blog?.activeLe ?? maintenant.toISOString(),
    };
    return { ...actuelle, blog: ecrit };
  });
  if (!config?.blog) throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await audit("canal.blog_regle", {
    userId: acteur.type === "utilisateur" ? acteur.id : undefined,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle, adresse, gabaritArticle: Boolean(gabaritArticle), gabaritListe: Boolean(gabaritListe) },
  });
  return config.blog;
}

/** Retire le blog d'un site : le Planner ne sert plus ses pages. Les articles restent dans le Planner. */
export async function arreterBlog(acteur: Acteur, canalId: string): Promise<void> {
  const { canal } = await exigerCanalSite(acteur, canalId);
  await modifierConfigSite(canal.id, (actuelle) => ({ ...actuelle, blog: undefined }));
  await audit("canal.blog_arrete", {
    userId: acteur.type === "utilisateur" ? acteur.id : undefined,
    entite: "Canal",
    entiteId: canal.id,
    metadata: { marqueId: canal.marqueId, libelle: canal.libelle },
  });
}

export interface RegleDeRelais {
  /** Adresse du Planner que le site relaie. */
  source: string;
  /** Ligne à ajouter au fichier `_redirects` d'un site hébergé chez Netlify. */
  netlify: string;
  /** Bloc à ajouter aux `rewrites` du `vercel.json` d'un site hébergé chez Vercel. */
  vercel: string;
}

/**
 * La règle à poser une fois sur le site du client pour qu'il montre le blog
 * sous sa propre adresse. Elle ne contient aucun secret.
 */
export function regleDeRelais(canalId: string, adresseRubrique: string, planner: string = urlApplication()): RegleDeRelais {
  const chemin = new URL(adresseRubrique).pathname.replace(/\/+$/, "");
  const source = `${planner.replace(/\/+$/, "")}/blog/${canalId}`;
  return {
    source,
    netlify: [`${chemin}  ${source}  200!`, `${chemin}/*  ${source}/:splat  200!`].join("\n"),
    vercel: JSON.stringify(
      {
        rewrites: [
          { source: chemin, destination: source },
          { source: `${chemin}/:chemin*`, destination: `${source}/:chemin*` },
        ],
      },
      null,
      2,
    ),
  };
}
