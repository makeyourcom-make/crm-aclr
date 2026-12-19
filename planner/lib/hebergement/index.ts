/**
 * Hébergement du site d'un client (contrat, section 64) : plateforme, voie
 * d'accès de l'agent, adresse d'administration. Rangé dans `Reglage`, une
 * ligne par canal « site web » (`hebergement:<canalId>`), sans secret ni
 * changement du schéma.
 */
import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import {
  administrationParDefaut,
  detecterPlateforme,
  SchemaHebergement,
  type Hebergement,
  type Plateforme,
} from "@planner/lib/hebergement/regles";
import { estEquipe, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

export const cleHebergement = (canalId: string) => `hebergement:${canalId}`;

const lireValeur = (valeur: string | undefined): Hebergement | null => {
  if (!valeur) return null;
  const lu = SchemaHebergement.safeParse(JSON.parse(valeur));
  return lu.success ? lu.data : null;
};

async function siteDe(acteur: Acteur, canalId: string, niveau: "lecture" | "ecriture"): Promise<{ membre: ActeurUtilisateur; id: string; marqueId: string; urlPublique: string | null }> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "L'hébergement du site est réservé à l'équipe.");
  const canal = await prisma.canal.findUnique({ where: { id: canalId }, select: { id: true, marqueId: true, reseau: true, urlPublique: true } });
  if (!canal || canal.reseau !== "SITE_WEB") throw new ErreurAcces("introuvable", "Ce site est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, niveau);
  return { membre: acteur, id: canal.id, marqueId: canal.marqueId, urlPublique: canal.urlPublique };
}

/** Hébergements de plusieurs sites d'un coup, sans contrôle d'accès (l'appelant l'a fait). */
export async function hebergementsDesSites(canalIds: string[]): Promise<Map<string, Hebergement>> {
  if (canalIds.length === 0) return new Map();
  const lignes = await prisma.reglage.findMany({ where: { cle: { in: canalIds.map(cleHebergement) } }, select: { cle: true, valeur: true } });
  const carte = new Map<string, Hebergement>();
  for (const l of lignes) {
    try {
      const h = lireValeur(l.valeur);
      if (h) carte.set(l.cle.slice("hebergement:".length), h);
    } catch {
      // ligne illisible : le site s'affiche « pas encore connu »
    }
  }
  return carte;
}

export async function lireHebergement(acteur: Acteur, canalId: string): Promise<Hebergement | null> {
  await siteDe(acteur, canalId, "lecture");
  return (await hebergementsDesSites([canalId])).get(canalId) ?? null;
}

async function ecrire(canalId: string, h: Hebergement, majParId: string | null): Promise<void> {
  const cle = cleHebergement(canalId);
  const valeur = JSON.stringify(SchemaHebergement.parse(h));
  await prisma.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId }, update: { valeur, majParId } });
}

/** Choix d'une personne : plateforme, voie d'accès, administration, note. */
export async function enregistrerHebergement(acteur: Acteur, canalId: string, saisie: unknown, maintenant: Date = new Date()): Promise<Hebergement> {
  const site = await siteDe(acteur, canalId, "ecriture");
  const avant = (await hebergementsDesSites([canalId])).get(canalId) ?? null;
  const lu = SchemaHebergement.pick({ plateforme: true, acces: true, administration: true, note: true }).safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  const h: Hebergement = {
    ...lu.data,
    detectee: Boolean(avant?.detectee && avant.plateforme === lu.data.plateforme),
    verifieLe: avant?.verifieLe ?? null,
    modifieLe: maintenant.toISOString(),
    modifiePar: site.membre.nom,
  };
  await ecrire(canalId, h, site.membre.id);
  await audit("site.hebergement_enregistre", { userId: site.membre.id, entite: "Canal", entiteId: canalId });
  return h;
}

/** Page d'accueil du site : en-têtes (noms en minuscules) et début du HTML. */
export type LecturePage = (adresse: string) => Promise<{ entetes: Record<string, string>; html: string }>;

/** Seulement un vrai site public : jamais une adresse interne ou une IP. */
function adressePublique(adresse: string): boolean {
  try {
    const u = new URL(adresse);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const h = u.hostname.toLowerCase();
    return h.includes(".") && !/^[\d.]+$/.test(h) && !h.includes(":") && !h.endsWith(".local") && !h.endsWith(".internal") && h !== "localhost";
  } catch {
    return false;
  }
}

const lirePageParDefaut: LecturePage = async (adresse) => {
  if (!adressePublique(adresse)) throw new Error("adresse non publique");
  const reponse = await fetch(adresse, {
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
    headers: { "user-agent": "Mozilla/5.0 (compatible; MYC-Planner/1.0)", accept: "text/html" },
  });
  const entetes: Record<string, string> = {};
  reponse.headers.forEach((v, k) => {
    entetes[k.toLowerCase()] = v;
  });
  return { entetes, html: (await reponse.text()).slice(0, 400_000) };
};

/**
 * Reconnaît la plateforme du site sur sa page d'accueil. Un choix fait par
 * une personne n'est jamais remplacé par la détection : seule la date de
 * vérification change, et la plateforme reconnue est rendue à part.
 */
export async function detecterHebergement(
  acteur: Acteur,
  canalId: string,
  maintenant: Date = new Date(),
  lirePage: LecturePage = lirePageParDefaut,
): Promise<{ hebergement: Hebergement; reconnue: Plateforme }> {
  const site = await siteDe(acteur, canalId, "ecriture");
  if (!site.urlPublique) throw new ErreurMetier("Ce site n'a pas d'adresse : ajoute-la dans le canal, puis recommence.");
  let reconnue: Plateforme;
  try {
    const page = await lirePage(site.urlPublique);
    reconnue = detecterPlateforme(page.entetes, page.html);
  } catch {
    throw new ErreurMetier(`Le site ${site.urlPublique} n'a pas répondu. Vérifie l'adresse, puis recommence.`);
  }
  const avant = (await hebergementsDesSites([canalId])).get(canalId) ?? null;
  const choisiParUnePersonne = avant && !avant.detectee && avant.plateforme !== "inconnu";
  const plateforme = choisiParUnePersonne ? avant.plateforme : reconnue;
  const h: Hebergement = {
    plateforme,
    detectee: !choisiParUnePersonne,
    // La voie d'accès n'est jamais supposée : elle reste « à prévoir » tant qu'une personne ne l'a pas vérifiée.
    acces: avant?.acces ?? "aucun",
    administration: avant?.administration || administrationParDefaut(plateforme, site.urlPublique),
    note: avant?.note ?? "",
    verifieLe: maintenant.toISOString(),
    modifieLe: avant?.modifieLe ?? maintenant.toISOString(),
    modifiePar: avant?.modifiePar ?? "Détection",
  };
  await ecrire(canalId, h, site.membre.id);
  return { hebergement: h, reconnue };
}

/** Efface l'hébergement d'un site supprimé. */
export async function oublierHebergement(canalId: string): Promise<void> {
  await prisma.reglage.deleteMany({ where: { cle: cleHebergement(canalId) } });
}
