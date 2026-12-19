/**
 * Préparation d'un e-mail du journal pour son aperçu dans les réglages.
 *
 * L'aperçu s'affiche dans un cadre isolé (attribut `sandbox` sans aucun
 * droit) : aucun script ne s'y exécute et un clic sur un lien n'y fait rien.
 * Les liens du message sont donc listés à part, pour pouvoir les ouvrir ou
 * les copier (en mode essai, le journal tient lieu de boîte de réception).
 *
 * Fichier pur.
 */
import type { LienEmail } from "@planner/lib/pilotage/types";

const LIENS_MAX = 20;

function decoder(texte: string): string {
  return texte
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function adresseWeb(valeur: string): string | null {
  try {
    const url = new URL(valeur);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Les liens http(s) d'un e-mail, sans doublon, avec leur libellé. */
export function extraireLiens(html: string): LienEmail[] {
  const liens: LienEmail[] = [];
  const vus = new Set<string>();
  const motif = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi;
  for (const trouve of html.matchAll(motif)) {
    const url = adresseWeb(decoder((trouve[1] ?? trouve[2] ?? "").trim()));
    if (!url || vus.has(url)) continue;
    vus.add(url);
    const libelle = decoder((trouve[3] ?? "").replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    liens.push({ libelle: libelle && libelle !== url ? libelle.slice(0, 120) : "Lien", url });
    if (liens.length >= LIENS_MAX) break;
  }
  return liens;
}

/**
 * Document à donner au cadre d'aperçu : scripts retirés (ceinture et
 * bretelles, le cadre les bloque déjà) et liens ouverts « ailleurs », ce que
 * le cadre interdit : un clic dans l'aperçu ne mène nulle part.
 */
export function htmlPourApercu(html: string): string {
  const sansScripts = html
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script\b[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "");
  const base = '<base target="_blank">';
  if (/<head\b[^>]*>/i.test(sansScripts)) {
    return sansScripts.replace(/<head\b[^>]*>/i, (tete) => `${tete}${base}`);
  }
  if (/<html\b[^>]*>/i.test(sansScripts)) {
    return sansScripts.replace(/<html\b[^>]*>/i, (racine) => `${racine}<head>${base}</head>`);
  }
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">${base}</head><body>${sansScripts}</body></html>`;
}
