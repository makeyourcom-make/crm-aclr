/**
 * « Ce qui a été fait » pour un client sur une période (contrat, section 64) :
 * la pointe de l'iceberg. Deux sources :
 *
 *   - ce que le Planner sait déjà : articles et publications parus, actualités
 *     des fiches Google, réponses aux avis et aux commentaires ;
 *   - le journal des actions faites ailleurs (site modifié, campagne ajustée…),
 *     noté par l'agent ou l'équipe avec `noterAction`. Rangé dans `Reglage`, une
 *     ligne par client et par mois (`fait:<marqueId>:<AAAA-MM>`).
 *
 * Le client lit ces lignes : elles sont écrites pour lui, en mots simples, sans
 * jamais nommer Claude ni l'agent.
 */
import { randomBytes } from "node:crypto";

import type { Reseau } from "@myc/planner-prisma";
import { z } from "zod";

import { recommandationFacebook } from "@planner/lib/activites/regles";
import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { pluriel } from "@planner/lib/format";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import { estEquipe, exigerAccesMarque, type Acteur } from "@planner/lib/permissions";

import { DOMAINES_FAIT, type LigneFait } from "@planner/lib/fait/domaines";

export { DOMAINES_FAIT, LIBELLE_DOMAINE, type DomaineFait, type LigneFait } from "@planner/lib/fait/domaines";

export const TEXTE_FAIT_MAX = 300;
const MAX_PAR_MOIS = 300;

const SchemaEntree = z.object({
  id: z.string(),
  le: z.string(),
  domaine: z.enum(DOMAINES_FAIT),
  texte: z.string(),
  lien: z.string().optional(),
});
type Entree = z.infer<typeof SchemaEntree>;

export const cleFait = (marqueId: string, mois: string) => `fait:${marqueId}:${mois}`;
export const prefixeFait = (marqueId: string) => `fait:${marqueId}:`;

const SchemaNote = z.object({
  domaine: z.enum(DOMAINES_FAIT),
  texte: z.string().trim().min(5, "Décris ce qui a été fait en une phrase.").max(TEXTE_FAIT_MAX),
  /** Jour de l'action (ISO 8601) ; absent : maintenant. Jamais dans le futur. */
  le: z.string().datetime({ offset: true }).optional(),
  lien: z.string().url().max(500).optional(),
});

/** Note une action faite pour ce client. Équipe seulement (l'agent passe par elle). */
export async function noterAction(acteur: Acteur, marqueId: string, saisie: unknown, maintenant: Date = new Date()): Promise<Entree> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  await exigerAccesMarque(acteur, marqueId, "ecriture");
  const lu = SchemaNote.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Action illisible.");
  const le = lu.data.le ? new Date(lu.data.le) : maintenant;
  if (le.getTime() > maintenant.getTime() + 60_000) throw new ErreurMetier("Une action se note une fois faite, pas à l'avance.");
  const entree: Entree = { id: randomBytes(6).toString("hex"), le: le.toISOString(), domaine: lu.data.domaine, texte: lu.data.texte, ...(lu.data.lien ? { lien: lu.data.lien } : {}) };
  await ranger(marqueId, entree, acteur.id);
  await audit("fait.note", { userId: acteur.id, entite: "Marque", entiteId: marqueId });
  return entree;
}

async function ranger(marqueId: string, entree: Entree, majParId: string | null): Promise<void> {
  const cle = cleFait(marqueId, entree.le.slice(0, 7));
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
    const avant = ligne ? z.array(SchemaEntree).catch([]).parse(JSON.parse(ligne.valeur)) : [];
    if (avant.length >= MAX_PAR_MOIS) throw new ErreurMetier("Trop d'actions notées ce mois-ci pour ce client.");
    if (avant.some((a) => a.texte === entree.texte && a.le.slice(0, 10) === entree.le.slice(0, 10))) throw new ErreurMetier("Cette action est déjà notée ce jour-là.");
    const valeur = JSON.stringify([...avant, entree]);
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId }, update: { valeur, majParId } });
  });
}

/**
 * Note une action faite sans personne au clavier (l'extension Chrome a modifié une
 * fiche Google, par exemple). Un doublon du même jour est ignoré en silence.
 */
export async function noterActionAuto(marqueId: string, domaine: (typeof DOMAINES_FAIT)[number], texte: string, maintenant: Date = new Date()): Promise<void> {
  const entree: Entree = { id: randomBytes(6).toString("hex"), le: maintenant.toISOString(), domaine, texte: texte.slice(0, TEXTE_FAIT_MAX) };
  try {
    await ranger(marqueId, entree, null);
    await audit("fait.note", { entite: "Marque", entiteId: marqueId, metadata: { auto: true } });
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) throw erreur;
  }
}

/** Retire une action notée par erreur. */
export async function retirerAction(acteur: Acteur, marqueId: string, id: string): Promise<boolean> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  await exigerAccesMarque(acteur, marqueId, "ecriture");
  const lignes = await prisma.reglage.findMany({ where: { cle: { startsWith: prefixeFait(marqueId) } }, select: { cle: true, valeur: true } });
  for (const l of lignes) {
    const entrees = z.array(SchemaEntree).catch([]).parse(JSON.parse(l.valeur));
    if (!entrees.some((e) => e.id === id)) continue;
    await prisma.reglage.update({ where: { cle: l.cle }, data: { valeur: JSON.stringify(entrees.filter((e) => e.id !== id)), majParId: acteur.id } });
    return true;
  }
  return false;
}

const RESEAUX_SOCIAUX_FAIT: Reseau[] = ["INSTAGRAM", "FACEBOOK", "LINKEDIN", "TIKTOK", "YOUTUBE"];

function moisEntre(debut: Date, fin: Date): string[] {
  const mois: string[] = [];
  const d = new Date(Date.UTC(debut.getUTCFullYear(), debut.getUTCMonth(), 1));
  while (d <= fin && mois.length < 60) {
    mois.push(d.toISOString().slice(0, 7));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return mois;
}

function listeReseaux(reseaux: Reseau[]): string {
  const noms = [...new Set(reseaux)].map((r) => LIBELLES_RESEAU[r]);
  return noms.length <= 1 ? (noms[0] ?? "") : `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}`;
}

/**
 * Ce qui a été fait pour ce client entre `debut` et `fin` (inclus), les plus
 * récents d'abord. Lisible par le client lui-même.
 */
export async function chargerFait(acteur: Acteur, marqueId: string, debut: Date, fin: Date): Promise<LigneFait[]> {
  await exigerAccesMarque(acteur, marqueId, "lecture");
  const periode = { gte: debut, lte: fin };
  const [journal, cibles, reponses] = await Promise.all([
    prisma.reglage.findMany({ where: { cle: { in: moisEntre(debut, fin).map((m) => cleFait(marqueId, m)) } }, select: { valeur: true } }),
    prisma.cible.findMany({
      where: { statut: "PUBLIE", publieLe: periode, publication: { marqueId }, OR: [{ idExterne: null }, { NOT: { idExterne: { startsWith: "blog-retire:" } } }] },
      select: { titre: true, urlPublique: true, publieLe: true, canal: { select: { reseau: true } } },
      orderBy: { publieLe: "desc" },
    }),
    // `demandePar` : seulement nos réponses. Un avis déjà répondu à sa découverte porte la date de la découverte, sans demande.
    prisma.activite.findMany({
      // Une réponse écrite par le client dans son espace (« Nom (client) ») n'est pas notre travail.
      where: { reponduLe: periode, demandePar: { not: null }, NOT: { demandePar: { endsWith: " (client)" } }, canal: { marqueId } },
      select: { publication: true, canal: { select: { reseau: true } } },
    }),
  ]);

  const lignes: LigneFait[] = [];
  for (const l of journal) {
    for (const e of z.array(SchemaEntree).catch([]).parse(JSON.parse(l.valeur))) {
      const t = Date.parse(e.le);
      if (t >= debut.getTime() && t <= fin.getTime()) lignes.push({ id: e.id, domaine: e.domaine, texte: e.texte, le: e.le, lien: e.lien ?? null });
    }
  }

  for (const c of cibles.filter((c) => c.canal.reseau === "SITE_WEB")) {
    lignes.push({ id: null, domaine: "blog", texte: c.titre ? `Article publié sur le site : « ${c.titre} »` : "Article publié sur le site", le: c.publieLe?.toISOString() ?? null, lien: c.urlPublique });
  }

  const actualites = cibles.filter((c) => c.canal.reseau === "GBP").length;
  if (actualites > 0) lignes.push({ id: null, domaine: "fiches", texte: `${pluriel(actualites, "actualité publiée", "actualités publiées")} sur la fiche Google`, le: null, lien: null });

  const sociaux = cibles.filter((c) => RESEAUX_SOCIAUX_FAIT.includes(c.canal.reseau));
  if (sociaux.length > 0) {
    lignes.push({ id: null, domaine: "reseaux", texte: `${pluriel(sociaux.length, "publication parue", "publications parues")} sur ${listeReseaux(sociaux.map((c) => c.canal.reseau))}`, le: null, lien: null });
  }

  const avis = reponses.filter((r) => r.canal.reseau === "GBP").length;
  const recommandations = reponses.filter((r) => r.canal.reseau === "FACEBOOK" && recommandationFacebook(r.publication) !== null).length;
  const commentaires = reponses.length - avis - recommandations;
  if (avis > 0) lignes.push({ id: null, domaine: "fiches", texte: `Réponse à ${pluriel(avis, "avis Google", "avis Google")}`, le: null, lien: null });
  if (recommandations > 0) lignes.push({ id: null, domaine: "reseaux", texte: `Réponse à ${pluriel(recommandations, "avis Facebook", "avis Facebook")}`, le: null, lien: null });
  if (commentaires > 0) lignes.push({ id: null, domaine: "reseaux", texte: `Réponse à ${pluriel(commentaires, "commentaire")}`, le: null, lien: null });

  // Actions datées d'abord (les plus récentes en premier), puis les totaux de la période.
  return lignes.sort((a, b) => (a.le && b.le ? b.le.localeCompare(a.le) : a.le ? -1 : b.le ? 1 : 0));
}
