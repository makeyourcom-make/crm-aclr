/**
 * Fiche de marque des clients (contrat, section 43) : ton, sujets, interdits,
 * objectifs, rythme. Rangée dans `Reglage`, une ligne par client
 * (`fiche-marque:<marqueId>`), sans changer le schéma Prisma. Réservée à
 * l'équipe ; Claude ne lit que les fiches relues par une personne.
 */
import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { SchemaContenu, SchemaFiche, type ContenuFiche, type FicheMarque } from "@planner/lib/fiche-marque/regles";
import { estEquipe, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";

export const cleFicheMarque = (marqueId: string) => `fiche-marque:${marqueId}`;

const SchemaSaisie = z.object({
  contenu: SchemaContenu,
  /** `modifieLe` de la fiche affichée ; null si elle n'existait pas. */
  version: z.string().nullable(),
});

async function exigerEquipeSur(acteur: Acteur, marqueId: string, niveau: "lecture" | "ecriture"): Promise<ActeurUtilisateur> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "La fiche de marque est réservée à l'équipe.");
  await exigerAccesMarque(acteur, marqueId, niveau);
  return acteur;
}

/** Illisible : on s'arrête, plutôt que d'écraser la fiche au prochain enregistrement. */
const lireValeur = (valeur: string | undefined): FicheMarque | null => (valeur ? SchemaFiche.parse(JSON.parse(valeur)) : null);

export async function lireFicheMarque(acteur: Acteur, marqueId: string): Promise<FicheMarque | null> {
  await exigerEquipeSur(acteur, marqueId, "lecture");
  const ligne = await prisma.reglage.findUnique({ where: { cle: cleFicheMarque(marqueId) }, select: { valeur: true } });
  return lireValeur(ligne?.valeur);
}

async function ecrire(membre: ActeurUtilisateur, marqueId: string, suite: (avant: FicheMarque | null) => FicheMarque): Promise<FicheMarque> {
  const cle = cleFicheMarque(marqueId);
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
    const fiche = suite(lireValeur(ligne?.valeur));
    const valeur = JSON.stringify(fiche);
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId: membre.id }, update: { valeur, majParId: membre.id } });
    return fiche;
  });
}

/** Enregistrée par une personne : la fiche est alors relue, et Claude peut s'en servir. */
export async function enregistrerFicheMarque(acteur: Acteur, marqueId: string, saisie: unknown, maintenant: Date = new Date()): Promise<FicheMarque> {
  const lu = SchemaSaisie.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  const membre = await exigerEquipeSur(acteur, marqueId, "ecriture");
  const fiche = await ecrire(membre, marqueId, (avant) => {
    if ((avant?.modifieLe ?? null) !== lu.data.version) {
      throw new ErreurMetier(
        `${avant?.modifiePar ?? "Quelqu'un"} a changé cette fiche entre-temps. Copie ton texte, puis recharge la page pour repartir de la dernière version.`,
      );
    }
    return { contenu: lu.data.contenu, relue: true, modifieLe: maintenant.toISOString(), modifiePar: membre.nom };
  });
  await audit("fiche_marque.enregistree", { userId: membre.id, entite: "Marque", entiteId: marqueId });
  return fiche;
}

/** Texte préparé par Claude. Ne remplace jamais une fiche relue par une personne. */
export async function preparerFicheMarque(acteur: Acteur, marqueId: string, contenu: ContenuFiche, maintenant: Date = new Date()): Promise<FicheMarque> {
  const membre = await exigerEquipeSur(acteur, marqueId, "ecriture");
  const lu = SchemaContenu.parse(contenu);
  const fiche = await ecrire(membre, marqueId, (avant) => {
    if (avant?.relue) throw new ErreurMetier("Cette fiche a déjà été relue par l'équipe : elle ne se remplace pas.");
    return { contenu: lu, relue: false, modifieLe: maintenant.toISOString(), modifiePar: "Claude" };
  });
  await audit("fiche_marque.preparee", { userId: membre.id, entite: "Marque", entiteId: marqueId });
  return fiche;
}
