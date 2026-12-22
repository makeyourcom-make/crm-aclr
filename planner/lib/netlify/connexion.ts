/**
 * Relier un site Netlify (contrat, section 83). Une seule clé pour l'agence,
 * chiffrée dans `Reglage` (`netlify:cle`) ; chaque site garde seulement le
 * numéro qu'il a chez Netlify. Un site n'est « relié » qu'après un essai complet :
 * une copie invisible, identique au site, a pu être créée. Rien n'est publié.
 *
 * La clé se change par un administrateur : elle ouvre tous les sites du compte.
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { chiffrer, dechiffrer } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { appelerNetlify, ErreurNetlify, essayerCopie, trouverSite, type AccesNetlify, type Outils } from "@planner/lib/netlify/api";
import { cleNetlify, NETLIFY_NON_RELIE, type EtatNetlify } from "@planner/lib/netlify/regles";
import { estAdmin, type Acteur } from "@planner/lib/permissions";
import { lireConfigSite, modifierConfigSite } from "@planner/lib/site/config";
import { exigerSite } from "@planner/lib/wordpress/connexion";

export const CLE_REGLAGE = "netlify:cle";
const SchemaCle = z.object({ cle: z.string().min(1), connecteLe: z.string(), /** Vrai : Netlify a refusé la clé. */ aRefaire: z.boolean().optional() });
type CleAgence = z.infer<typeof SchemaCle>;

async function lireCle(): Promise<CleAgence | null> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_REGLAGE }, select: { valeur: true } });
  if (!ligne) return null;
  try {
    const lu = SchemaCle.safeParse(JSON.parse(dechiffrer(ligne.valeur)));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

async function rangerCle(c: CleAgence, majParId: string | null = null): Promise<void> {
  const valeur = chiffrer(JSON.stringify(c));
  await prisma.reglage.upsert({ where: { cle: CLE_REGLAGE }, create: { cle: CLE_REGLAGE, valeur, majParId }, update: { valeur, majParId } });
}

/** La clé de l'agence est-elle là et acceptée ? */
export async function cleAgencePrete(): Promise<boolean> {
  const c = await lireCle();
  return c !== null && !c.aRefaire;
}

export function etatNetlify(configChiffree: string | null | undefined, clePrete: boolean): EtatNetlify {
  const n = lireConfigSite(configChiffree).netlify;
  return n ? { etat: clePrete ? "RELIE" : "A_REFAIRE", nom: n.nom, verifieLe: n.verifieLe, cleConnue: clePrete } : { ...NETLIFY_NON_RELIE, cleConnue: clePrete };
}

/** De quoi modifier le site, ou null s'il n'est pas relié. */
export async function accesNetlify(configChiffree: string | null | undefined): Promise<AccesNetlify | null> {
  const n = lireConfigSite(configChiffree).netlify;
  if (!n) return null;
  const c = await lireCle();
  return c && !c.aRefaire ? { cle: c.cle, siteId: n.siteId } : null;
}

export async function noterClePerdue(): Promise<void> {
  const c = await lireCle();
  if (c) await rangerCle({ ...c, aRefaire: true });
}

/** Relie un site. `cle` vide : la clé déjà donnée par l'agence sert. */
export async function relierNetlify(acteur: Acteur, canalId: string, saisie: { cle?: string }, maintenant: Date = new Date(), outils: Outils = {}): Promise<EtatNetlify> {
  const { canal, userId } = await exigerSite(acteur, canalId);
  if (!canal.urlPublique?.startsWith("https://")) throw new ErreurMetier("L'adresse du site doit commencer par https://. Corrige-la dans le canal, puis recommence.");
  const quand = maintenant.toISOString();
  const donnee = saisie.cle?.trim() ?? "";
  let cle: string;
  if (donnee) {
    if (!estAdmin(acteur)) throw new ErreurAcces("interdit", "La clé Netlify de l'agence se donne par un administrateur : elle ouvre tous les sites du compte.");
    const propre = cleNetlify(donnee);
    if (!propre) throw new ErreurMetier("Ce n'est pas une clé Netlify : c'est un seul mot long, qui commence en général par « nfp_ ». N'écris jamais ici le mot de passe du compte.");
    await appelerNetlify(propre, "user", {}, outils.transport);
    cle = propre;
  } else {
    const gardee = await lireCle();
    if (!gardee || gardee.aRefaire) throw new ErreurMetier("Colle d'abord la clé Netlify de l'agence.");
    cle = gardee.cle;
  }
  const { siteId, nom } = await trouverSite(cle, canal.urlPublique, outils);
  await essayerCopie({ cle, siteId }, outils);
  if (donnee) await rangerCle({ cle, connecteLe: quand }, userId ?? null);
  await modifierConfigSite(canal.id, (c) => ({ ...c, netlify: { siteId, nom, connecteLe: quand, verifieLe: quand } }));
  await audit("canal.netlify_relie", { userId, entite: "Canal", entiteId: canal.id, metadata: { marqueId: canal.marqueId, nom, nouvelleCle: Boolean(donnee) } });
  return { etat: "RELIE", nom, verifieLe: quand, cleConnue: true };
}

/** « Tester la connexion » : refait l'essai complet, sans rien publier. */
export async function testerNetlify(acteur: Acteur, canalId: string, maintenant: Date = new Date(), outils: Outils = {}): Promise<void> {
  const { canal } = await exigerSite(acteur, canalId);
  const n = lireConfigSite(canal.configChiffree).netlify;
  const c = await lireCle();
  if (!n || !c) throw new ErreurMetier("Ce site n'est pas encore connecté.");
  try {
    await essayerCopie({ cle: c.cle, siteId: n.siteId }, outils);
  } catch (erreur) {
    if (erreur instanceof ErreurNetlify && erreur.acces) await noterClePerdue();
    throw erreur;
  }
  if (c.aRefaire) await rangerCle({ ...c, aRefaire: undefined });
  await modifierConfigSite(canal.id, (x) => (x.netlify ? { ...x, netlify: { ...x.netlify, verifieLe: maintenant.toISOString() } } : x));
}

/** Oublie le lien de ce site ; la clé de l'agence s'oublie avec le dernier site relié. */
export async function delierNetlify(acteur: Acteur, canalId: string): Promise<void> {
  const { canal, userId } = await exigerSite(acteur, canalId);
  await modifierConfigSite(canal.id, (c) => ({ ...c, netlify: undefined }));
  const restants = await prisma.canal.findMany({ where: { reseau: "SITE_WEB", configChiffree: { not: null } }, select: { configChiffree: true } });
  if (!restants.some((c) => lireConfigSite(c.configChiffree).netlify)) await prisma.reglage.deleteMany({ where: { cle: CLE_REGLAGE } });
  await audit("canal.netlify_delie", { userId, entite: "Canal", entiteId: canal.id, metadata: { marqueId: canal.marqueId } });
}
