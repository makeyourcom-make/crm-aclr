/**
 * Retrait d'un envoi qui n'est pas encore en ligne : publication annulée dans
 * les minutes qui précèdent l'heure prévue, ou entre deux essais.
 *
 * - cible « envoyée » (ou brouillon déposé chez le fournisseur) : la
 *   publication distante est supprimée, puis la cible passe à ANNULE ;
 * - cible en attente d'un nouvel essai : rien n'existe ailleurs, elle passe à
 *   ANNULE ;
 * - cible que le moteur traite à l'instant : refus, à réessayer une minute
 *   plus tard ;
 * - cible déjà en ligne : refus (on le dit, et son état est mis à jour).
 *
 * L'appelant est `annuler(acteur, publicationId)` du workflow, qui a déjà
 * vérifié le droit d'écriture sur la publication et qui la clôt ensuite : ici,
 * on ne change que la cible.
 */
import type { Fournisseur } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { CODE_RETRAIT_A_LA_MAIN } from "@planner/lib/fiches-google/envoi";
import { ErreurFournisseur, type FournisseurPublication } from "@planner/lib/fournisseurs/types";
import type { ModePublication } from "@planner/lib/mode";
import { BAIL_MINUTES } from "@planner/lib/moteur/constantes";
import { chargerCible } from "@planner/lib/moteur/contexte";
import { recalculerStatut } from "@planner/lib/publications/workflow";

export interface DependancesRetrait {
  mode: ModePublication;
  fournisseurParId(id: Fournisseur): FournisseurPublication;
}

export type ResultatRetrait = { ok: boolean; raison?: string };

const OCCUPE =
  "Le moteur s'occupe de cet envoi en ce moment même. Attends une minute, puis réessaie.";
const DEJA_EN_LIGNE =
  "Cet envoi est déjà en ligne : il ne peut plus être retiré d'ici. Supprime la publication directement sur le réseau si besoin.";

export async function retirerEnvoi(
  cibleId: string,
  deps: DependancesRetrait,
  maintenant: Date = new Date(),
): Promise<ResultatRetrait> {
  const cible = cibleId
    ? await prisma.cible.findUnique({
        where: { id: cibleId },
        select: { id: true, statut: true, idExterne: true, verrouJusqua: true },
      })
    : null;
  if (!cible) return { ok: false, raison: "Cet envoi est introuvable. Recharge la page." };

  switch (cible.statut) {
    case "EN_ATTENTE":
    case "ANNULE":
    case "ERREUR":
      // Rien n'est en route chez un fournisseur.
      return { ok: true };
    case "PUBLIE":
      return { ok: false, raison: DEJA_EN_LIGNE };
    case "A_PUBLIER_MANUELLEMENT":
      if (!cible.idExterne) return { ok: true };
      break;
    case "PREPARATION":
      // Un bail, même expiré : le moteur doit d'abord dire si l'envoi est parti.
      if (cible.verrouJusqua !== null) return { ok: false, raison: OCCUPE };
      break;
    case "ENVOYE":
      break;
  }

  // On prend la cible pour nous, comme le ferait un passage.
  const bail = new Date(maintenant.getTime() + BAIL_MINUTES * 60_000);
  const prise = await prisma.cible.updateMany({
    where: {
      id: cible.id,
      statut: cible.statut,
      OR: [{ verrouJusqua: null }, { verrouJusqua: { lte: maintenant } }],
    },
    data: { verrouJusqua: bail },
  });
  if (prise.count === 0) return { ok: false, raison: OCCUPE };

  const rendre = () =>
    prisma.cible.updateMany({
      where: { id: cible.id, statut: cible.statut, verrouJusqua: bail },
      data: { verrouJusqua: null },
    });

  try {
    const c = await chargerCible(cible.id, { mode: deps.mode, maintenant });
    if (!c) {
      return { ok: false, raison: "Cet envoi est introuvable. Recharge la page." };
    }
    const fournisseurId = c.fournisseurFige ?? c.ctx.canal.fournisseur;
    const fournisseur = deps.fournisseurParId(fournisseurId);
    let dejaEnLigne: { urlPublique: string | null } | null = null;

    if (c.ctx.cible.idExterne) {
      // Elle est peut-être partie entre-temps : on regarde avant de supprimer.
      if (cible.statut === "ENVOYE" && fournisseur.verifier) {
        try {
          const etat = await fournisseur.verifier(c.ctx);
          if (etat.statut === "PUBLIE") dejaEnLigne = { urlPublique: etat.urlPublique ?? null };
        } catch {
          // Le suivi ne répond pas : on tente quand même le retrait.
        }
      }
      if (!dejaEnLigne) {
        if (!fournisseur.annuler) {
          await rendre();
          return {
            ok: false,
            raison: `${fournisseur.nom} ne permet pas de retirer un envoi déjà remis. Supprime-le directement là-bas.`,
          };
        }
        try {
          await fournisseur.annuler(c.ctx);
        } catch (erreur) {
          await rendre();
          if (!(erreur instanceof ErreurFournisseur)) {
            console.error(`[moteur] retrait impossible auprès de ${fournisseur.id}`, erreur);
          }
          if (erreur instanceof ErreurFournisseur && erreur.code === CODE_RETRAIT_A_LA_MAIN) {
            return { ok: false, raison: erreur.messageClair };
          }
          return {
            ok: false,
            raison: `Le retrait auprès de ${fournisseur.nom} n'a pas abouti : l'envoi y est toujours programmé. Réessaie dans un instant, ou supprime-le directement dans ${fournisseur.nom}.`,
          };
        }
      }
    }

    const termine = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM publications WHERE id = ${c.publicationId} FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM cibles WHERE id = ${cible.id} FOR UPDATE`;
        const ligne = await tx.cible.findUnique({
          where: { id: cible.id },
          select: { statut: true },
        });
        if (!ligne || ligne.statut !== cible.statut) return false;
        const ou = { publicationId: c.publicationId, marqueId: c.marqueId };
        const detail = {
          cibleId: cible.id,
          reseau: c.ctx.canal.reseau,
          canal: c.ctx.canal.libelle,
          fournisseur: fournisseurId,
        };
        if (dejaEnLigne) {
          await tx.cible.update({
            where: { id: cible.id },
            data: {
              statut: "PUBLIE",
              publieLe: maintenant,
              urlPublique: dejaEnLigne.urlPublique,
              verrouJusqua: null,
              prochaineTentativeLe: null,
              erreur: null,
              erreurCode: null,
            },
          });
          await tx.evenement.create({
            data: {
              ...ou,
              action: "cible.publiee",
              detail: {
                ...detail,
                ...(dejaEnLigne.urlPublique ? { urlPublique: dejaEnLigne.urlPublique } : {}),
              },
            },
          });
        } else {
          await tx.cible.update({
            where: { id: cible.id },
            data: {
              statut: "ANNULE",
              verrouJusqua: null,
              prochaineTentativeLe: null,
              erreur: null,
              erreurCode: null,
            },
          });
          await tx.evenement.create({
            data: {
              ...ou,
              action: "cible.retiree",
              detail: { ...detail, retraitChezFournisseur: Boolean(c.ctx.cible.idExterne) },
            },
          });
        }
        await recalculerStatut(tx, c.publicationId);
        return true;
      },
      { maxWait: 10_000, timeout: 20_000 },
    );
    if (!termine) return { ok: false, raison: OCCUPE };
    return dejaEnLigne ? { ok: false, raison: DEJA_EN_LIGNE } : { ok: true };
  } catch (erreur) {
    console.error("[moteur] retrait d'un envoi interrompu", erreur);
    await rendre().catch(() => undefined);
    return {
      ok: false,
      raison: "Le retrait n'a pas abouti. Réessaie dans un instant.",
    };
  }
}
