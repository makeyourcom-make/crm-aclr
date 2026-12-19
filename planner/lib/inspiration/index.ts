/**
 * Comptes d'inspiration des clients (contrat, section 36). Rangés dans
 * `Reglage`, sans changer le schéma Prisma : une ligne par client,
 * `inspiration:<marqueId>`. Réservé à l'équipe, client par client ; un contact
 * client ne les voit jamais. Lus par les robots avec le connecteur.
 */
import { randomUUID } from "node:crypto";

import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import {
  CE_QUI_PLAIT_MAX,
  INSPIRATION_MAX,
  lireLienCompte,
  lireLienVideo,
  NOTE_MAX,
  PRIORITES,
  SchemaCompte,
  SchemaVideo,
  VIDEOS_MAX,
  type CompteInspiration,
  type ReseauInspiration,
} from "@planner/lib/inspiration/regles";
import { estEquipe, exigerAccesMarque, whereMarques, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

const PREFIXE = "inspiration:";
export const cleInspiration = (marqueId: string) => `${PREFIXE}${marqueId}`;

const ceQuiPlait = z.string().trim().max(CE_QUI_PLAIT_MAX, `« Ce qui te plaît » : ${CE_QUI_PLAIT_MAX} caractères au plus.`);

export const SchemaAjout = z.object({
  /** Un lien par ligne. */
  liens: z.string().max(6000, "Ce texte est trop long : colle un lien par ligne."),
  ceQuiPlait,
  priorite: z.enum(PRIORITES),
});
export const SchemaModification = z.object({
  lien: z.string().max(500),
  ceQuiPlait,
  priorite: z.enum(PRIORITES),
  videosAimees: z
    .array(SchemaVideo.extend({ lien: z.string().max(500), note: z.string().trim().max(NOTE_MAX, `Une note : ${NOTE_MAX} caractères au plus.`) }))
    .max(VIDEOS_MAX, `${VIDEOS_MAX} vidéos au plus par compte.`),
});

function valider<T>(schema: z.ZodType<T>, saisie: unknown): T {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  return lu.data;
}

async function exigerEquipeSur(acteur: Acteur, marqueId: string): Promise<ActeurUtilisateur> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Les comptes d'inspiration sont réservés à l'équipe.");
  await exigerAccesMarque(acteur, marqueId, "ecriture");
  return acteur;
}

/** Illisible : on s'arrête, plutôt que d'écraser la liste au prochain enregistrement. */
const lireValeur = (valeur: string | undefined): CompteInspiration[] => (valeur ? z.array(SchemaCompte).parse(JSON.parse(valeur)) : []);

export async function listerInspiration(acteur: Acteur, marqueId: string): Promise<CompteInspiration[]> {
  await exigerEquipeSur(acteur, marqueId);
  const ligne = await prisma.reglage.findUnique({ where: { cle: cleInspiration(marqueId) }, select: { valeur: true } });
  return lireValeur(ligne?.valeur);
}

/** Change la liste d'un client, un geste à la fois : deux ajouts simultanés ne s'écrasent pas. */
async function changer(
  acteur: Acteur,
  marqueId: string,
  action: string,
  geste: (comptes: CompteInspiration[]) => CompteInspiration[],
): Promise<void> {
  const membre = await exigerEquipeSur(acteur, marqueId);
  const cle = cleInspiration(marqueId);
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
    const comptes = geste(lireValeur(ligne?.valeur));
    if (comptes.length === 0) {
      await tx.reglage.deleteMany({ where: { cle } });
      return;
    }
    const valeur = JSON.stringify(comptes);
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId: membre.id }, update: { valeur, majParId: membre.id } });
  });
  await audit(`inspiration.${action}`, { userId: membre.id, entite: "Marque", entiteId: marqueId });
}

const memeCompte = (a: { reseau: string; identifiant: string }, b: { reseau: string; identifiant: string }) =>
  a.reseau === b.reseau && a.identifiant === b.identifiant;

function trouver(comptes: CompteInspiration[], id: string): CompteInspiration {
  const compte = comptes.find((c) => c.id === id);
  if (!compte) throw new ErreurMetier("Ce compte n'est plus dans la liste. Recharge la page.");
  return compte;
}

/** Ajoute un ou plusieurs comptes (un lien par ligne) : tout ou rien. */
export async function ajouterInspiration(acteur: Acteur, marqueId: string, saisie: unknown, maintenant: Date = new Date()): Promise<{ nombre: number }> {
  const lu = valider(SchemaAjout, saisie);
  const nouveaux: CompteInspiration[] = [];
  for (const ligne of lu.liens.split(/\s+/).filter(Boolean)) {
    const compte = lireLienCompte(ligne);
    if (!compte.ok) throw new ErreurMetier(compte.erreur);
    if (nouveaux.some((n) => memeCompte(n, compte))) continue;
    nouveaux.push({
      id: randomUUID(),
      reseau: compte.reseau,
      identifiant: compte.identifiant,
      lien: compte.lien,
      ceQuiPlait: lu.ceQuiPlait,
      priorite: lu.priorite,
      actif: true,
      videosAimees: [],
      modifieLe: maintenant.toISOString(),
    });
  }
  if (nouveaux.length === 0) throw new ErreurMetier("Colle au moins un lien de compte.");
  await changer(acteur, marqueId, "ajoutee", (comptes) => {
    const deja = nouveaux.find((n) => comptes.some((c) => memeCompte(c, n)));
    if (deja) throw new ErreurMetier(`${deja.identifiant} est déjà dans la liste de ce client.`);
    if (comptes.length + nouveaux.length > INSPIRATION_MAX) {
      const reste = INSPIRATION_MAX - comptes.length;
      throw new ErreurMetier(
        reste > 0
          ? `${INSPIRATION_MAX} comptes au plus par client : il reste ${reste} ${reste > 1 ? "places" : "place"}, et tu en ajoutes ${nouveaux.length}.`
          : `Ce client a déjà ${INSPIRATION_MAX} comptes. Supprimes-en un pour faire de la place.`,
      );
    }
    return [...comptes, ...nouveaux];
  });
  return { nombre: nouveaux.length };
}

export async function modifierInspiration(acteur: Acteur, marqueId: string, id: string, saisie: unknown, maintenant: Date = new Date()): Promise<void> {
  const lu = valider(SchemaModification, saisie);
  const compte = lireLienCompte(lu.lien);
  if (!compte.ok) throw new ErreurMetier(compte.erreur);
  const videosAimees = lu.videosAimees
    .filter((v) => v.lien.trim() || v.note)
    .map((v) => {
      const lien = lireLienVideo(v.lien, compte.reseau);
      if (!lien) throw new ErreurMetier(`« ${v.lien.trim().slice(0, 80)} » n'est pas un lien de vidéo du même réseau que le compte.`);
      return { lien, note: v.note };
    });
  await changer(acteur, marqueId, "modifiee", (comptes) => {
    trouver(comptes, id);
    if (comptes.some((c) => c.id !== id && memeCompte(c, compte))) throw new ErreurMetier(`${compte.identifiant} est déjà dans la liste de ce client.`);
    return comptes.map((c) =>
      c.id === id
        ? {
            ...c,
            reseau: compte.reseau,
            identifiant: compte.identifiant,
            lien: compte.lien,
            ceQuiPlait: lu.ceQuiPlait,
            priorite: lu.priorite,
            videosAimees,
            modifieLe: maintenant.toISOString(),
          }
        : c,
    );
  });
}

export async function activerInspiration(acteur: Acteur, marqueId: string, id: string, actif: boolean, maintenant: Date = new Date()): Promise<void> {
  await changer(acteur, marqueId, actif ? "reprise" : "en_pause", (comptes) => {
    trouver(comptes, id);
    return comptes.map((c) => (c.id === id ? { ...c, actif, modifieLe: maintenant.toISOString() } : c));
  });
}

export async function supprimerInspiration(acteur: Acteur, marqueId: string, id: string): Promise<void> {
  await changer(acteur, marqueId, "supprimee", (comptes) => {
    trouver(comptes, id);
    return comptes.filter((c) => c.id !== id);
  });
}

/** Pour les robots : les comptes des clients accessibles (clients archivés exclus), priorité haute d'abord. */
export async function inspirationPourRobots(
  acteur: Acteur,
  filtres: { marqueId?: string; reseau?: ReseauInspiration; actifsSeulement?: boolean } = {},
): Promise<(CompteInspiration & { marqueId: string; marque: string })[]> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Les comptes d'inspiration sont réservés à l'équipe.");
  if (filtres.marqueId) await exigerAccesMarque(acteur, filtres.marqueId, "lecture");
  const marques = await prisma.marque.findMany({
    where: { AND: [whereMarques(acteur), { archive: false }, filtres.marqueId ? { id: filtres.marqueId } : {}] },
    select: { id: true, nom: true },
    orderBy: { nom: "asc" },
  });
  const lignes = await prisma.reglage.findMany({ where: { cle: { in: marques.map((m) => cleInspiration(m.id)) } }, select: { cle: true, valeur: true } });
  const parCle = new Map(lignes.map((l) => [l.cle, l.valeur]));
  return marques.flatMap((m) =>
    lireValeur(parCle.get(cleInspiration(m.id)))
      .filter((c) => (!filtres.reseau || c.reseau === filtres.reseau) && (c.actif || filtres.actifsSeulement === false))
      .sort((a, b) => Number(b.priorite === "HAUTE") - Number(a.priorite === "HAUTE"))
      .map((c) => ({ ...c, marqueId: m.id, marque: m.nom })),
  );
}
