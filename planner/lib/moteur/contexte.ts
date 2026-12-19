/**
 * Lecture d'une cible et de tout ce qu'un fournisseur doit en savoir
 * (`ContexteCible`), à partir de la base.
 */
import type { Fournisseur, StatutCible } from "@myc/planner-prisma";

import { urlApplication } from "@planner/lib/config";
import { prisma } from "@planner/lib/db";
import type { ContexteCible } from "@planner/lib/fournisseurs/types";
import type { ModePublication } from "@planner/lib/mode";
import { nomPublication } from "@planner/lib/publications/nom";
import { lireOptions, regleFormat, texteEffectif } from "@planner/lib/reseaux";

export interface CibleChargee {
  ctx: ContexteCible;
  publicationId: string;
  marqueId: string;
  statut: StatutCible;
  tentatives: number;
  /** Fournisseur figé lors de la prise ; null si la cible n'a jamais été prise. */
  fournisseurFige: Fournisseur | null;
  envoyeLe: Date | null;
  /** Instant prévu ; null pour une publication sans date (ne devrait pas arriver pour une cible prise). */
  dateProgrammee: Date | null;
}

/** Une adresse de média relative (stockage local) devient complète. */
export function adresseComplete(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return `${urlApplication()}${url.startsWith("/") ? "" : "/"}${url}`;
}

export async function chargerCible(
  cibleId: string,
  passage: { mode: ModePublication; maintenant: Date },
): Promise<CibleChargee | null> {
  const cible = await prisma.cible.findUnique({
    where: { id: cibleId },
    include: {
      canal: {
        select: {
          id: true,
          reseau: true,
          libelle: true,
          sousType: true,
          fournisseur: true,
          metricoolBlogId: true,
        },
      },
      publication: {
        select: {
          id: true,
          marqueId: true,
          titre: true,
          texte: true,
          dateProgrammee: true,
          fuseau: true,
          premierCommentaire: true,
          creeParId: true,
          marque: { select: { id: true, nom: true } },
          medias: {
            orderBy: { position: "asc" },
            select: {
              media: {
                select: {
                  id: true,
                  nom: true,
                  type: true,
                  mime: true,
                  url: true,
                  largeur: true,
                  hauteur: true,
                  dureeSecondes: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!cible) return null;
  const { publication, canal } = cible;
  const regle = regleFormat(canal.reseau, cible.format);

  const ctx: ContexteCible = {
    mode: passage.mode,
    maintenant: passage.maintenant,
    cible: {
      id: cible.id,
      format: cible.format,
      titre: cible.titre,
      options: lireOptions(cible.options),
      tentative: cible.tentatives,
      idExterne: cible.idExterne,
    },
    publication: {
      id: publication.id,
      nom: nomPublication(publication),
      dateProgrammee: publication.dateProgrammee ?? passage.maintenant,
      fuseau: publication.fuseau,
      premierCommentaire: publication.premierCommentaire,
      creeParId: publication.creeParId,
    },
    canal,
    marque: publication.marque,
    texte: texteEffectif(publication, cible),
    textePublie: regle?.textePublie ?? true,
    medias: publication.medias.map(({ media }) => ({ ...media, url: adresseComplete(media.url) })),
  };

  return {
    ctx,
    publicationId: publication.id,
    marqueId: publication.marqueId,
    statut: cible.statut,
    tentatives: cible.tentatives,
    fournisseurFige: cible.fournisseur,
    envoyeLe: cible.envoyeLe,
    dateProgrammee: publication.dateProgrammee,
  };
}
