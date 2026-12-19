/**
 * Santé des clients : pour chaque client sous contrat actif, les signaux qui
 * annoncent un problème (impayé, résiliation, production à l'arrêt, client
 * qui ne répond plus, tâches en retard, échéance de contrat). Sert à agir
 * AVANT que le client ne parte.
 *
 *   rouge  : à traiter maintenant (impayé > 30 j, résiliation demandée,
 *            publication en échec, compte à reconnecter)
 *   orange : à surveiller (rien de programmé sur 14 jours alors que le client
 *            a les réseaux, validations sans réponse depuis 7 jours, tâches en
 *            retard, demande ouverte depuis 7 jours, échéance sous 30 jours,
 *            facture échue)
 *
 * SERVEUR UNIQUEMENT, lecture seule. La production est facultative.
 */
import "server-only";

import { getNextRenewalDate } from "@/lib/contract-renewal";
import { prisma } from "@/lib/db";
import { todayZurich } from "@/lib/planning/dates";
import { prisma as planner } from "@planner/lib/db";

const JOUR = 86_400_000;

export type Couleur = "rouge" | "orange" | "vert";
export interface SanteClient {
  prospectId: string;
  nom: string;
  mensuel: number;
  couleur: Couleur;
  raisons: { couleur: Exclude<Couleur, "vert">; texte: string }[];
}

export async function santeClients(
  maintenant = new Date(),
): Promise<{ clients: SanteClient[]; production: boolean }> {
  const aujourdhui = todayZurich();
  const contrats = await prisma.contract.findMany({
    where: { statut: "ACTIF" },
    select: {
      id: true,
      dateDebut: true,
      dureeMois: true,
      statut: true,
      reconductible: true,
      reconductionAuto: true,
      montantMensuel: true,
      prospect: { select: { id: true, raisonSociale: true } },
    },
  });
  const parClient = new Map<
    string,
    { nom: string; mensuel: number; echeance: Date | null }
  >();
  for (const c of contrats) {
    const cur = parClient.get(c.prospect.id) ?? {
      nom: c.prospect.raisonSociale,
      mensuel: 0,
      echeance: null,
    };
    cur.mensuel += Number(c.montantMensuel);
    const d = getNextRenewalDate(c, maintenant);
    if (d && (!cur.echeance || d < cur.echeance)) cur.echeance = d;
    parClient.set(c.prospect.id, cur);
  }
  const ids = [...parClient.keys()];
  if (ids.length === 0) return { clients: [], production: true };

  const [impayes, resiliations, retards, demandes] = await Promise.all([
    prisma.clientInvoice.findMany({
      where: {
        statut: { in: ["ENVOYEE", "EN_RETARD"] },
        dateEcheance: { lt: aujourdhui },
        contract: { prospectId: { in: ids } },
      },
      select: {
        total: true,
        dateEcheance: true,
        contract: { select: { prospectId: true } },
      },
    }),
    prisma.resiliationRequest.findMany({
      where: { statut: "EN_ATTENTE", prospectId: { in: ids } },
      select: { prospectId: true },
    }),
    prisma.planningTache.groupBy({
      by: ["ligneId"],
      where: {
        date: { lt: aujourdhui },
        statut: { in: ["A_FAIRE", "EN_COURS"] },
        ligne: { prospectId: { in: ids } },
      },
      _count: true,
    }),
    prisma.clientDemande.findMany({
      where: {
        prospectId: { in: ids },
        createdAt: { lt: new Date(maintenant.getTime() - 7 * JOUR) },
        OR: [
          {
            planningTache: {
              statut: { in: ["A_FAIRE", "EN_COURS", "ATTENTE_CLIENT"] },
            },
          },
          { planningTacheId: null, statut: { in: ["RECUE", "EN_COURS"] } },
        ],
      },
      select: { prospectId: true },
    }),
  ]);
  const lignes = retards.length
    ? await prisma.planningLigne.findMany({
        where: { id: { in: retards.map((r) => r.ligneId) } },
        select: { id: true, prospectId: true },
      })
    : [];
  const ligneVersClient = new Map(lignes.map((l) => [l.id, l.prospectId]));

  // Production (base planner) : facultative.
  type Prod = {
    prog14: number;
    actif60: number;
    attente7: number;
    echecs: number;
    reconnecter: number;
    aDesReseaux: boolean;
  };
  const prod = new Map<string, Prod>();
  let productionOk = true;
  try {
    const marques = await planner.marque.findMany({
      where: { crmProspectId: { in: ids }, archive: false },
      select: {
        id: true,
        crmProspectId: true,
        canaux: { where: { actif: true }, select: { statutConnexion: true } },
      },
    });
    const mIds = marques.map((m) => m.id);
    const dans14 = new Date(maintenant.getTime() + 14 * JOUR);
    const il7 = new Date(maintenant.getTime() - 7 * JOUR);
    const il60 = new Date(maintenant.getTime() - 60 * JOUR);
    const [prog, attente, echecs, recentes] = mIds.length
      ? await Promise.all([
          planner.publication.groupBy({
            by: ["marqueId"],
            where: {
              marqueId: { in: mIds },
              statut: "PROGRAMME",
              dateProgrammee: { gte: maintenant, lte: dans14 },
            },
            _count: true,
          }),
          planner.publication.groupBy({
            by: ["marqueId"],
            where: {
              marqueId: { in: mIds },
              statut: "PROGRAMME",
              validation: "EN_ATTENTE",
              validationEnvoyeeLe: { lte: il7 },
            },
            _count: true,
          }),
          planner.publication.groupBy({
            by: ["marqueId"],
            where: {
              marqueId: { in: mIds },
              statut: { in: ["ERREUR", "PARTIEL"] },
            },
            _count: true,
          }),
          planner.publication.groupBy({
            by: ["marqueId"],
            where: {
              marqueId: { in: mIds },
              OR: [
                { publieLe: { gte: il60 } },
                { statut: "PROGRAMME", dateProgrammee: { gte: il60 } },
              ],
            },
            _count: true,
          }),
        ])
      : [[], [], [], []];
    const n = (rows: { marqueId: string; _count: number }[], id: string) =>
      rows.find((r) => r.marqueId === id)?._count ?? 0;
    for (const m of marques) {
      const pid = m.crmProspectId!;
      const cur: Prod = prod.get(pid) ?? {
        prog14: 0,
        actif60: 0,
        attente7: 0,
        echecs: 0,
        reconnecter: 0,
        aDesReseaux: false,
      };
      cur.prog14 += n(prog, m.id);
      cur.actif60 += n(recentes, m.id);
      cur.attente7 += n(attente, m.id);
      cur.echecs += n(echecs, m.id);
      cur.reconnecter += m.canaux.filter(
        (c) => c.statutConnexion === "A_RECONNECTER",
      ).length;
      cur.aDesReseaux ||= m.canaux.length > 0;
      prod.set(pid, cur);
    }
  } catch (e) {
    console.error("[sante-clients] production indisponible", e);
    productionOk = false;
  }

  const clients: SanteClient[] = [];
  for (const [pid, info] of parClient) {
    const raisons: SanteClient["raisons"] = [];
    const imp = impayes.filter((f) => f.contract.prospectId === pid);
    const vieux = imp.filter(
      (f) => aujourdhui.getTime() - f.dateEcheance.getTime() > 30 * JOUR,
    );
    if (vieux.length)
      raisons.push({
        couleur: "rouge",
        texte: `${vieux.length} facture${vieux.length > 1 ? "s" : ""} impayée${vieux.length > 1 ? "s" : ""} depuis plus de 30 jours`,
      });
    else if (imp.length)
      raisons.push({
        couleur: "orange",
        texte: `${imp.length} facture${imp.length > 1 ? "s" : ""} échue${imp.length > 1 ? "s" : ""}`,
      });
    if (resiliations.some((r) => r.prospectId === pid))
      raisons.push({
        couleur: "rouge",
        texte: "Demande de résiliation en attente",
      });
    const p = prod.get(pid);
    if (p?.echecs)
      raisons.push({
        couleur: "rouge",
        texte: `${p.echecs} publication${p.echecs > 1 ? "s" : ""} en échec`,
      });
    if (p?.reconnecter)
      raisons.push({
        couleur: "rouge",
        texte: `${p.reconnecter} compte${p.reconnecter > 1 ? "s" : ""} à reconnecter`,
      });
    if (p && p.actif60 > 0 && p.prog14 === 0)
      raisons.push({
        couleur: "orange",
        texte: "Production à l'arrêt : rien de programmé sur 14 jours",
      });
    if (p?.attente7)
      raisons.push({
        couleur: "orange",
        texte: `Le client ne valide plus : ${p.attente7} publication${p.attente7 > 1 ? "s" : ""} en attente depuis 7 jours`,
      });
    const nbRetard = retards
      .filter((r) => ligneVersClient.get(r.ligneId) === pid)
      .reduce((s, r) => s + r._count, 0);
    if (nbRetard)
      raisons.push({
        couleur: "orange",
        texte: `${nbRetard} tâche${nbRetard > 1 ? "s" : ""} en retard`,
      });
    const dem = demandes.filter((d) => d.prospectId === pid).length;
    if (dem)
      raisons.push({
        couleur: "orange",
        texte: `${dem} demande${dem > 1 ? "s" : ""} ouverte${dem > 1 ? "s" : ""} depuis plus de 7 jours`,
      });
    if (
      info.echeance &&
      info.echeance.getTime() - maintenant.getTime() <= 30 * JOUR
    )
      raisons.push({
        couleur: "orange",
        texte: "Échéance du contrat sous 30 jours",
      });

    const couleur: Couleur = raisons.some((r) => r.couleur === "rouge")
      ? "rouge"
      : raisons.length
        ? "orange"
        : "vert";
    clients.push({
      prospectId: pid,
      nom: info.nom,
      mensuel: info.mensuel,
      couleur,
      raisons,
    });
  }
  const rang = { rouge: 0, orange: 1, vert: 2 } as const;
  clients.sort(
    (a, b) =>
      rang[a.couleur] - rang[b.couleur] ||
      b.raisons.length - a.raisons.length ||
      b.mensuel - a.mensuel,
  );
  return { clients, production: productionOk };
}
