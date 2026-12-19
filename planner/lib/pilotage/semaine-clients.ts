/**
 * « Où en est chaque client » (contrat, section 42) : une ligne par client en
 * cours, lue pour l'accueil de l'équipe. Le dirigeant y lit l'état de chacun,
 * la community manager y lit sa semaine et les jours encore vides.
 *
 * Côté serveur uniquement. Toutes les lectures passent par les droits de l'acteur.
 */
import type { Prisma, Reseau, StatutPublication } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import { whereMarques, wherePublications, type Acteur } from "@planner/lib/permissions";
import { exigerMembreEquipe } from "@planner/lib/pilotage/acces";
import { SchemaAgent } from "@planner/lib/agent/regles";
import type { MarqueLigne } from "@planner/lib/pilotage/types";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";
import { cleDeDate, cleDuJour, dateDeCle, decalerJour } from "@planner/lib/statistiques/calcul";
import { lirePlusieursParutions } from "@planner/lib/statistiques/parutions";

const JOUR = 86_400_000;
/** Un client est « en cours » s'il a publié (par le Planner ou autrement) ou s'il a du prévu, à moins de tant de jours. */
export const JOURS_EN_COURS = 30;

export interface JourClient {
  /** « 2026-12-17 », heure suisse. */
  jour: string;
  publications: number;
  reseaux: Reseau[];
  echec: boolean;
}

export interface LigneClient {
  marque: MarqueLigne;
  /**
   * Jours avec au moins une parution, sur les sept derniers : sorties du Planner
   * et contenus vus sur Facebook, Instagram et YouTube, quel que soit l'outil.
   * null : rien de vu, et aucun compte relu depuis hier pour en être sûr.
   */
  joursPublies: number | null;
  /** Encore à sortir par le Planner, jusqu'à la fin de la semaine affichée. */
  aVenir: number;
  /** Sept jours à partir d'aujourd'hui. */
  jours: JourClient[];
  echecs: number;
  retours: number;
  aReconnecter: number;
  /** Abonnés gagnés ou perdus depuis `abonnesDepuis`, comptes mesurés au moins deux fois ; null : inconnu. */
  abonnes: number | null;
  /** « Publier tout seul » coupé par sécurité (section 50) : la raison ; null sinon. */
  agentArrete: string | null;
}

export interface SemaineClients {
  jours: string[];
  lignes: LigneClient[];
  /** Premier jour mesuré, au plus tôt il y a 30 jours ; null : aucune mesure. */
  abonnesDepuis: string | null;
  /** Clients actifs sans publication récente ni prévue, non affichés. */
  autres: number;
}

/** Rien n'est sorti depuis sept jours et rien n'est prévu. */
export function aLArret(l: Pick<LigneClient, "aVenir" | "joursPublies">): boolean {
  return l.aVenir === 0 && l.joursPublies === 0;
}

/** Ce qui demande un geste passe devant : échec, retour, client à l'arrêt, compte à reconnecter. */
export function urgence(l: Pick<LigneClient, "echecs" | "retours" | "aVenir" | "joursPublies" | "aReconnecter"> & { agentArrete?: string | null }): number {
  return (l.echecs > 0 ? 8 : 0) + (l.retours > 0 || l.agentArrete ? 4 : 0) + (aLArret(l) ? 2 : 0) + (l.aReconnecter > 0 ? 1 : 0);
}

const VISIBLES: StatutPublication[] = ["PROGRAMME", "EN_COURS", "PUBLIE", "PARTIEL", "ERREUR"];
const EN_ECHEC: StatutPublication[] = ["ERREUR", "PARTIEL"];

export async function chargerSemaineClients(
  acteur: Acteur,
  /** Publications qui ont un retour de client ouvert (lues par l'accueil). */
  retours: readonly { marqueId: string }[],
  maintenant: Date = new Date(),
): Promise<SemaineClients> {
  exigerMembreEquipe(acteur);
  const aujourdhui = cleDuJour(maintenant);
  const jours = Array.from({ length: 7 }, (_, i) => decalerJour(aujourdhui, i));
  const marquesVisibles: Prisma.MarqueWhereInput = { AND: [whereMarques(acteur, maintenant), { archive: false }] };
  const [marques, publications] = await Promise.all([
    prisma.marque.findMany({
      where: marquesVisibles,
      orderBy: { nom: "asc" },
      select: {
        id: true,
        nom: true,
        couleur: true,
        logoUrl: true,
        canaux: { where: { actif: true }, select: { id: true, statutConnexion: true } },
      },
    }),
    prisma.publication.findMany({
      where: {
        AND: [
          wherePublications(acteur, maintenant),
          { marque: { archive: false } },
          { statut: { in: VISIBLES } },
          {
            dateProgrammee: {
              gte: new Date(maintenant.getTime() - JOURS_EN_COURS * JOUR),
              lte: new Date(maintenant.getTime() + JOURS_EN_COURS * JOUR),
            },
          },
        ],
      },
      select: {
        marqueId: true,
        statut: true,
        dateProgrammee: true,
        cibles: { where: { statut: { not: "ANNULE" } }, select: { canal: { select: { reseau: true } } } },
      },
    }),
  ]);

  const parMarque = new Map<string, typeof publications>();
  for (const p of publications) parMarque.set(p.marqueId, [...(parMarque.get(p.marqueId) ?? []), p]);
  const parutions = await lirePlusieursParutions(marques.flatMap((m) => m.canaux.map((c) => c.id)));
  const ilYA30Jours = decalerJour(aujourdhui, -JOURS_EN_COURS);
  const hier = decalerJour(aujourdhui, -1);
  /** Jours où quelque chose est paru. `frais` : un compte au moins a été relu depuis hier, l'absence de parution est donc sûre. */
  const joursParus = (canaux: { id: string }[]): { jours: string[]; frais: boolean } => {
    const lues = canaux.flatMap((c) => parutions.get(c.id) ?? []);
    return {
      jours: lues.flatMap((l) => Object.keys(l.jours).filter((j) => l.jours[j] > 0 && j >= ilYA30Jours)),
      frais: lues.some((l) => l.jusqua >= hier),
    };
  };
  const avecRetour = new Set(retours.map((r) => r.marqueId));
  // Une personne limitée à certains clients les voit tous : ce sont ceux qu'elle doit remplir.
  const limitee = acteur.type === "utilisateur" && acteur.role === "COLLABORATEUR" && !acteur.toutesLesMarques;
  const retenues = marques.filter((m) => limitee || parMarque.has(m.id) || avecRetour.has(m.id) || joursParus(m.canaux).jours.length > 0);

  const canalVersMarque = new Map(retenues.flatMap((m) => m.canaux.map((c) => [c.id, m.id] as const)));
  const releves = await prisma.releveCanal.findMany({
    where: {
      canalId: { in: [...canalVersMarque.keys()] },
      abonnes: { not: null },
      jour: { gte: dateDeCle(ilYA30Jours) },
    },
    orderBy: { jour: "asc" },
    select: { canalId: true, abonnes: true, jour: true },
  });
  const bornes = new Map<string, { debut: number; fin: number; mesures: number }>();
  for (const r of releves) {
    const b = bornes.get(r.canalId);
    if (b) bornes.set(r.canalId, { debut: b.debut, fin: r.abonnes as number, mesures: b.mesures + 1 });
    else bornes.set(r.canalId, { debut: r.abonnes as number, fin: r.abonnes as number, mesures: 1 });
  }
  const abonnes = new Map<string, number>();
  for (const [canalId, b] of bornes) {
    if (b.mesures < 2) continue;
    const marqueId = canalVersMarque.get(canalId) as string;
    abonnes.set(marqueId, (abonnes.get(marqueId) ?? 0) + b.fin - b.debut);
  }

  const arrets = new Map(
    (await prisma.reglage.findMany({ where: { cle: { in: retenues.map((m) => `agent:${m.id}`) } }, select: { cle: true, valeur: true } })).flatMap((r) => {
      const lu = SchemaAgent.safeParse(JSON.parse(r.valeur));
      const auto = lu.success ? lu.data.autonome : null;
      return auto && !auto.actif && auto.arret ? [[r.cle.slice("agent:".length), auto.arret] as const] : [];
    }),
  );
  const debutSemaine = decalerJour(aujourdhui, -6);
  const lignes = retenues.map(({ canaux, ...marque }): LigneClient => {
    const siennes = (parMarque.get(marque.id) ?? []).map((p) => ({ ...p, date: p.dateProgrammee as Date, jour: cleDuJour(p.dateProgrammee as Date) }));
    const sortis = siennes.filter((p) => p.statut === "PUBLIE" || p.statut === "PARTIEL").map((p) => p.jour);
    const parus = joursParus(canaux);
    const publies = new Set([...sortis, ...parus.jours].filter((j) => j >= debutSemaine && j <= aujourdhui));
    return {
      marque,
      joursPublies: publies.size === 0 && !parus.frais ? null : publies.size,
      aVenir: siennes.filter((p) => (p.statut === "PROGRAMME" || p.statut === "EN_COURS") && p.date > maintenant && jours.includes(p.jour)).length,
      jours: jours.map((jour) => {
        const duJour = siennes.filter((p) => p.jour === jour);
        const presents = new Set(duJour.flatMap((p) => p.cibles.map((c) => c.canal.reseau)));
        return {
          jour,
          publications: duJour.length,
          reseaux: LISTE_RESEAUX.filter((r) => presents.has(r)),
          echec: duJour.some((p) => EN_ECHEC.includes(p.statut)),
        };
      }),
      echecs: siennes.filter((p) => EN_ECHEC.includes(p.statut)).length,
      retours: retours.filter((r) => r.marqueId === marque.id).length,
      aReconnecter: canaux.filter((c) => c.statutConnexion === "A_RECONNECTER").length,
      abonnes: abonnes.get(marque.id) ?? null,
      agentArrete: arrets.get(marque.id) ?? null,
    };
  });
  // Le tri est stable : à urgence égale, l'ordre alphabétique de la lecture reste.
  lignes.sort((a, b) => urgence(b) - urgence(a));
  return { jours, lignes, abonnesDepuis: releves[0] ? cleDeDate(releves[0].jour) : null, autres: marques.length - retenues.length };
}
