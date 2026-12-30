/**
 * État des retours des clients sur leurs publications (contrat, section 40).
 *
 * Le message lui-même est un `Commentaire` visible du client. Ici, on garde
 * seulement où en est l'équipe : à traiter ou traité, et la correction proposée
 * par Claude. Rangé dans `Reglage`, sans changer le schéma Prisma : une ligne
 * par publication, `retour:<publicationId>`.
 *
 * Sans dépendance vers le workflow, qui s'en sert dans ses transactions.
 */
import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { prisma } from "@planner/lib/db";

const PREFIXE = "retour:";
export const cleRetour = (publicationId: string) => `${PREFIXE}${publicationId}`;

const SchemaPropositionRangee = z.object({
  id: z.string(),
  statut: z.enum(["a_valider", "acceptee", "refusee", "perimee", "posee"]),
  /** Ce que Claude a compris et ce qu'il change, en une ou deux phrases. */
  resume: z.string(),
  /** Claude ne peut pas le faire avec ce qu'il a : une personne s'en occupe. */
  aLaMain: z.boolean(),
  texte: z.string().nullable(),
  premierCommentaire: z.string().nullable(),
  textesParCompte: z.array(z.object({ canalId: z.string(), texte: z.string() })),
  mediaIds: z.array(z.string()).nullable(),
  titresParCompte: z.array(z.object({ canalId: z.string(), titre: z.string() })).default([]),
  /** Nouvelle date, en heure locale de la publication. */
  heureLocale: z.string().nullable().default(null),
  /** Il manque une précision ou un fichier : la question au client, prête à envoyer. « posee » : elle est partie. */
  question: z.string().nullable().default(null),
  /** Le contenu de la publication au moment de la proposition. */
  empreinte: z.string(),
  creeLe: z.string(),
  decideParNom: z.string().nullable(),
});
export type PropositionRangee = z.infer<typeof SchemaPropositionRangee>;

const SchemaRetour = z.object({
  ouvert: z.boolean(),
  /** Premier message du client resté sans suite. */
  depuis: z.string(),
  dernier: z.object({ auteurNom: z.string(), texte: z.string(), le: z.string() }),
  traiteParNom: z.string().nullable(),
  /** L'équipe a reçu l'e-mail de ce message ; null : on laisse à Claude le temps de préparer la correction. */
  prevenuLe: z.string().nullable(),
  proposition: SchemaPropositionRangee.nullable(),
});
export type RetourRange = z.infer<typeof SchemaRetour>;

function lire(valeur: string | undefined): RetourRange | null {
  return valeur ? SchemaRetour.parse(JSON.parse(valeur)) : null;
}

/** Change le retour d'une publication, un geste à la fois. `null` rendu par le geste : rien à écrire. */
export async function changerRetour(
  tx: Prisma.TransactionClient,
  publicationId: string,
  geste: (retour: RetourRange | null) => RetourRange | null,
): Promise<void> {
  const cle = cleRetour(publicationId);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
  const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
  const suivant = geste(lire(ligne?.valeur));
  if (!suivant) return;
  const valeur = JSON.stringify(suivant);
  await tx.reglage.upsert({ where: { cle }, create: { cle, valeur }, update: { valeur } });
}

/** Le client vient d'écrire : le retour s'ouvre, et une proposition faite avant ce message ne vaut plus. */
export async function ouvrirRetour(
  tx: Prisma.TransactionClient,
  publicationId: string,
  message: { auteurNom: string; texte: string },
  /** L'équipe est prévenue autrement : pas d'e-mail de retour. */
  dejaPrevenue = false,
  maintenant: Date = new Date(),
): Promise<void> {
  const le = maintenant.toISOString();
  await changerRetour(tx, publicationId, (retour) => ({
    ouvert: true,
    depuis: retour?.ouvert ? retour.depuis : le,
    dernier: { ...message, le },
    traiteParNom: null,
    prevenuLe: dejaPrevenue ? le : null,
    proposition: null,
  }));
}

export async function effacerRetour(tx: Prisma.TransactionClient, publicationId: string): Promise<void> {
  await tx.reglage.deleteMany({ where: { cle: cleRetour(publicationId) } });
}

/** Retours de ces publications (toutes, sans liste), par identifiant de publication. */
export async function lireRetours(publicationIds?: readonly string[]): Promise<Map<string, RetourRange>> {
  if (publicationIds?.length === 0) return new Map();
  const lignes = await prisma.reglage.findMany({
    where: { cle: publicationIds ? { in: publicationIds.map(cleRetour) } : { startsWith: PREFIXE } },
    select: { cle: true, valeur: true },
  });
  const retours = new Map<string, RetourRange>();
  for (const { cle, valeur } of lignes) {
    try {
      const retour = lire(valeur);
      if (retour) retours.set(cle.slice(PREFIXE.length), retour);
    } catch (erreur) {
      // Une ligne illisible ne doit pas cacher les autres retours.
      console.error(`[retours] ${cle} est illisible`, erreur);
    }
  }
  return retours;
}
