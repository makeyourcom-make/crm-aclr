/**
 * « Matière du jour » (contrat, section 65). Rangée dans `Reglage`
 * (`matiere:<marqueId>`), sans changer le schéma. L'équipe raconte un fait
 * réel et le valide ; l'agent peut en proposer un (à valider), lit les lignes
 * validées et s'appuie dessus dans ses propositions. Le client ne la voit pas.
 */
import { randomBytes } from "node:crypto";

import type { Prisma } from "@myc/planner-prisma";
import type { z } from "zod";

import { estPerimee, SchemaAgent } from "@planner/lib/agent/regles";
import { audit } from "@planner/lib/audit";
import { utcVersLocal } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { chargerFait, type LigneFait } from "@planner/lib/fait";
import {
  LIGNES_MATIERE_MAX,
  SchemaMatiere,
  SchemaSaisieMatiere,
  usageDe,
  type LigneMatiere,
  type Matiere,
  type UsageMatiere,
} from "@planner/lib/matiere/regles";
import { estEquipe, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

function valider<T>(schema: z.ZodType<T>, saisie: unknown): T {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  return lu.data;
}

export const cleMatiere = (marqueId: string) => `matiere:${marqueId}`;
const nouvelId = () => randomBytes(6).toString("hex");

async function exigerEquipeSur(acteur: Acteur, marqueId: string, niveau: "lecture" | "ecriture") {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "La matière du jour est réservée à l'équipe.");
  return { membre: acteur as ActeurUtilisateur, marque: await exigerAccesMarque(acteur, marqueId, niveau) };
}

const lireValeur = (valeur: string | undefined): Matiere => (valeur ? SchemaMatiere.parse(JSON.parse(valeur)) : { lignes: [] });

async function lire(marqueId: string): Promise<Matiere> {
  return lireValeur((await prisma.reglage.findUnique({ where: { cle: cleMatiere(marqueId) }, select: { valeur: true } }))?.valeur);
}

async function changer(membre: ActeurUtilisateur, marqueId: string, suite: (avant: Matiere) => Matiere): Promise<Matiere> {
  const cle = cleMatiere(marqueId);
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const apres = SchemaMatiere.parse(suite(lireValeur((await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } }))?.valeur)));
    const valeur = JSON.stringify(apres);
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId: membre.id }, update: { valeur, majParId: membre.id } });
    return apres;
  });
}

/** Les propositions de l'agent du client, une proposition passée et jamais décidée comptant comme refusée. */
async function propositionsDe(marqueId: string, maintenant: Date) {
  const [ligne, marque] = await Promise.all([
    prisma.reglage.findUnique({ where: { cle: `agent:${marqueId}` }, select: { valeur: true } }),
    prisma.marque.findUnique({ where: { id: marqueId }, select: { fuseau: true } }),
  ]);
  if (!ligne?.valeur || !marque) return [];
  const local = utcVersLocal(maintenant, marque.fuseau);
  return SchemaAgent.parse(JSON.parse(ligne.valeur)).propositions.map((p) => ({ ...p, statut: estPerimee(p, local) ? "perimee" : p.statut }));
}

async function clientsConnus(acteur: Acteur, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const marques = await prisma.marque.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true } });
  const accessibles = new Map<string, string>();
  for (const m of marques) {
    try {
      await exigerAccesMarque(acteur, m.id, "lecture");
      accessibles.set(m.id, m.nom);
    } catch {
      // Client hors de portée de cette personne : on ne montre pas son nom.
    }
  }
  return accessibles;
}

export interface LigneMatiereVue extends LigneMatiere {
  usage: UsageMatiere;
  client: string | null;
}

export interface MatiereVue {
  lignes: LigneMatiereVue[];
}

/** Les clients qu'on peut rattacher à une ligne (écran seulement). */
export async function clientsRattachables(acteur: Acteur): Promise<{ id: string; nom: string }[]> {
  const marques = await prisma.marque.findMany({ where: { archive: false }, orderBy: { nom: "asc" }, select: { id: true, nom: true } });
  const clients: { id: string; nom: string }[] = [];
  for (const m of marques) {
    try {
      await exigerAccesMarque(acteur, m.id, "lecture");
      clients.push(m);
    } catch {
      // Pas accessible : absent de la liste.
    }
  }
  return clients;
}

export async function matiereAvecUsage(acteur: Acteur, marqueId: string, maintenant: Date = new Date()): Promise<MatiereVue> {
  await exigerEquipeSur(acteur, marqueId, "lecture");
  const [matiere, propositions] = await Promise.all([lire(marqueId), propositionsDe(marqueId, maintenant)]);
  const noms = await clientsConnus(acteur, [...new Set(matiere.lignes.flatMap((l) => (l.clientId ? [l.clientId] : [])))]);
  return {
    lignes: matiere.lignes.map((l) => ({ ...l, usage: usageDe(l.id, propositions), client: l.clientId ? (noms.get(l.clientId) ?? null) : null })),
  };
}

async function verifierClient(acteur: Acteur, clientId: string | null) {
  if (!clientId) return;
  try {
    await exigerAccesMarque(acteur, clientId, "lecture");
  } catch {
    throw new ErreurMetier("Ce client n'existe pas ou n'est pas accessible.");
  }
}

/**
 * Ajoute une ligne. Écrite par une personne, elle est validée d'emblée (elle
 * raconte ce qu'elle a vécu) ; proposée par l'agent, elle attend la validation.
 */
export async function ajouterMatiere(
  acteur: Acteur,
  marqueId: string,
  saisie: unknown,
  { parAgent = false, maintenant = new Date() }: { parAgent?: boolean; maintenant?: Date } = {},
): Promise<LigneMatiere> {
  const { membre } = await exigerEquipeSur(acteur, marqueId, "ecriture");
  const s = valider(SchemaSaisieMatiere, saisie);
  await verifierClient(acteur, s.clientId);
  const le = maintenant.toISOString();
  const ligne: LigneMatiere = {
    id: nouvelId(),
    ...s,
    statut: parAgent ? "a_valider" : "validee",
    auteur: parAgent ? "l'agent" : membre.nom,
    creeLe: le,
    valideLe: parAgent ? null : le,
    validePar: parAgent ? null : membre.nom,
  };
  await changer(membre, marqueId, (avant) => {
    if (avant.lignes.length >= LIGNES_MATIERE_MAX) throw new ErreurMetier(`${LIGNES_MATIERE_MAX} lignes au plus : retire d'abord des lignes déjà utilisées.`);
    if (parAgent && avant.lignes.some((l) => l.texte.trim().toLowerCase() === ligne.texte.toLowerCase())) {
      throw new ErreurMetier("Cette ligne existe déjà.");
    }
    return { lignes: [ligne, ...avant.lignes] };
  });
  await audit(parAgent ? "matiere.proposee" : "matiere.ajoutee", { userId: membre.id, entite: "Marque", entiteId: marqueId });
  return ligne;
}

async function exigerLibre(marqueId: string, ligneId: string, maintenant: Date) {
  if (usageDe(ligneId, await propositionsDe(marqueId, maintenant)) !== "libre") {
    throw new ErreurMetier("Cette ligne sert déjà à une proposition de l'agent : elle ne se change plus.");
  }
}

/** Corrige une ligne pas encore utilisée ; une ligne de l'agent corrigée par une personne est validée. */
export async function modifierMatiere(acteur: Acteur, marqueId: string, ligneId: string, saisie: unknown, maintenant: Date = new Date()): Promise<void> {
  const { membre } = await exigerEquipeSur(acteur, marqueId, "ecriture");
  const s = valider(SchemaSaisieMatiere, saisie);
  await verifierClient(acteur, s.clientId);
  await exigerLibre(marqueId, ligneId, maintenant);
  await changer(membre, marqueId, (avant) => {
    if (!avant.lignes.some((l) => l.id === ligneId)) throw new ErreurMetier("Cette ligne n'existe plus.");
    return {
      lignes: avant.lignes.map((l) =>
        l.id === ligneId ? { ...l, ...s, statut: "validee", valideLe: maintenant.toISOString(), validePar: membre.nom } : l,
      ),
    };
  });
}

/** Valide (l'agent peut s'en servir) ou écarte (il ne s'en servira jamais) une ligne. */
export async function deciderMatiere(acteur: Acteur, marqueId: string, ligneId: string, decision: "validee" | "ecartee", maintenant: Date = new Date()): Promise<void> {
  const { membre } = await exigerEquipeSur(acteur, marqueId, "ecriture");
  if (decision === "ecartee") await exigerLibre(marqueId, ligneId, maintenant);
  await changer(membre, marqueId, (avant) => {
    if (!avant.lignes.some((l) => l.id === ligneId)) throw new ErreurMetier("Cette ligne n'existe plus.");
    return {
      lignes: avant.lignes.map((l) =>
        l.id === ligneId ? { ...l, statut: decision, valideLe: maintenant.toISOString(), validePar: membre.nom } : l,
      ),
    };
  });
}

/** Retire une ligne jamais utilisée. */
export async function retirerMatiere(acteur: Acteur, marqueId: string, ligneId: string, maintenant: Date = new Date()): Promise<void> {
  const { membre } = await exigerEquipeSur(acteur, marqueId, "ecriture");
  await exigerLibre(marqueId, ligneId, maintenant);
  await changer(membre, marqueId, (avant) => ({ lignes: avant.lignes.filter((l) => l.id !== ligneId) }));
}

/** Le post est accepté (demande d'Arthur, 18.12) : ses lignes ont servi, elles disparaissent. */
export async function consommerMatiere(membre: ActeurUtilisateur, marqueId: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const avant = await lire(marqueId);
  if (!avant.lignes.some((l) => ids.includes(l.id))) return;
  await changer(membre, marqueId, (m) => ({ lignes: m.lignes.filter((l) => !ids.includes(l.id)) }));
  await audit("matiere.utilisee", { userId: membre.id, entite: "Marque", entiteId: marqueId });
}

/** Pour l'agent : les lignes validées encore libres (celles déjà racontées ont disparu ; ses posts acceptés sont dans `propositions`). */
export async function matierePourAgent(acteur: Acteur, marqueId: string, maintenant: Date = new Date()) {
  const vue = await matiereAvecUsage(acteur, marqueId, maintenant);
  const forme = (l: LigneMatiereVue) => ({
    matiereId: l.id,
    type: l.type,
    texte: l.texte,
    jour: l.jour,
    client: l.client && { clientId: l.clientId, nom: l.client, peutEtreNomme: l.clientDAccord },
  });
  return {
    aUtiliser: vue.lignes.filter((l) => l.statut === "validee" && l.usage === "libre").map(forme),
    enAttenteDeValidation: vue.lignes.filter((l) => l.statut === "a_valider").length,
  };
}

/**
 * Vérifie que des lignes peuvent soutenir une nouvelle proposition : validées,
 * et ni utilisées ni déjà dans une autre proposition en cours.
 */
export async function exigerMatiereUtilisable(
  marqueId: string,
  ids: readonly string[],
  propositions: readonly { statut: string; matiereIds: readonly string[] }[],
): Promise<void> {
  if (ids.length === 0) return;
  const matiere = await lire(marqueId);
  for (const id of ids) {
    const l = matiere.lignes.find((x) => x.id === id);
    if (!l) throw new ErreurMetier("Une ligne de matière n'existe pas : relis lire_matiere.");
    if (l.statut !== "validee") throw new ErreurMetier("Une ligne de matière n'est pas encore validée par l'équipe : ne t'en sers pas.");
    if (usageDe(id, propositions) !== "libre") throw new ErreurMetier("Une ligne de matière sert déjà à une autre proposition.");
  }
}

/**
 * Le travail de l'agence pour ses clients sur les derniers jours (« Ce qui a
 * été fait », section 64) : la source des lignes que l'agent propose pour les
 * posts de l'agence. Clients archivés exclus.
 */
export async function travailDeLAgence(
  acteur: Acteur,
  jours: number,
  maintenant: Date = new Date(),
): Promise<{ clientId: string; client: string; fait: LigneFait[] }[]> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  const debut = new Date(maintenant.getTime() - Math.min(Math.max(jours, 1), 31) * 86_400_000);
  const marques = await prisma.marque.findMany({ where: { archive: false }, orderBy: { nom: "asc" }, select: { id: true, nom: true } });
  const resultat: { clientId: string; client: string; fait: LigneFait[] }[] = [];
  for (const m of marques) {
    let fait: LigneFait[];
    try {
      fait = await chargerFait(acteur, m.id, debut, maintenant);
    } catch {
      continue;
    }
    if (fait.length > 0) resultat.push({ clientId: m.id, client: m.nom, fait });
  }
  return resultat;
}
