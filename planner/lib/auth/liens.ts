/**
 * Liens de partage : validation sans compte, par marque (route /p/[jeton]).
 *
 * Le jeton de l'adresse n'est jamais stocké en clair : on retrouve le lien par
 * son hachage SHA-256. Un lien révoqué, expiré ou rattaché à une marque
 * archivée ne donne accès à rien.
 */
import { hacherJeton } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import type { ActeurLien } from "@planner/lib/permissions";

export interface EtatLien {
  revoqueLe: Date | null;
  expireLe: Date | null;
}

/** Un lien est-il encore valable à cet instant ? (fonction pure) */
export function lienValable(lien: EtatLien, maintenant: Date = new Date()): boolean {
  if (lien.revoqueLe !== null) return false;
  if (lien.expireLe !== null && lien.expireLe.getTime() <= maintenant.getTime()) return false;
  return true;
}

/**
 * Retrouve l'acteur « lien » à partir du jeton de l'adresse, ou null si le
 * lien est inconnu, révoqué ou expiré. `nom` vaut le libellé du lien tant que
 * la personne n'a pas donné le sien.
 */
export async function acteurDepuisLien(
  jeton: string,
  maintenant: Date = new Date(),
): Promise<(ActeurLien & { marqueNom: string }) | null> {
  if (!jeton || jeton.length < 20 || jeton.length > 200) return null;
  const lien = await prisma.lienPartage.findUnique({
    where: { tokenHash: hacherJeton(jeton) },
    select: {
      id: true,
      marqueId: true,
      libelle: true,
      droit: true,
      revoqueLe: true,
      expireLe: true,
      marque: { select: { nom: true, archive: true } },
    },
  });
  if (!lien || lien.marque.archive || !lienValable(lien, maintenant)) return null;

  // Trace de la dernière ouverture, affichée sur la fiche du client. Une
  // écriture au plus toutes les cinq minutes par lien ; un échec ne bloque rien.
  const ilYaCinqMinutes = new Date(maintenant.getTime() - 5 * 60_000);
  await prisma.lienPartage
    .updateMany({
      where: {
        id: lien.id,
        OR: [{ dernierAccesLe: null }, { dernierAccesLe: { lt: ilYaCinqMinutes } }],
      },
      data: { dernierAccesLe: maintenant },
    })
    .catch(() => undefined);

  return {
    type: "lien",
    lienId: lien.id,
    marqueId: lien.marqueId,
    nom: lien.libelle,
    droit: lien.droit,
    marqueNom: lien.marque.nom,
  };
}
