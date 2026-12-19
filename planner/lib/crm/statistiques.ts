/**
 * Chiffres du mois d'un client, pour l'espace client du CRM.
 *
 * Le CRM appelle `GET /api/crm/statistiques?prospect=<id CRM>&mois=AAAA-MM`
 * (secret partagé CRM_STATS_SECRET). Les clients du Planner reliés à cette
 * fiche CRM (`Marque.crmProspectId`) sont lus avec les droits d'un
 * administrateur, puis réduits à ce qu'un client peut voir : des chiffres,
 * aucun jeton, aucune note interne, aucun détail d'erreur.
 */
import type { Reseau } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import type { ActeurUtilisateur } from "@planner/lib/permissions";
import { chargerRechercheSites } from "@planner/lib/recherche/lecture";
import { cleDuJour } from "@planner/lib/statistiques/calcul";
import type { CriteresStats } from "@planner/lib/statistiques/criteres";
import { chargerStatistiques } from "@planner/lib/statistiques/lecture";

export interface CompteMois {
  reseau: Reseau;
  libelle: string;
  abonnes: number | null;
  /** Abonnés gagnés (ou perdus) sur le mois. */
  evolutionAbonnes: number | null;
  vues: number | null;
  portee: number | null;
  interactions: number | null;
  publications: number;
  /** Le même compte le mois d'avant (null s'il n'avait aucun chiffre). */
  avant: { abonnes: number | null; vues: number | null; interactions: number | null } | null;
}

export interface SiteMois {
  libelle: string;
  clics: number;
  impressions: number;
  position: number | null;
  avant: { clics: number; impressions: number; position: number | null } | null;
}

export interface StatistiquesMois {
  mois: string;
  periode: { debut: string; fin: string };
  comptes: CompteMois[];
  sites: SiteMois[];
  /** Le client a au moins un compte ou un site dont les chiffres remontent. */
  suivi: boolean;
}

/** « 2026-11 » → premier et dernier jour du mois. */
export function bornesDuMois(mois: string): { du: string; au: string } {
  const [a, m] = mois.split("-").map(Number);
  const fin = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { du: `${mois}-01`, au: `${mois}-${String(fin).padStart(2, "0")}` };
}

export function moisPrecedent(mois: string): string {
  const [a, m] = mois.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function criteres(mois: string, marqueId: string): CriteresStats {
  const { du, au } = bornesDuMois(mois);
  return { jours: 30, du, au, comparer: null, compareDu: null, compareAu: null, marqueId, reseau: null };
}

async function acteurSysteme(): Promise<ActeurUtilisateur> {
  const admin = await prisma.user.findFirstOrThrow({
    where: { role: "ADMIN", actif: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, nom: true, role: true },
  });
  return { type: "utilisateur", id: admin.id, nom: admin.nom, role: admin.role, toutesLesMarques: true };
}

export async function statistiquesDuMois(
  prospectId: string,
  mois: string,
  maintenant: Date = new Date(),
): Promise<StatistiquesMois | null> {
  const marques = await prisma.marque.findMany({
    where: { crmProspectId: prospectId, archive: false },
    select: { id: true },
  });
  if (marques.length === 0) return null;

  const acteur = await acteurSysteme();
  const avantMois = moisPrecedent(mois);
  const { du, au } = bornesDuMois(mois);
  const fin = au > cleDuJour(maintenant) ? cleDuJour(maintenant) : au;

  const comptes: CompteMois[] = [];
  const sites: SiteMois[] = [];
  for (const marque of marques) {
    const c = criteres(mois, marque.id);
    const p = criteres(avantMois, marque.id);
    const [stats, statsAvant, recherche] = await Promise.all([
      chargerStatistiques(acteur, c, maintenant),
      chargerStatistiques(acteur, p, maintenant),
      chargerRechercheSites(
        acteur,
        { ...c, comparer: "choisie", compareDu: bornesDuMois(avantMois).du, compareAu: bornesDuMois(avantMois).au },
        maintenant,
      ),
    ]);
    const avantParId = new Map(statsAvant.comptes.map((x) => [x.id, x]));
    for (const x of stats.comptes) {
      if (x.reseau === "SITE_WEB" || x.reseau === "GBP") continue;
      const aChiffre = x.abonnes !== null || x.vues !== null || x.interactions !== null;
      if (!aChiffre && x.publications === 0) continue;
      const a = avantParId.get(x.id);
      const avant =
        a && (a.abonnes !== null || a.vues !== null || a.interactions !== null)
          ? { abonnes: a.abonnes, vues: a.vues, interactions: a.interactions }
          : null;
      comptes.push({
        reseau: x.reseau,
        libelle: x.libelle,
        abonnes: x.abonnes,
        evolutionAbonnes: x.evolutionAbonnes,
        vues: x.vues,
        portee: x.portee,
        interactions: x.interactions,
        publications: x.publications,
        avant,
      });
    }
    for (const s of recherche.sites) {
      if (s.etat !== "RELIE" || !s.totaux) continue;
      sites.push({
        libelle: s.libelle,
        clics: s.totaux.clics,
        impressions: s.totaux.impressions,
        position: s.totaux.position,
        avant: s.avant ? { clics: s.avant.clics, impressions: s.avant.impressions, position: s.avant.position } : null,
      });
    }
  }
  return {
    mois,
    periode: { debut: du, fin },
    comptes,
    sites,
    suivi: comptes.some((c) => c.abonnes !== null || c.vues !== null) || sites.length > 0,
  };
}
