/**
 * Où est hébergé le site d'un client, et comment l'agent peut y travailler
 * (contrat, section 64). Fichier pur : plateformes, voies d'accès, détection.
 */
import { z } from "zod";

export const PLATEFORMES = [
  { cle: "wordpress", libelle: "WordPress" },
  { cle: "wix", libelle: "Wix" },
  { cle: "netlify", libelle: "Netlify" },
  { cle: "vercel", libelle: "Vercel" },
  { cle: "webflow", libelle: "Webflow" },
  { cle: "shopify", libelle: "Shopify" },
  { cle: "squarespace", libelle: "Squarespace" },
  { cle: "jimdo", libelle: "Jimdo" },
  { cle: "autre", libelle: "Autre" },
  { cle: "inconnu", libelle: "Pas encore connu" },
] as const;
export type Plateforme = (typeof PLATEFORMES)[number]["cle"];

/** Comment l'agent entre sur le site. Aucun mot de passe n'est rangé ici. */
export const ACCES = [
  { cle: "aucun", libelle: "Pas encore d'accès", aide: "L'agent lit le site et Search Console, mais ne modifie rien." },
  { cle: "fenetre", libelle: "Fenêtre connectée", aide: "Une fenêtre du poste reste connectée à l'administration du site (WordPress, Wix…)." },
  { cle: "automatique", libelle: "Accès automatique", aide: "Une clé donnée par l'hébergeur (Netlify, Vercel, mot de passe d'application WordPress…)." },
  { cle: "agence", libelle: "Code chez l'agence", aide: "Le site est dans les dossiers de l'agence et se met en ligne d'ici." },
] as const;
export type Acces = (typeof ACCES)[number]["cle"];

export const NOTE_MAX = 600;

export const SchemaHebergement = z.object({
  plateforme: z.enum(PLATEFORMES.map((p) => p.cle) as [Plateforme, ...Plateforme[]]),
  /** Vrai : la plateforme a été reconnue sur le site, pas choisie par une personne. */
  detectee: z.boolean(),
  acces: z.enum(ACCES.map((a) => a.cle) as [Acces, ...Acces[]]),
  /** Adresse de l'administration (https://exemple.ch/wp-admin, app.netlify.com/sites/…). */
  administration: z.string().trim().url().max(300).or(z.literal("")),
  /** Ce qu'il faut savoir pour y entrer, sans aucun mot de passe. */
  note: z.string().trim().max(NOTE_MAX),
  /** Dernière détection, ISO 8601. */
  verifieLe: z.string().nullable(),
  modifieLe: z.string(),
  modifiePar: z.string(),
});
export type Hebergement = z.infer<typeof SchemaHebergement>;

export const libellePlateforme = (cle: Plateforme) => PLATEFORMES.find((p) => p.cle === cle)?.libelle ?? cle;
export const libelleAcces = (cle: Acces) => ACCES.find((a) => a.cle === cle)?.libelle ?? cle;

/** Adresse d'administration habituelle d'une plateforme, quand elle se déduit du site. */
export function administrationParDefaut(plateforme: Plateforme, site: string): string {
  try {
    const origine = new URL(site).origin;
    if (plateforme === "wordpress") return `${origine}/wp-admin/`;
    if (plateforme === "shopify") return `${origine}/admin`;
  } catch {
    // adresse illisible : rien à proposer
  }
  if (plateforme === "wix") return "https://manage.wix.com/";
  if (plateforme === "netlify") return "https://app.netlify.com/";
  if (plateforme === "vercel") return "https://vercel.com/dashboard";
  return "";
}

/**
 * Reconnaît la plateforme d'après les en-têtes et la page d'accueil. Les
 * outils de construction (WordPress, Wix…) passent avant les hébergeurs
 * (Netlify, Vercel) : un WordPress servi derrière un relais reste un WordPress.
 */
export function detecterPlateforme(entetes: Record<string, string>, html: string): Plateforme {
  const e = (nom: string) => entetes[nom.toLowerCase()] ?? "";
  const page = html.slice(0, 400_000);
  if (/wp-content\/|wp-includes\/|<meta[^>]+generator[^>]+wordpress/i.test(page) || /wordpress/i.test(e("x-powered-by")) || /api\.w\.org/i.test(e("link"))) return "wordpress";
  if (e("x-wix-request-id") || /static\.parastorage\.com|static\.wixstatic\.com|<meta[^>]+generator[^>]+wix\.com/i.test(page)) return "wix";
  if (/cdn\.shopify\.com|Shopify\.theme/i.test(page) || e("x-shopid")) return "shopify";
  if (/data-wf-site=|website-files\.com|<meta[^>]+generator[^>]+webflow/i.test(page)) return "webflow";
  if (/squarespace/i.test(e("server")) || /static1\.squarespace\.com/i.test(page)) return "squarespace";
  if (/jimdo/i.test(page.slice(0, 50_000)) && /jimdo(cdn|free|site)/i.test(page)) return "jimdo";
  if (/netlify/i.test(e("server")) || e("x-nf-request-id")) return "netlify";
  if (e("x-vercel-id") || /vercel/i.test(e("server"))) return "vercel";
  return "inconnu";
}

/** Voie d'accès conseillée pour une plateforme, tant que personne n'en a choisi une. */
export function accesConseille(plateforme: Plateforme): Acces {
  if (plateforme === "netlify" || plateforme === "vercel") return "automatique";
  if (plateforme === "wordpress" || plateforme === "wix" || plateforme === "webflow" || plateforme === "shopify") return "fenetre";
  return "aucun";
}
