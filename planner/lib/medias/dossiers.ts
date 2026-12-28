/**
 * Dossiers de la médiathèque (contrat, section 96), côté serveur.
 *
 * Schéma de base figé : une ligne `Reglage` par dossier et une par fichier
 * rangé, donc deux gestes en même temps ne s'écrasent pas. Un dossier ne fait
 * que ranger : aucun geste d'ici n'efface un fichier.
 *
 * Fichier serveur uniquement.
 */
import { randomBytes } from "node:crypto";

import type { Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estEquipe, exigerAccesMarque, type Acteur } from "@planner/lib/permissions";

import {
  cheminDossier,
  cleDossier,
  clePlace,
  CLE_MARQUES_DOSSIERS,
  LOT_MAX,
  nettoyerNomDossier,
  nomLibre,
  nomPris,
  prefixeDossiers,
  refusCreation,
  refusDeplacement,
  SchemaDossier,
  type DossierMedias,
  type RangementVue,
} from "./dossiers-regles";

type Base = Prisma.TransactionClient | typeof prisma;
interface Rangement {
  dossiers: DossierMedias[];
  /** Fichier → dossier, pour les seuls dossiers qui existent. */
  places: Map<string, string>;
}

/** Les dossiers sont ouverts client par client. */
export async function marquesAvecDossiers(): Promise<string[]> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_MARQUES_DOSSIERS }, select: { valeur: true } });
  try {
    const lu: unknown = JSON.parse(ligne?.valeur ?? "[]");
    return Array.isArray(lu) ? lu.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}
const aDesDossiers = async (marqueId: string) => (await marquesAvecDossiers()).includes(marqueId);

async function lire(base: Base, marqueId: string): Promise<Rangement> {
  const prefixe = prefixeDossiers(marqueId);
  const lignes = await base.reglage.findMany({ where: { cle: { startsWith: prefixe } }, select: { cle: true, valeur: true } });
  const dossiers: DossierMedias[] = [];
  for (const { cle, valeur } of lignes) {
    if (!cle.startsWith(`${prefixe}d:`)) continue;
    try {
      dossiers.push(SchemaDossier.parse(JSON.parse(valeur)));
    } catch {
      console.error("[dossiers] ligne illisible", cle);
    }
  }
  const connus = new Set(dossiers.map((d) => d.id));
  const places = new Map<string, string>();
  for (const { cle, valeur } of lignes) {
    if (cle.startsWith(`${prefixe}m:`) && connus.has(valeur)) places.set(cle.slice(prefixe.length + 2), valeur);
  }
  return { dossiers: dossiers.map((d) => (d.parent && !connus.has(d.parent) ? { ...d, parent: null } : d)), places };
}

/** Dans aucune publication (une publication annulée ne compte pas) : la matière qui reste. */
export const SANS_PUBLICATION = {
  type: { in: ["IMAGE", "VIDEO"] },
  publications: { none: { publication: { statut: { not: "ANNULE" } } } },
} satisfies Prisma.MediaWhereInput;

/**
 * Le rangement d'un client et le filtre à poser sur sa liste de fichiers ;
 * null : ce client n'a pas de dossiers. Une recherche porte sur tous les
 * dossiers. L'accès au client est vérifié par l'appelant (`listerMedias`).
 */
export async function rangementPourListe(
  marqueId: string,
  demande: { dossier: string | null; restants: boolean; recherche: string },
): Promise<{ vue: RangementVue; filtre: Prisma.MediaWhereInput } | null> {
  if (!(await aDesDossiers(marqueId))) return null;
  const [{ dossiers, places }, nbRestants] = await Promise.all([lire(prisma, marqueId), prisma.media.count({ where: { marqueId, ...SANS_PUBLICATION } })]);
  const dossier = !demande.restants && dossiers.some((d) => d.id === demande.dossier) ? demande.dossier : null;
  const parDossier: Record<string, number> = {};
  for (const place of places.values()) for (const d of cheminDossier(dossiers, place)) parDossier[d.id] = (parDossier[d.id] ?? 0) + 1;

  let filtre: Prisma.MediaWhereInput = {};
  if (demande.restants) filtre = SANS_PUBLICATION;
  else if (!demande.recherche.trim()) {
    filtre = dossier ? { id: { in: [...places].filter(([, d]) => d === dossier).map(([id]) => id) } } : { id: { notIn: [...places.keys()] } };
  }
  return { vue: { dossiers, dossier, restants: demande.restants, nbRestants, parDossier }, filtre };
}

// ───────────────────────── Gestes ─────────────────────────

/** Équipe, accès au client, dossiers ouverts ; un seul rangement à la fois par client. */
async function ranger<T>(acteur: Acteur, marqueId: string, suite: (tx: Prisma.TransactionClient, avant: Rangement, membreId: string) => Promise<T>): Promise<T> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "La médiathèque est réservée à l'équipe.");
  const marque = await exigerAccesMarque(acteur, marqueId, "ecriture");
  if (!(await aDesDossiers(marque.id))) throw new ErreurMetier("Ce client n'a pas de dossiers dans sa médiathèque.");
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefixeDossiers(marque.id)}))`;
      return suite(tx, await lire(tx, marque.id), acteur.id);
    },
    { timeout: 20_000 },
  );
}

async function ecrireDossier(tx: Base, marqueId: string, dossier: DossierMedias, majParId: string) {
  const cle = cleDossier(marqueId, dossier.id);
  const valeur = JSON.stringify(dossier);
  await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId }, update: { valeur, majParId } });
}

async function placer(tx: Base, marqueId: string, mediaIds: string[], vers: string | null, majParId: string) {
  if (mediaIds.length === 0) return;
  await tx.reglage.deleteMany({ where: { cle: { in: mediaIds.map((id) => clePlace(marqueId, id)) } } });
  if (vers) await tx.reglage.createMany({ data: mediaIds.map((id) => ({ cle: clePlace(marqueId, id), valeur: vers, majParId })) });
}

export async function creerDossier(acteur: Acteur, marqueId: string, nom: string, parent: string | null): Promise<DossierMedias> {
  return ranger(acteur, marqueId, async (tx, { dossiers }, membreId) => {
    const propre = nettoyerNomDossier(nom);
    const refus = refusCreation(dossiers, propre, parent);
    if (refus) throw new ErreurMetier(refus);
    const dossier = { id: randomBytes(8).toString("hex"), nom: propre, parent };
    await ecrireDossier(tx, marqueId, dossier, membreId);
    return dossier;
  });
}

export async function renommerDossier(acteur: Acteur, marqueId: string, id: string, nom: string): Promise<void> {
  await ranger(acteur, marqueId, async (tx, { dossiers }, membreId) => {
    const dossier = dossiers.find((d) => d.id === id);
    if (!dossier) throw new ErreurMetier("Ce dossier n'existe plus. Recharge la page.");
    const propre = nettoyerNomDossier(nom);
    if (!propre) throw new ErreurMetier("Donne un nom au dossier.");
    if (nomPris(dossiers, propre, dossier.parent, id)) throw new ErreurMetier(`Il y a déjà un dossier « ${propre} » ici.`);
    await ecrireDossier(tx, marqueId, { ...dossier, nom: propre }, membreId);
  });
}

export async function deplacerDansDossier(acteur: Acteur, marqueId: string, quoi: { medias: string[]; dossiers: string[] }, vers: string | null): Promise<void> {
  if (quoi.medias.length > LOT_MAX) throw new ErreurMetier(`Pas plus de ${LOT_MAX} fichiers à la fois.`);
  await ranger(acteur, marqueId, async (tx, { dossiers }, membreId) => {
    const refus = refusDeplacement(dossiers, quoi.dossiers, vers);
    if (refus) throw new ErreurMetier(refus);
    const medias = [...new Set(quoi.medias)];
    if ((await tx.media.count({ where: { marqueId, id: { in: medias } } })) !== medias.length) {
      throw new ErreurMetier("Un des fichiers n'est plus dans la médiathèque de ce client. Recharge la page.");
    }
    for (const d of dossiers.filter((x) => quoi.dossiers.includes(x.id))) await ecrireDossier(tx, marqueId, { ...d, parent: vers }, membreId);
    await placer(tx, marqueId, medias, vers, membreId);
  });
}

/** Retire un dossier : ses fichiers et ses sous-dossiers remontent d'un niveau. Aucun fichier n'est effacé. */
export async function supprimerDossier(acteur: Acteur, marqueId: string, id: string): Promise<void> {
  await ranger(acteur, marqueId, async (tx, { dossiers, places }, membreId) => {
    const dossier = dossiers.find((d) => d.id === id);
    if (!dossier) return;
    let restants = dossiers.filter((d) => d.id !== id);
    for (const enfant of dossiers.filter((d) => d.parent === id)) {
      const remonte = { ...enfant, parent: dossier.parent, nom: nomLibre(restants, enfant.nom, dossier.parent, enfant.id) };
      restants = restants.map((d) => (d.id === enfant.id ? remonte : d));
      await ecrireDossier(tx, marqueId, remonte, membreId);
    }
    await placer(tx, marqueId, [...places].filter(([, d]) => d === id).map(([m]) => m), dossier.parent, membreId);
    await tx.reglage.deleteMany({ where: { cle: cleDossier(marqueId, id) } });
  });
}
