/**
 * Présentation d'un contrat dans l'espace client : ce que le client a acheté,
 * combien il paie et quand ça se renouvelle, en langage clair. Aucun numéro
 * interne, aucun jargon de facturation (CENT_AU_SIGNING, reconduction…).
 *
 * Fonctions pures (testées dans lib/__tests__/portal-contract.test.ts).
 */

export type PortalContractInput = {
  statut: string;
  dateDebut: Date;
  dureeMois: number;
  reconductible: boolean;
  reconductionAuto: boolean;
  dateResiliation: Date | null;
  montantMensuel: number;
  montantOneShot: number;
  devise: string;
  facturationPeriodiciteMois: number | null;
  renouvellementAnnuelLe: Date | null;
  lignesMeta: unknown;
  products: { id: string; nom: string; type: string }[];
  /** Date d'émission de la dernière facture (hors avoir), pour les annuels. */
  derniereFactureLe: Date | null;
  /** Désignations de la dernière facture, si le contrat n'a pas de produits. */
  derniereFactureLignes: string[];
};

export type PortalContractView = {
  services: string[];
  /** Lignes de tarif, la première est la principale. */
  tarif: string[];
  renouvellement: { label: string; valeur: string };
  kind: "mensuel" | "annuel" | "unique";
};

/** Format suisse stable (1'810.70), indépendant de la locale du serveur. */
const fmtMoney = (n: number, devise: string) => {
  const [ent, dec] = Math.abs(n).toFixed(2).split(".");
  const grouped = ent.replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  return `${n < 0 ? "-" : ""}${grouped}.${dec} ${devise}`;
};

export const fmtDateLong = (d: Date) =>
  new Intl.DateTimeFormat("fr-CH", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);

function addMonthsUTC(d: Date, n: number): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate()));
}

/** Nom de service lisible : on retire les préfixes internes. */
function cleanServiceName(nom: string): string {
  return nom
    .replace(/^Refacturation\s+(de\s+(la\s+|l')?)?/i, "")
    .replace(/^CMO\s+-\s+/i, "")
    .replace(/^\p{Ll}/u, (c) => c.toUpperCase())
    .trim();
}

/** Désignation de facture → nom de service (sans la période facturée). */
function serviceFromInvoiceLine(designation: string): string {
  return cleanServiceName(
    designation
      .replace(/\s+pour le mois d[e'’]\s*.*$/i, "")
      .replace(/\s+[-–—]\s+(du\s+\d|\p{L}+\s+\d{4}|\p{L}+\s+à\s+).*$/iu, "")
      .replace(/\s*\((annuel|[^)]*\d{4}[^)]*)\)\s*$/i, "")
      .trim(),
  );
}

type Meta = { productId?: string; quantite?: number; libelle?: string | null; offert?: boolean };

export function servicesOf(c: Pick<PortalContractInput, "lignesMeta" | "products" | "derniereFactureLignes">): string[] {
  const metas: Meta[] = Array.isArray(c.lignesMeta) ? (c.lignesMeta as Meta[]) : [];
  const out: string[] = [];
  const push = (s: string) => {
    if (s && !out.includes(s)) out.push(s);
  };
  if (metas.length > 0) {
    // Le premier service sert de titre au contrat : ce qui est payé passe avant ce qui est offert.
    for (const m of [...metas.filter((x) => !x.offert), ...metas.filter((x) => x.offert)]) {
      if (m.quantite === 0) continue;
      const p = c.products.find((x) => x.id === m.productId);
      const nom = m.libelle?.trim() || p?.nom;
      if (nom) push(cleanServiceName(nom) + (m.offert ? " (offert)" : ""));
    }
  }
  if (out.length === 0) for (const p of c.products) push(cleanServiceName(p.nom));
  if (out.length === 0) for (const l of c.derniereFactureLignes) push(serviceFromInvoiceLine(l));
  // Les remises ne sont pas des services.
  return out.filter((x) => !/^(r[ée]duction|remise|rabais|geste commercial)/i.test(x));
}

export function presentContract(c: PortalContractInput, now: Date = new Date()): PortalContractView {
  const services = servicesOf(c);
  const dev = c.devise || "CHF";

  // Nature du contrat.
  let kind: PortalContractView["kind"];
  if (c.montantMensuel > 0) kind = "mensuel";
  else if (
    c.montantOneShot > 0 &&
    !c.renouvellementAnnuelLe &&
    c.products.length > 0 &&
    c.products.every((p) => p.type === "ONE_SHOT")
  )
    kind = "unique";
  else kind = "annuel";

  // Tarif.
  const tarif: string[] = [];
  if (kind === "mensuel") {
    const n = c.facturationPeriodiciteMois ?? 1;
    tarif.push(
      n >= 2
        ? `${fmtMoney(c.montantMensuel, dev)} par mois, facturé ${fmtMoney(c.montantMensuel * n, dev)} tous les ${n} mois`
        : `${fmtMoney(c.montantMensuel, dev)} par mois`,
    );
    if (c.montantOneShot > 0) tarif.push(`Mise en place : ${fmtMoney(c.montantOneShot, dev)}`);
  } else if (kind === "annuel") {
    tarif.push(`${fmtMoney(c.montantOneShot, dev)} par an`);
  } else {
    tarif.push(`${fmtMoney(c.montantOneShot, dev)}, paiement unique`);
  }

  // Durée / renouvellement.
  const finEngagement = new Date(addMonthsUTC(c.dateDebut, c.dureeMois).getTime() - 86_400_000);
  let renouvellement: PortalContractView["renouvellement"];
  if (c.statut === "RESILIE" || c.statut === "EXPIRE") {
    renouvellement = {
      label: "Fin du contrat",
      valeur: fmtDateLong(c.dateResiliation ?? finEngagement),
    };
  } else if (kind === "unique") {
    renouvellement = { label: "Durée", valeur: "Prestation unique, sans renouvellement" };
  } else if (!c.reconductible) {
    renouvellement = { label: "Fin du contrat", valeur: `${fmtDateLong(finEngagement)}, sans renouvellement` };
  } else if (kind === "annuel") {
    let next = c.renouvellementAnnuelLe;
    if (!next && c.derniereFactureLe) next = addMonthsUTC(c.derniereFactureLe, 12);
    if (!next) next = c.dateDebut.getTime() > now.getTime() ? c.dateDebut : addMonthsUTC(c.dateDebut, 12);
    while (next.getTime() < now.getTime()) next = addMonthsUTC(next, 12);
    renouvellement = { label: "Prochain renouvellement", valeur: fmtDateLong(next) };
  } else if (c.reconductionAuto || finEngagement.getTime() < now.getTime()) {
    renouvellement = { label: "Renouvellement", valeur: "Chaque mois, automatiquement" };
  } else {
    renouvellement = {
      label: "Engagement",
      valeur: `Jusqu'au ${fmtDateLong(finEngagement)}, puis renouvellement automatique`,
    };
  }

  return { services, tarif, renouvellement, kind };
}

/**
 * Choisit la facture qui décrit le mieux le contrat (pour nommer les services
 * quand le contrat n'a pas de produits) : la plus récente dont le total
 * correspond au montant attendu, sinon la plus récente. Évite qu'une petite
 * refacturation ponctuelle (ex. timbres) devienne le « service » affiché.
 */
export function pickReferenceInvoice<T extends { total: number }>(
  invoicesDesc: T[],
  expected: number,
): T | undefined {
  return invoicesDesc.find((i) => Math.abs(i.total - expected) < 0.01) ?? invoicesDesc[0];
}
