/**
 * PageSpeed Insights (contrat, section 88) : les quatre notes d'une page, sur
 * mobile et sur ordinateur, et ce que Google indique de corriger. Une seule clé
 * pour l'agence, gratuite, chiffrée dans `Reglage` (`pagespeed:cle`). Elle ne
 * donne accès à aucune donnée : elle sert seulement à compter les demandes.
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { chiffrer, dechiffrer } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estAdmin, type Acteur } from "@planner/lib/permissions";
import type { MesureVitesse } from "@planner/lib/referencement/regles";

export const CLE_PAGESPEED = "pagespeed:cle";
const API = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const DELAI_MS = 90_000;
const CATEGORIES = { performance: "performance", accessibilite: "accessibility", pratiques: "best-practices", seo: "seo" } as const;

export async function lireClePageSpeed(): Promise<string | null> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_PAGESPEED }, select: { valeur: true } });
  if (!ligne) return null;
  try {
    return dechiffrer(ligne.valeur) || null;
  } catch {
    return null;
  }
}

export const clePageSpeedPrete = async () => (await lireClePageSpeed()) !== null;

/** Range la clé de l'agence, après un vrai essai chez Google. */
export async function rangerClePageSpeed(acteur: Acteur, saisie: string, requeteur: typeof fetch = fetch): Promise<void> {
  if (acteur.type !== "utilisateur" || !estAdmin(acteur)) throw new ErreurAcces("interdit", "La clé PageSpeed se donne par un administrateur.");
  const cle = saisie.trim();
  if (!/^[\w-]{30,80}$/.test(cle)) throw new ErreurMetier("Ce n'est pas une clé Google : c'est un seul mot d'une quarantaine de caractères, qui commence en général par « AIza ».");
  const essai = await mesurerPage(cle, "https://www.google.com/", "ordinateur", requeteur);
  if (essai.erreur) throw new ErreurMetier(essai.erreur);
  const valeur = chiffrer(cle);
  await prisma.reglage.upsert({ where: { cle: CLE_PAGESPEED }, create: { cle: CLE_PAGESPEED, valeur, majParId: acteur.id }, update: { valeur, majParId: acteur.id } });
  await audit("pagespeed.cle", { userId: acteur.id, entite: "Reglage", entiteId: CLE_PAGESPEED });
}

const Audit = z.object({
  title: z.string().catch(""),
  score: z.number().nullable().catch(null),
  displayValue: z.string().optional().catch(undefined),
  details: z.object({ items: z.array(z.record(z.string(), z.unknown())).optional() }).passthrough().optional().catch(undefined),
});
const Reponse = z.object({
  lighthouseResult: z.object({
    runtimeError: z.object({ code: z.string().optional(), message: z.string().optional() }).optional(),
    categories: z.record(z.string(), z.object({ score: z.number().nullable(), auditRefs: z.array(z.object({ id: z.string(), weight: z.number().catch(0), group: z.string().optional() })) })),
    audits: z.record(z.string(), Audit),
  }),
});

/** L'endroit concerné, en court : l'adresse d'un fichier ou le début d'un élément de la page. */
function element(item: Record<string, unknown>): string | null {
  const noeud = item.node as { snippet?: unknown } | undefined;
  const brut = [item.url, item.source, noeud?.snippet].find((v): v is string => typeof v === "string" && v.length > 0);
  return brut ? brut.slice(0, 220) : null;
}

/** Lit la réponse de Google. Fonction pure. */
export function lireMesure(json: unknown, adresse: string, appareil: MesureVitesse["appareil"]): MesureVitesse {
  const vide = { adresse, appareil, performance: null, accessibilite: null, pratiques: null, seo: null, aCorriger: [] };
  const lu = Reponse.safeParse(json);
  if (!lu.success) return { ...vide, erreur: "Google n'a pas rendu de mesure lisible pour cette page." };
  const { categories, audits, runtimeError } = lu.data.lighthouseResult;
  if (runtimeError?.code && runtimeError.code !== "NO_ERROR") return { ...vide, erreur: `Google n'a pas pu mesurer la page (${runtimeError.code}).` };
  const sur100 = (cle: string) => (categories[cle]?.score == null ? null : Math.round(categories[cle].score * 100));
  const vus = new Set<string>();
  const aCorriger: MesureVitesse["aCorriger"] = [];
  for (const cle of Object.values(CATEGORIES)) {
    const c = categories[cle];
    if (!c || c.score === 1) continue;
    for (const { id, group } of c.auditRefs) {
      const a = audits[id];
      // Les mesures elles-mêmes (LCP, CLS…) ne se corrigent pas : ce sont leurs causes qui se corrigent.
      if (!a || vus.has(id) || group === "metrics" || group === "hidden" || a.score === null || a.score >= 0.9) continue;
      vus.add(id);
      aCorriger.push({ code: id, titre: a.title, gain: a.displayValue ?? null, elements: [...new Set((a.details?.items ?? []).flatMap((i) => element(i) ?? []))].slice(0, 5) });
    }
  }
  return {
    adresse,
    appareil,
    performance: sur100(CATEGORIES.performance),
    accessibilite: sur100(CATEGORIES.accessibilite),
    pratiques: sur100(CATEGORIES.pratiques),
    seo: sur100(CATEGORIES.seo),
    aCorriger: aCorriger.slice(0, 25),
    erreur: null,
  };
}

export async function mesurerPage(cle: string, adresse: string, appareil: MesureVitesse["appareil"], requeteur: typeof fetch = fetch): Promise<MesureVitesse> {
  const u = new URL(API);
  u.searchParams.set("url", adresse);
  u.searchParams.set("strategy", appareil === "mobile" ? "mobile" : "desktop");
  u.searchParams.set("locale", "fr");
  for (const c of Object.values(CATEGORIES)) u.searchParams.append("category", c);
  const echec = (erreur: string): MesureVitesse => ({ adresse, appareil, performance: null, accessibilite: null, pratiques: null, seo: null, aCorriger: [], erreur });
  try {
    // La clé voyage dans l'en-tête : jamais dans une adresse qui pourrait être notée quelque part.
    const r = await requeteur(u, { headers: { "x-goog-api-key": cle }, signal: AbortSignal.timeout(DELAI_MS) });
    if (r.ok) return lireMesure(await r.json().catch(() => null), adresse, appareil);
    if (r.status === 400 || r.status === 403) return echec("Google refuse la clé PageSpeed : vérifie que « PageSpeed Insights API » est activée dans le même projet que la clé.");
    if (r.status === 429) return echec("Google a reçu trop de demandes PageSpeed aujourd'hui.");
    return echec("Google n'a pas pu mesurer la page : réessaie plus tard.");
  } catch {
    return echec("Google a mis trop de temps à mesurer la page : réessaie plus tard.");
  }
}
