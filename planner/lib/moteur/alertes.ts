/**
 * Alertes du moteur à l'équipe, chacune une seule fois par publication :
 *
 *   validation en retard   l'heure est passée sans l'accord du client (règle 6)
 *   échec de publication   au moins un réseau a échoué et plus rien n'est en route
 *
 * Le témoin (`alerteRetardEnvoyeeLe`, `alerteErreurEnvoyeeLe`) est posé par une
 * seule requête qui saute les lignes déjà verrouillées : deux passages lancés
 * en même temps ne peuvent pas alerter deux fois. Les e-mails partent après,
 * et leur échec ne fait jamais échouer le passage.
 *
 * Destinataires : l'auteur de la publication s'il est joignable, et les
 * administrateurs actifs.
 */
import { Prisma } from "@myc/planner-prisma";

import { formatLongDansFuseau } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import {
  emailEchecPublication,
  emailValidationEnRetard,
  type EchecCible,
  type PublicationPourEmail,
} from "@planner/lib/emails";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import { envoyerEmail } from "@planner/lib/mailer";
import { LIMITE_ALERTES } from "@planner/lib/moteur/constantes";
import { filtreMarques, instantSql } from "@planner/lib/moteur/sql";
import { lienPublicationEquipe } from "@planner/lib/notifications";
import { nomPublication } from "@planner/lib/publications/nom";

interface Destinataire {
  nom: string;
  email: string;
}

/** Filtre facultatif des destinataires (tests : ne jamais écrire aux comptes des autres). */
export type FiltreDestinataire = (email: string) => boolean;

async function destinatairesEquipe(
  creeParId: string | null,
  autorise?: FiltreDestinataire,
): Promise<Destinataire[]> {
  const [auteur, admins] = await Promise.all([
    creeParId
      ? prisma.user.findUnique({
          where: { id: creeParId },
          select: { nom: true, email: true, actif: true, role: true },
        })
      : null,
    prisma.user.findMany({
      where: { role: "ADMIN", actif: true },
      orderBy: { createdAt: "asc" },
      select: { nom: true, email: true },
    }),
  ]);
  const liste: Destinataire[] = [];
  if (auteur && auteur.actif && auteur.role !== "CLIENT") {
    liste.push({ nom: auteur.nom, email: auteur.email });
  }
  for (const admin of admins) {
    if (!liste.some((d) => d.email === admin.email)) liste.push(admin);
  }
  return autorise ? liste.filter((d) => autorise(d.email)) : liste;
}

interface PublicationAlerte {
  id: string;
  marqueNom: string;
  creeParId: string | null;
  pourEmail: PublicationPourEmail;
  echecs: EchecCible[];
  /** Vrai si une partie des réseaux a publié ou attend une publication à la main. */
  partielle: boolean;
}

async function chargerPourAlerte(ids: string[]): Promise<PublicationAlerte[]> {
  if (ids.length === 0) return [];
  const lignes = await prisma.publication.findMany({
    where: { id: { in: ids } },
    orderBy: [{ dateProgrammee: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      titre: true,
      texte: true,
      dateProgrammee: true,
      fuseau: true,
      creeParId: true,
      marque: { select: { nom: true } },
      cibles: {
        where: { statut: { not: "ANNULE" } },
        orderBy: { canal: { ordre: "asc" } },
        select: {
          statut: true,
          erreur: true,
          format: true,
          canal: { select: { reseau: true, libelle: true } },
        },
      },
    },
  });
  return lignes.map((p) => ({
    id: p.id,
    marqueNom: p.marque.nom,
    creeParId: p.creeParId,
    pourEmail: {
      nom: nomPublication(p),
      quand: p.dateProgrammee ? formatLongDansFuseau(p.dateProgrammee, p.fuseau) : null,
      reseaux: [...new Set(p.cibles.map((c) => LIBELLES_RESEAU[c.canal.reseau]))].join(", "),
      texte: p.texte,
      article: p.cibles.some((c) => c.format === "ARTICLE"),
    },
    echecs: p.cibles
      .filter((c) => c.statut === "ERREUR")
      .map((c) => ({
        reseau: LIBELLES_RESEAU[c.canal.reseau],
        canal: c.canal.libelle,
        message:
          c.erreur?.trim() ||
          "La publication a échoué sans raison connue. Ouvre-la pour relancer l'envoi.",
      })),
    partielle: p.cibles.some((c) => c.statut === "PUBLIE" || c.statut === "A_PUBLIER_MANUELLEMENT"),
  }));
}

/**
 * Étape 1 : publications programmées dont l'heure est passée sans validation.
 * Renvoie le nombre de publications signalées.
 */
export async function alerterValidationsEnRetard(
  maintenant: Date,
  marqueIds: readonly string[] | undefined,
  autorise?: FiltreDestinataire,
): Promise<number> {
  const t = instantSql(maintenant);
  const signalees = await prisma.$transaction(
    async (tx) => {
      const lignes = await tx.$queryRaw<{ id: string; marqueId: string }[]>(Prisma.sql`
        UPDATE publications AS x
        SET "alerteRetardEnvoyeeLe" = ${t}
        WHERE x.id IN (
          SELECT p.id
          FROM publications p
          WHERE p.statut = 'PROGRAMME'
            AND p.validation NOT IN ('NON_REQUISE', 'APPROUVEE')
            AND p."dateProgrammee" IS NOT NULL
            AND p."dateProgrammee" <= ${t}
            AND p."alerteRetardEnvoyeeLe" IS NULL
            ${filtreMarques(marqueIds, "p")}
          ORDER BY p."dateProgrammee" ASC
          LIMIT ${LIMITE_ALERTES}
          FOR UPDATE SKIP LOCKED
        )
        RETURNING x.id, x."marqueId"
      `);
      if (lignes.length > 0) {
        await tx.evenement.createMany({
          data: lignes.map((l) => ({
            publicationId: l.id,
            marqueId: l.marqueId,
            action: "validation.en_retard",
          })),
        });
      }
      return lignes.map((l) => l.id);
    },
    { maxWait: 10_000, timeout: 20_000 },
  );

  try {
    for (const publication of await chargerPourAlerte(signalees)) {
      for (const destinataire of await destinatairesEquipe(publication.creeParId, autorise)) {
        const email = emailValidationEnRetard({
          nom: destinataire.nom,
          marque: publication.marqueNom,
          publication: publication.pourEmail,
          lien: lienPublicationEquipe(publication.id),
        });
        await envoyerEmail({ a: destinataire.email, ...email });
      }
    }
  } catch (erreur) {
    console.error("[moteur] e-mail « validation en retard » non envoyé", erreur);
  }
  return signalees.length;
}

/**
 * Étape 6 : publications dont au moins une cible a échoué et dont plus aucune
 * n'est en route (ni en attente, ni en préparation, ni envoyée). Cela couvre
 * les statuts « échec » et « publiée en partie », et aussi le cas où le seul
 * envoi restant est une publication à la main : l'échec n'attend pas qu'une
 * personne ait cliqué sur « Marquer comme publiée » pour être signalé.
 * Renvoie le nombre de publications signalées.
 */
export async function alerterEchecs(
  maintenant: Date,
  marqueIds: readonly string[] | undefined,
  autorise?: FiltreDestinataire,
): Promise<number> {
  const t = instantSql(maintenant);
  const lignes = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    UPDATE publications AS x
    SET "alerteErreurEnvoyeeLe" = ${t}
    WHERE x.id IN (
      SELECT p.id
      FROM publications p
      WHERE p."alerteErreurEnvoyeeLe" IS NULL
        AND p.statut IN ('EN_COURS', 'ERREUR', 'PARTIEL')
        AND EXISTS (
          SELECT 1 FROM cibles c WHERE c."publicationId" = p.id AND c.statut = 'ERREUR'
        )
        AND NOT EXISTS (
          SELECT 1 FROM cibles c
          WHERE c."publicationId" = p.id AND c.statut IN ('EN_ATTENTE', 'PREPARATION', 'ENVOYE')
        )
        ${filtreMarques(marqueIds, "p")}
      ORDER BY p."dateProgrammee" ASC NULLS LAST
      LIMIT ${LIMITE_ALERTES}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING x.id
  `);
  const signalees = lignes.map((l) => l.id);

  try {
    for (const publication of await chargerPourAlerte(signalees)) {
      if (publication.echecs.length === 0) continue;
      for (const destinataire of await destinatairesEquipe(publication.creeParId, autorise)) {
        const email = emailEchecPublication({
          nom: destinataire.nom,
          marque: publication.marqueNom,
          publication: publication.pourEmail,
          partielle: publication.partielle,
          echecs: publication.echecs,
          lien: lienPublicationEquipe(publication.id),
        });
        await envoyerEmail({ a: destinataire.email, ...email });
      }
    }
  } catch (erreur) {
    console.error("[moteur] e-mail « échec de publication » non envoyé", erreur);
  }
  return signalees.length;
}
