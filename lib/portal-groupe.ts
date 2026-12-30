/**
 * Sociétés d'un même client réunies dans un seul espace client.
 *
 * Le lien est posé par l'administrateur, fiche entreprise > « Espace client ».
 * Il n'est jamais déduit d'une adresse e-mail : le client peut changer la
 * sienne, cela ne doit pas lui ouvrir les factures d'une autre société.
 */
import { randomUUID } from "node:crypto";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import type { EntrepriseClient } from "@/lib/portal-groupe-regles";

/** Les sociétés de l'espace, celle demandée comprise, par ordre alphabétique. */
export async function entreprisesDuGroupe(prospectId: string): Promise<EntrepriseClient[]> {
  const lien = await prisma.clientGroupeEntreprise.findUnique({ where: { prospectId }, select: { groupeId: true } });
  const membres = lien
    ? await prisma.clientGroupeEntreprise.findMany({ where: { groupeId: lien.groupeId }, select: { prospectId: true } })
    : [];
  const ids = [...new Set([prospectId, ...membres.map((m) => m.prospectId)])];
  const fiches = await prisma.prospect.findMany({
    // Une fiche fusionnée n'a plus rien à montrer : sa fiche maître la remplace.
    where: { id: { in: ids }, OR: [{ id: prospectId }, { mergedIntoId: null }] },
    select: { id: true, raisonSociale: true },
  });
  return fiches
    .map((f) => ({ id: f.id, nom: f.raisonSociale, marques: null }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

export type ResultatGroupe = { ok: true } | { ok: false; erreur: string };

/** Réunit deux sociétés (et leurs groupes, si elles en ont déjà un) dans le même espace. */
export async function reunirEntreprises(aId: string, bId: string): Promise<ResultatGroupe> {
  if (aId === bId) return { ok: false, erreur: "C'est la même société." };
  const fiches = await prisma.prospect.findMany({
    where: { id: { in: [aId, bId] } },
    select: { id: true, mergedIntoId: true },
  });
  if (fiches.length !== 2) return { ok: false, erreur: "Entreprise introuvable." };
  if (fiches.some((f) => f.mergedIntoId)) return { ok: false, erreur: "Fiche fusionnée : choisis la fiche maître." };

  await prisma.$transaction(async (tx) => {
    const liens = await tx.clientGroupeEntreprise.findMany({ where: { prospectId: { in: [aId, bId] } } });
    const groupeId = liens.find((l) => l.prospectId === aId)?.groupeId ?? liens[0]?.groupeId ?? randomUUID();
    await tx.clientGroupeEntreprise.updateMany({
      where: { groupeId: { in: liens.map((l) => l.groupeId) } },
      data: { groupeId },
    });
    await tx.clientGroupeEntreprise.createMany({
      data: [aId, bId].map((prospectId) => ({ prospectId, groupeId })),
      skipDuplicates: true,
    });
  });
  return { ok: true };
}

/** Sort une société de l'espace commun. Un groupe d'une seule société n'en est plus un. */
export async function sortirDuGroupe(prospectId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const lien = await tx.clientGroupeEntreprise.findUnique({ where: { prospectId } });
    if (!lien) return;
    await tx.clientGroupeEntreprise.delete({ where: { prospectId } });
    const reste = await tx.clientGroupeEntreprise.count({ where: { groupeId: lien.groupeId } });
    if (reste < 2) await tx.clientGroupeEntreprise.deleteMany({ where: { groupeId: lien.groupeId } });
  });
}

/** Fusion de doublons : la fiche maître prend la place du doublon dans l'espace commun. */
export async function remplacerDansLeGroupe(tx: Prisma.TransactionClient, sourceId: string, cibleId: string): Promise<void> {
  const [source, cible] = await Promise.all([
    tx.clientGroupeEntreprise.findUnique({ where: { prospectId: sourceId } }),
    tx.clientGroupeEntreprise.findUnique({ where: { prospectId: cibleId } }),
  ]);
  if (!source) return;
  await tx.clientGroupeEntreprise.delete({ where: { prospectId: sourceId } });
  if (!cible) await tx.clientGroupeEntreprise.create({ data: { prospectId: cibleId, groupeId: source.groupeId } });
}
