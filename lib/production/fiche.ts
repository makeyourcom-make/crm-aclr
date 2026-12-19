/**
 * Production d'une entreprise du CRM : ses comptes de production (marques du
 * Planner reliées par `Marque.crmProspectId`), lus directement dans la base
 * « planner » via le client @myc/planner-prisma.
 *
 * Serveur uniquement. Ne renvoie rien si l'utilisateur du CRM n'a pas de
 * compte de production (connexion unique, planner/auth-crm.ts).
 */
import "server-only";

import { auth } from "@planner/auth-crm";
import { prisma as planner } from "@planner/lib/db";

export interface CompteProduction {
  marqueId: string;
  nom: string;
  couleur: string;
  logoUrl: string | null;
  validationRequise: boolean;
  validationTaciteHeures: number | null;
  canaux: { reseau: string; libelle: string; statut: "CONNECTE" | "A_RECONNECTER" | "NON_CONNECTE"; actif: boolean }[];
  aValider: number;
  correctionsDemandees: number;
  programmees7j: number;
  programmees30j: number;
  publiees30j: number;
  enErreur: number;
  brouillons: number;
  derniereParution: string | null;
  prochaine: string | null;
}

export type ProductionFiche =
  | { acces: false }
  | { acces: true; comptes: CompteProduction[] };

const JOUR = 86_400_000;

export async function chargerProductionFiche(prospectId: string, maintenant = new Date()): Promise<ProductionFiche> {
  const session = await auth().catch(() => null);
  if (!session) return { acces: false };

  const marques = await planner.marque.findMany({
    where: { crmProspectId: prospectId, archive: false },
    orderBy: { nom: "asc" },
    select: {
      id: true,
      nom: true,
      couleur: true,
      logoUrl: true,
      validationRequise: true,
      validationTaciteHeures: true,
      canaux: {
        where: { actif: true },
        orderBy: [{ reseau: "asc" }, { ordre: "asc" }],
        select: { reseau: true, libelle: true, statutConnexion: true, actif: true },
      },
    },
  });
  if (marques.length === 0) return { acces: true, comptes: [] };

  const ids = marques.map((m) => m.id);
  const dans7 = new Date(maintenant.getTime() + 7 * JOUR);
  const dans30 = new Date(maintenant.getTime() + 30 * JOUR);
  const il30 = new Date(maintenant.getTime() - 30 * JOUR);

  const [aValider, corrections, prog7, prog30, pub30, erreurs, brouillons, derniere, prochaine] = await Promise.all([
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: "PROGRAMME", validation: "EN_ATTENTE" }, _count: true }),
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: { in: ["PROGRAMME", "BROUILLON"] }, validation: "MODIFS_DEMANDEES" }, _count: true }),
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: "PROGRAMME", dateProgrammee: { gte: maintenant, lte: dans7 } }, _count: true }),
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: "PROGRAMME", dateProgrammee: { gte: maintenant, lte: dans30 } }, _count: true }),
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: { in: ["PUBLIE", "PARTIEL"] }, publieLe: { gte: il30 } }, _count: true }),
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: { in: ["ERREUR", "PARTIEL"] } }, _count: true }),
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: "BROUILLON" }, _count: true }),
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: { in: ["PUBLIE", "PARTIEL"] } }, _max: { publieLe: true } }),
    planner.publication.groupBy({ by: ["marqueId"], where: { marqueId: { in: ids }, statut: "PROGRAMME", dateProgrammee: { gte: maintenant } }, _min: { dateProgrammee: true } }),
  ]);
  const n = (rows: { marqueId: string; _count: number }[], id: string) => rows.find((r) => r.marqueId === id)?._count ?? 0;

  return {
    acces: true,
    comptes: marques.map((m) => ({
      marqueId: m.id,
      nom: m.nom,
      couleur: m.couleur,
      logoUrl: m.logoUrl,
      validationRequise: m.validationRequise,
      validationTaciteHeures: m.validationTaciteHeures,
      canaux: m.canaux.map((c) => ({ reseau: c.reseau, libelle: c.libelle, statut: c.statutConnexion, actif: c.actif })),
      aValider: n(aValider, m.id),
      correctionsDemandees: n(corrections, m.id),
      programmees7j: n(prog7, m.id),
      programmees30j: n(prog30, m.id),
      publiees30j: n(pub30, m.id),
      enErreur: n(erreurs, m.id),
      brouillons: n(brouillons, m.id),
      derniereParution: derniere.find((r) => r.marqueId === m.id)?._max.publieLe?.toISOString() ?? null,
      prochaine: prochaine.find((r) => r.marqueId === m.id)?._min.dateProgrammee?.toISOString() ?? null,
    })),
  };
}
