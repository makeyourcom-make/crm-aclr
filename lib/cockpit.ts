/**
 * Cockpit de direction : tout ce qui demande l'attention de l'admin
 * aujourd'hui, sur toute l'entreprise (argent, contrats, clients,
 * production, commercial), avec une liste de priorités classée.
 *
 * SERVEUR UNIQUEMENT. Lecture seule : aucune donnée n'est modifiée ici.
 * La partie production lit la base « planner » ; si elle ne répond pas, le
 * cockpit s'affiche quand même (production = null).
 */
import "server-only";

import { prisma } from "@/lib/db";
import { getNextRenewalDate } from "@/lib/contract-renewal";
import { nombreDemandesOuvertes } from "@/lib/demandes";
import { todayZurich } from "@/lib/planning/dates";
import { getRecurringCharges } from "@/lib/queries/pilotage";
import { prisma as planner } from "@planner/lib/db";

const JOUR = 86_400_000;
const RDV = ["RDV_PHYSIQUE", "RDV_VISIO", "RDV_TELEPHONIQUE"] as const;
const OUVERTS = ["DECOUVERTE", "PROPOSITION", "NEGOCIATION"] as const;

export type Gravite = "urgent" | "important" | "info";
export interface Priorite {
  gravite: Gravite;
  texte: string;
  href: string;
}

export interface Cockpit {
  argent: {
    encaisseMois: number;
    factureMois: number;
    impayes: {
      nb: number;
      total: number;
      liste: {
        id: string;
        numero: string;
        client: string;
        total: number;
        retardJours: number;
        prospectId: string;
      }[];
    };
    brouillons: number;
    mrr: number;
    chargesRecurrentes: number;
    marge: number;
    chargesMois: number;
  };
  contrats: {
    aValider: number;
    attenteSignature: number;
    resiliations: number;
    renouvellements: {
      id: string;
      numero: string;
      client: string;
      date: string;
      prospectId: string;
      mensuel: number;
    }[];
  };
  clients: { messages: number; demandes: number; emailsNonLus: number };
  production: null | {
    aValiderClient: number;
    enEchec: number;
    aReconnecter: number;
    partentAujourdhui: number;
    tachesRetard: number;
    tachesJour: number;
  };
  commercial: {
    rdvAujourdhui: number;
    rdv7j: number;
    dealsOuverts: number;
    pipeline: number;
  };
  priorites: Priorite[];
}

function bornesMois(now: Date) {
  const debut = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const fin = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  return { debut, fin };
}

const chf = (n: number) =>
  new Intl.NumberFormat("fr-CH", {
    style: "currency",
    currency: "CHF",
    maximumFractionDigits: 0,
  }).format(n);

async function production(userId: string, maintenant: Date) {
  try {
    const finJour = new Date(todayZurich().getTime() + JOUR);
    const [aValiderClient, enEchec, aReconnecter, partentAujourdhui] =
      await Promise.all([
        planner.publication.count({
          where: {
            statut: "PROGRAMME",
            validation: "EN_ATTENTE",
            marque: { archive: false },
          },
        }),
        planner.publication.count({
          where: {
            statut: { in: ["ERREUR", "PARTIEL"] },
            marque: { archive: false },
          },
        }),
        planner.canal.count({
          where: {
            actif: true,
            statutConnexion: "A_RECONNECTER",
            marque: { archive: false },
          },
        }),
        planner.publication.count({
          where: {
            statut: "PROGRAMME",
            dateProgrammee: { gte: maintenant, lt: finJour },
            marque: { archive: false },
          },
        }),
      ]);
    const aujourdhui = todayZurich();
    const [tachesRetard, tachesJour] = await Promise.all([
      prisma.planningTache.count({
        where: {
          OR: [{ ownerId: userId, assigneeId: null }, { assigneeId: userId }],
          date: { lt: aujourdhui },
          statut: { in: ["A_FAIRE", "EN_COURS"] },
        },
      }),
      prisma.planningTache.count({
        where: {
          OR: [{ ownerId: userId, assigneeId: null }, { assigneeId: userId }],
          date: { gte: aujourdhui, lt: new Date(aujourdhui.getTime() + JOUR) },
          statut: { in: ["A_FAIRE", "EN_COURS"] },
        },
      }),
    ]);
    return {
      aValiderClient,
      enEchec,
      aReconnecter,
      partentAujourdhui,
      tachesRetard,
      tachesJour,
    };
  } catch (e) {
    console.error("[cockpit] production indisponible", e);
    return null;
  }
}

export async function chargerCockpit(
  userId: string,
  maintenant = new Date(),
): Promise<Cockpit> {
  const { debut, fin } = bornesMois(maintenant);
  const aujourdhui = todayZurich();
  const demain = new Date(aujourdhui.getTime() + JOUR);

  const [
    encaisse,
    facture,
    impayes,
    brouillons,
    mrrAgg,
    charges,
    chargesMois,
    aValider,
    attenteSignature,
    resiliations,
    actifs,
    messages,
    demandes,
    emailsNonLus,
    rdvAujourdhui,
    rdv7j,
    deals,
    prod,
  ] = await Promise.all([
    prisma.clientInvoice.aggregate({
      where: { statut: "PAYEE", datePaiement: { gte: debut, lt: fin } },
      _sum: { total: true },
    }),
    prisma.clientInvoice.aggregate({
      where: {
        statut: { in: ["ENVOYEE", "PAYEE", "EN_RETARD"] },
        dateEmission: { gte: debut, lt: fin },
      },
      _sum: { total: true },
    }),
    prisma.clientInvoice.findMany({
      where: {
        statut: { in: ["ENVOYEE", "EN_RETARD"] },
        dateEcheance: { lt: aujourdhui },
      },
      orderBy: { dateEcheance: "asc" },
      select: {
        id: true,
        numero: true,
        total: true,
        dateEcheance: true,
        contract: {
          select: { prospect: { select: { id: true, raisonSociale: true } } },
        },
      },
    }),
    prisma.clientInvoice.count({ where: { statut: "BROUILLON" } }),
    prisma.contract.aggregate({
      where: { statut: "ACTIF" },
      _sum: { montantMensuel: true },
    }),
    getRecurringCharges(maintenant).catch(() => null),
    prisma.expense.aggregate({
      where: { date: { gte: debut, lt: fin } },
      _sum: { montantTTC: true },
    }),
    prisma.contract.count({ where: { statut: "ATTENTE_VALIDATION_ADMIN" } }),
    prisma.contract.count({ where: { statut: "ATTENTE_SIGNATURE_CLIENT" } }),
    prisma.resiliationRequest.count({ where: { statut: "EN_ATTENTE" } }),
    prisma.contract.findMany({
      where: { statut: "ACTIF" },
      select: {
        id: true,
        numero: true,
        dateDebut: true,
        dureeMois: true,
        statut: true,
        reconductible: true,
        reconductionAuto: true,
        montantMensuel: true,
        prospect: { select: { id: true, raisonSociale: true } },
      },
    }),
    prisma.clientMessage.count({ where: { statut: "EN_ATTENTE" } }),
    nombreDemandesOuvertes().catch(() => 0),
    prisma.email.count({
      where: {
        userId,
        direction: "ENTRANT",
        lu: false,
        archive: false,
        supprime: false,
        traiteLe: null,
      },
    }),
    prisma.activity.count({
      where: {
        type: { in: [...RDV] },
        statut: "PLANIFIE",
        date: { gte: aujourdhui, lt: demain },
        user: { isActive: true },
      },
    }),
    prisma.activity.count({
      where: {
        type: { in: [...RDV] },
        statut: "PLANIFIE",
        date: {
          gte: aujourdhui,
          lt: new Date(aujourdhui.getTime() + 7 * JOUR),
        },
        user: { isActive: true },
      },
    }),
    prisma.deal.aggregate({
      where: { stage: { in: [...OUVERTS] } },
      _count: true,
      _sum: { montantPrevu: true },
    }),
    production(userId, maintenant),
  ]);

  const impayesListe = impayes.map((f) => ({
    id: f.id,
    numero: f.numero,
    client: f.contract.prospect.raisonSociale,
    prospectId: f.contract.prospect.id,
    total: Number(f.total),
    retardJours: Math.max(
      0,
      Math.floor((aujourdhui.getTime() - f.dateEcheance.getTime()) / JOUR),
    ),
  }));
  const impayesTotal = impayesListe.reduce((s, f) => s + f.total, 0);

  const dans30 = new Date(maintenant.getTime() + 30 * JOUR);
  const renouvellements = actifs
    .map((c) => ({ c, d: getNextRenewalDate(c, maintenant) }))
    .filter(
      (x): x is { c: (typeof actifs)[number]; d: Date } =>
        !!x.d && x.d <= dans30,
    )
    .sort((a, b) => a.d.getTime() - b.d.getTime())
    .map(({ c, d }) => ({
      id: c.id,
      numero: c.numero,
      client: c.prospect.raisonSociale,
      prospectId: c.prospect.id,
      date: d.toISOString(),
      mensuel: Number(c.montantMensuel),
    }));

  const mrr = Number(mrrAgg._sum.montantMensuel ?? 0);
  const chargesRecurrentes = charges?.total ?? 0;

  // ---- Priorités : du plus urgent au simple rappel -------------------------
  const p: Priorite[] = [];
  const pluriel = (n: number, un: string, plusieurs: string) =>
    n > 1 ? plusieurs : un;
  if (prod && prod.enEchec > 0)
    p.push({
      gravite: "urgent",
      texte: `${prod.enEchec} ${pluriel(prod.enEchec, "publication en échec", "publications en échec")} à reprendre`,
      href: "/planner/publications",
    });
  if (prod && prod.aReconnecter > 0)
    p.push({
      gravite: "urgent",
      texte: `${prod.aReconnecter} ${pluriel(prod.aReconnecter, "compte à reconnecter", "comptes à reconnecter")} : plus rien ne part dessus`,
      href: "/planner/connexions",
    });
  if (resiliations > 0)
    p.push({
      gravite: "urgent",
      texte: `${resiliations} ${pluriel(resiliations, "demande de résiliation", "demandes de résiliation")} à traiter`,
      href: "/contrats",
    });
  const gros = impayesListe.filter((f) => f.retardJours >= 30);
  if (gros.length > 0)
    p.push({
      gravite: "urgent",
      texte: `${gros.length} ${pluriel(gros.length, "facture impayée", "factures impayées")} depuis plus de 30 jours (${chf(gros.reduce((s, f) => s + f.total, 0))})`,
      href: "/factures-clients",
    });
  if (aValider > 0)
    p.push({
      gravite: "important",
      texte: `${aValider} ${pluriel(aValider, "contrat signé attend", "contrats signés attendent")} la validation admin`,
      href: "/contrats",
    });
  if (brouillons > 0)
    p.push({
      gravite: "important",
      texte: `${brouillons} ${pluriel(brouillons, "facture en brouillon", "factures en brouillon")} à vérifier et envoyer`,
      href: "/factures-clients",
    });
  if (demandes > 0)
    p.push({
      gravite: "important",
      texte: `${demandes} ${pluriel(demandes, "demande client ouverte", "demandes clients ouvertes")}`,
      href: "/demandes",
    });
  if (messages > 0)
    p.push({
      gravite: "important",
      texte: `${messages} ${pluriel(messages, "question client", "questions clients")} sans réponse`,
      href: "/",
    });
  if (prod && prod.tachesRetard > 0)
    p.push({
      gravite: "important",
      texte: `${prod.tachesRetard} ${pluriel(prod.tachesRetard, "tâche de production en retard", "tâches de production en retard")}`,
      href: "/dossiers/planning",
    });
  const relance = impayesListe.filter((f) => f.retardJours < 30);
  if (relance.length > 0)
    p.push({
      gravite: "important",
      texte: `${relance.length} ${pluriel(relance.length, "facture échue", "factures échues")} à relancer (${chf(relance.reduce((s, f) => s + f.total, 0))})`,
      href: "/factures-clients",
    });
  if (renouvellements.length > 0)
    p.push({
      gravite: "important",
      texte: `${renouvellements.length} ${pluriel(renouvellements.length, "contrat arrive", "contrats arrivent")} à échéance sous 30 jours : appeler pour reconduire`,
      href: "/contrats",
    });
  if (prod && prod.aValiderClient > 0)
    p.push({
      gravite: "info",
      texte: `${prod.aValiderClient} ${pluriel(prod.aValiderClient, "publication attend", "publications attendent")} l'accord d'un client`,
      href: "/planner/publications",
    });
  if (emailsNonLus > 0)
    p.push({
      gravite: "info",
      texte: `${emailsNonLus} ${pluriel(emailsNonLus, "e-mail non lu", "e-mails non lus")}`,
      href: "/emails",
    });
  if (rdvAujourdhui > 0)
    p.push({
      gravite: "info",
      texte: `${rdvAujourdhui} ${pluriel(rdvAujourdhui, "rendez-vous", "rendez-vous")} aujourd'hui dans l'équipe`,
      href: "/agenda",
    });
  if (attenteSignature > 0)
    p.push({
      gravite: "info",
      texte: `${attenteSignature} ${pluriel(attenteSignature, "contrat attend", "contrats attendent")} la signature du client`,
      href: "/contrats",
    });

  return {
    argent: {
      encaisseMois: Number(encaisse._sum.total ?? 0),
      factureMois: Number(facture._sum.total ?? 0),
      impayes: {
        nb: impayesListe.length,
        total: impayesTotal,
        liste: impayesListe.slice(0, 8),
      },
      brouillons,
      mrr,
      chargesRecurrentes,
      marge: mrr - chargesRecurrentes,
      chargesMois: Number(chargesMois._sum.montantTTC ?? 0),
    },
    contrats: { aValider, attenteSignature, resiliations, renouvellements },
    clients: { messages, demandes, emailsNonLus },
    production: prod,
    commercial: {
      rdvAujourdhui,
      rdv7j,
      dealsOuverts: deals._count,
      pipeline: Number(deals._sum.montantPrevu ?? 0),
    },
    priorites: p,
  };
}
