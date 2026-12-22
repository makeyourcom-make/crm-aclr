/**
 * Référencement et plan du blog d'un client (contrat, section 64). Rangés dans
 * `Reglage`, une ligne par client (`plan-site:<marqueId>`), sans changer le
 * schéma. L'équipe les écrit dans l'onglet « Marque » ; l'agent les lit, met un
 * sujet dans une ligne vide et relie l'article qu'il a écrit. Le client ne les
 * voit jamais.
 */
import { randomBytes } from "node:crypto";

import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { hebergementsDesSites } from "@planner/lib/hebergement";
import type { Hebergement } from "@planner/lib/hebergement/regles";
import { cleAgencePrete, etatNetlify } from "@planner/lib/netlify/connexion";
import { estEquipe, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import {
  etatLigne,
  recalerPlan,
  REFERENCEMENT_VIDE,
  SchemaBlogPlan,
  SchemaLigne,
  SchemaPlanSite,
  SchemaReferencement,
  SUJET_MAX,
  type EtatLigne,
  type LignePlan,
  type PlanSite,
} from "@planner/lib/plan-site/regles";
import { lireConfigSite } from "@planner/lib/site/config";
import { hebergementReel } from "@planner/lib/wordpress/regles";

export const clePlanSite = (marqueId: string) => `plan-site:${marqueId}`;
export const nouvelIdLigne = () => randomBytes(6).toString("hex");

async function exigerEquipeSur(acteur: Acteur, marqueId: string, niveau: "lecture" | "ecriture"): Promise<ActeurUtilisateur> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Le référencement et le plan du blog sont réservés à l'équipe.");
  await exigerAccesMarque(acteur, marqueId, niveau);
  return acteur;
}

const lireValeur = (valeur: string | undefined): PlanSite | null => (valeur ? SchemaPlanSite.parse(JSON.parse(valeur)) : null);

export async function lirePlanSite(acteur: Acteur, marqueId: string): Promise<PlanSite | null> {
  await exigerEquipeSur(acteur, marqueId, "lecture");
  const ligne = await prisma.reglage.findUnique({ where: { cle: clePlanSite(marqueId) }, select: { valeur: true } });
  return lireValeur(ligne?.valeur);
}

async function ecrire(membre: ActeurUtilisateur, marqueId: string, suite: (avant: PlanSite | null) => PlanSite): Promise<PlanSite> {
  const cle = clePlanSite(marqueId);
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
    const plan = SchemaPlanSite.parse(suite(lireValeur(ligne?.valeur)));
    const valeur = JSON.stringify(plan);
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId: membre.id }, update: { valeur, majParId: membre.id } });
    return plan;
  });
}

/** Sites du client, avec leur hébergement et l'état de leur blog. */
export interface SitePlan {
  id: string;
  libelle: string;
  adresse: string | null;
  actif: boolean;
  /** Le Planner met-il les articles en ligne lui-même (section 24) ? */
  blogRegle: boolean;
  hebergement: Hebergement | null;
}

export async function sitesDuClient(marqueId: string): Promise<SitePlan[]> {
  const canaux = await prisma.canal.findMany({
    where: { marqueId, reseau: "SITE_WEB" },
    orderBy: [{ actif: "desc" }, { ordre: "asc" }, { createdAt: "asc" }],
    select: { id: true, libelle: true, urlPublique: true, actif: true, configChiffree: true },
  });
  const [hebergements, clePrete] = await Promise.all([hebergementsDesSites(canaux.map((c) => c.id)), cleAgencePrete()]);
  return canaux.map((c) => {
    const config = lireConfigSite(c.configChiffree);
    const relie = Boolean(config.wordpress && !config.wordpress.aRefaire);
    const hebergement = hebergementReel(hebergements.get(c.id) ?? null, relie || etatNetlify(c.configChiffree, clePrete).etat === "RELIE");
    return {
      id: c.id,
      libelle: c.libelle,
      adresse: c.urlPublique,
      actif: c.actif,
      // Un blog réglé sur un WordPress non relié ne met rien en ligne (section 81).
      blogRegle: config.wordpress ? relie : Boolean(config.blog) && hebergement?.plateforme !== "wordpress",
      hebergement,
    };
  });
}

const SchemaLigneSaisie = SchemaLigne.pick({ id: true, date: true, sujet: true, motCle: true });
const SchemaSaisie = z.object({
  referencement: SchemaReferencement,
  blog: SchemaBlogPlan.omit({ lignes: true }).extend({ lignes: z.array(SchemaLigneSaisie).max(52) }).nullable(),
  /** `modifieLe` du plan affiché ; null s'il n'existait pas. */
  version: z.string().nullable(),
});

/**
 * Enregistré par une personne. Les lignes sont recalées sur la fréquence et le
 * premier jour ; une ligne garde l'article qui lui est déjà relié. Un sujet
 * changé par une personne n'est plus « choisi par l'agent ».
 */
export async function enregistrerPlanSite(acteur: Acteur, marqueId: string, saisie: unknown, maintenant: Date = new Date()): Promise<PlanSite> {
  const lu = SchemaSaisie.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  const membre = await exigerEquipeSur(acteur, marqueId, "ecriture");
  const { blog } = lu.data;
  if (blog?.canalId) {
    const site = await prisma.canal.findFirst({ where: { id: blog.canalId, marqueId, reseau: "SITE_WEB" }, select: { id: true } });
    if (!site) throw new ErreurMetier("Ce site n'appartient pas à ce client. Recharge la page.");
  }
  const plan = await ecrire(membre, marqueId, (avant) => {
    if ((avant?.modifieLe ?? null) !== lu.data.version) {
      throw new ErreurMetier(
        `${avant?.modifiePar ?? "Quelqu'un"} a changé ce plan entre-temps. Copie ton texte, puis recharge la page pour repartir de la dernière version.`,
      );
    }
    const anciennes = new Map((avant?.blog?.lignes ?? []).map((l) => [l.id, l]));
    const lignes: LignePlan[] | null = blog
      ? recalerPlan(
          blog.lignes.map((l) => {
            const a = anciennes.get(l.id);
            const parAgent = a?.parAgent && a.sujet === l.sujet && a.motCle === l.motCle ? true : undefined;
            return { ...l, ...(parAgent ? { parAgent } : {}), ...(a?.publicationId ? { publicationId: a.publicationId } : {}) };
          }),
          blog.frequence,
          blog.debut,
          nouvelIdLigne,
        )
      : null;
    return {
      referencement: lu.data.referencement,
      blog: blog && lignes ? { frequence: blog.frequence, debut: blog.debut, canalId: blog.canalId, lignes } : null,
      modifieLe: maintenant.toISOString(),
      modifiePar: membre.nom,
    };
  });
  await audit("plan_site.enregistre", { userId: membre.id, entite: "Marque", entiteId: marqueId });
  return plan;
}

/** Une ligne du plan, telle que l'écran et l'agent la voient. */
export interface LigneVue extends LignePlan {
  etat: EtatLigne;
  /** Titre de l'article relié, s'il existe encore. */
  titreArticle: string | null;
}

export interface PlanVue {
  plan: PlanSite | null;
  lignes: LigneVue[];
  sites: SitePlan[];
}

/** Le plan avec l'état de chaque ligne et les sites du client. */
export async function planAvecEtats(acteur: Acteur, marqueId: string): Promise<PlanVue> {
  const plan = await lirePlanSite(acteur, marqueId);
  const sites = await sitesDuClient(marqueId);
  const lignes = plan?.blog?.lignes ?? [];
  const ids = lignes.map((l) => l.publicationId).filter((id): id is string => Boolean(id));
  const publications = ids.length
    ? await prisma.publication.findMany({ where: { id: { in: ids }, marqueId }, select: { id: true, statut: true, titre: true, cibles: { where: { titre: { not: null } }, select: { titre: true }, take: 1 } } })
    : [];
  const parId = new Map(publications.map((p) => [p.id, p]));
  return {
    plan,
    sites,
    lignes: lignes.map((l) => {
      const p = l.publicationId ? parId.get(l.publicationId) : undefined;
      return { ...l, etat: etatLigne(l, p?.statut ?? null), titreArticle: p && p.statut !== "ANNULE" ? (p.cibles[0]?.titre ?? p.titre ?? null) : null };
    }),
  };
}

const SchemaSujets = z
  .array(z.object({ ligneId: z.string().min(1), sujet: z.string().trim().min(3).max(SUJET_MAX), motCle: z.string().trim().max(SUJET_MAX).default("") }))
  .min(1)
  .max(52);

/** L'agent met un sujet dans des lignes vides. Une ligne qui a déjà un sujet n'est jamais changée. */
export async function completerPlanBlog(acteur: Acteur, marqueId: string, sujets: unknown, maintenant: Date = new Date()): Promise<{ remplies: number; ignorees: string[] }> {
  const lu = SchemaSujets.safeParse(sujets);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Sujets illisibles.");
  const membre = await exigerEquipeSur(acteur, marqueId, "ecriture");
  let remplies = 0;
  const ignorees: string[] = [];
  await ecrire(membre, marqueId, (avant) => {
    if (!avant?.blog) throw new ErreurMetier("Ce client n'a pas de plan de blog : l'équipe le crée dans l'onglet « Marque ».");
    const parId = new Map(lu.data.map((s) => [s.ligneId, s]));
    const lignes = avant.blog.lignes.map((l) => {
      const s = parId.get(l.id);
      if (!s) return l;
      if (l.sujet) {
        ignorees.push(l.id);
        return l;
      }
      remplies++;
      return { ...l, sujet: s.sujet, motCle: s.motCle, parAgent: true };
    });
    for (const id of parId.keys()) if (!avant.blog.lignes.some((l) => l.id === id)) ignorees.push(id);
    return { ...avant, blog: { ...avant.blog, lignes }, modifieLe: remplies ? maintenant.toISOString() : avant.modifieLe, modifiePar: remplies ? "l'agent" : avant.modifiePar };
  });
  return { remplies, ignorees };
}

/** Relie l'article écrit à sa ligne. Une ligne déjà reliée à un article vivant ne change pas. */
export async function relierArticle(acteur: Acteur, marqueId: string, ligneId: string, publicationId: string, maintenant: Date = new Date()): Promise<LignePlan> {
  const membre = await exigerEquipeSur(acteur, marqueId, "ecriture");
  const publication = await prisma.publication.findFirst({ where: { id: publicationId, marqueId }, select: { id: true } });
  if (!publication) throw new ErreurMetier("Cette publication n'existe pas chez ce client.");
  const actuelle = (await lirePlanSite(acteur, marqueId))?.blog?.lignes.find((l) => l.id === ligneId);
  if (actuelle?.publicationId && actuelle.publicationId !== publicationId && (await articleVivant(actuelle.publicationId))) {
    throw new ErreurMetier("Cette ligne a déjà son article. Choisis une autre ligne, ou annule d'abord l'ancien article.");
  }
  let reliee: LignePlan | null = null;
  await ecrire(membre, marqueId, (avant) => {
    if (!avant?.blog) throw new ErreurMetier("Ce client n'a pas de plan de blog.");
    return {
      ...avant,
      blog: {
        ...avant.blog,
        lignes: avant.blog.lignes.map((l) => {
          if (l.id !== ligneId) return l;
          reliee = { ...l, publicationId };
          return reliee;
        }),
      },
      modifieLe: maintenant.toISOString(),
      modifiePar: "l'agent",
    };
  });
  if (!reliee) throw new ErreurMetier("Cette ligne n'existe pas dans le plan du blog.");
  const ligne: LignePlan = reliee;
  return ligne;
}

/** Garde-fou : une ligne déjà reliée à un article vivant. */
export async function articleVivant(publicationId: string | undefined): Promise<boolean> {
  if (!publicationId) return false;
  const p = await prisma.publication.findUnique({ where: { id: publicationId }, select: { statut: true } });
  return Boolean(p && p.statut !== "ANNULE");
}

export { REFERENCEMENT_VIDE };

/** Une ligne à préparer, pour le robot qui écrit les articles. */
export interface ArticleAPreparer {
  marqueId: string;
  marque: string;
  ligneId: string;
  date: string;
  sujet: string;
  motCle: string;
  /** Vide : l'agent choisit d'abord un sujet (completer_plan_blog). */
  sansSujet: boolean;
  site: { id: string; adresse: string | null; blogRegle: boolean } | null;
}

/**
 * Les lignes des plans de blog dont la date tombe dans les `jours` prochains
 * jours (et celles déjà passées sans article), chez les clients actifs
 * accessibles à cet acteur.
 */
export async function articlesAPreparer(acteur: Acteur, jours: number, maintenant: Date = new Date()): Promise<ArticleAPreparer[]> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  const limite = new Date(maintenant.getTime() + jours * 86_400_000).toISOString().slice(0, 10);
  const plusAncien = new Date(maintenant.getTime() - 14 * 86_400_000).toISOString().slice(0, 10);
  const plans = await prisma.reglage.findMany({ where: { cle: { startsWith: "plan-site:" } }, select: { cle: true, valeur: true } });
  const resultat: ArticleAPreparer[] = [];
  for (const ligne of plans) {
    const marqueId = ligne.cle.slice("plan-site:".length);
    try {
      await exigerAccesMarque(acteur, marqueId, "ecriture");
    } catch {
      continue;
    }
    const marque = await prisma.marque.findUnique({ where: { id: marqueId }, select: { nom: true, archive: true } });
    if (!marque || marque.archive) continue;
    let plan: PlanSite | null;
    try {
      plan = lireValeur(ligne.valeur);
    } catch {
      continue;
    }
    if (!plan?.blog) continue;
    const lignes = plan.blog.lignes.filter((l) => l.date <= limite && l.date >= plusAncien);
    if (lignes.length === 0) continue;
    const sites = await sitesDuClient(marqueId);
    const site = sites.find((s) => s.id === plan.blog?.canalId) ?? sites.find((s) => s.actif) ?? null;
    for (const l of lignes) {
      if (await articleVivant(l.publicationId)) continue;
      resultat.push({
        marqueId,
        marque: marque.nom,
        ligneId: l.id,
        date: l.date,
        sujet: l.sujet,
        motCle: l.motCle,
        sansSujet: !l.sujet,
        site: site ? { id: site.id, adresse: site.adresse, blogRegle: site.blogRegle } : null,
      });
    }
  }
  return resultat.sort((a, b) => a.date.localeCompare(b.date));
}
