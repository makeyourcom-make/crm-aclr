/**
 * Calcul d'un bulletin de salaire commercial (fiche de paye suisse).
 *
 * Taux repris du bulletin de référence validé par Arthur (indemnités +
 * cotisations sociales + impôt à la source frontalier). Toutes les lignes sont
 * arrondies au centime, comme sur une vraie fiche de paye.
 *
 * Structure :
 *   SALAIRE DE BASE (= prime / commissions du mois)
 *   + Indemnité vacances (8.33 %)
 *   + Indemnité jours fériés (3.00 %)
 *   = BRUT
 *   - Cotisation AVS/AI/APG (5.30 %)
 *   - Contribution CAF (0.131 %)
 *   - Cotisation AC (1.10 %)
 *   - Prime accidents non professionnels (LAA, dès décembre 2026)
 *   - Retenue impôt à la source (5.00 %)
 *   = NET
 *   + Frais de déplacement (forfait, non soumis aux cotisations)
 *   + Remboursements (ex. permis de séjour, non soumis aux cotisations)
 *   = MONTANT VERSÉ
 */

export const PAYSLIP_RATES = {
  /** Indemnité vacances (% du salaire de base). */
  vacances: 0.0833,
  /** Indemnité jours fériés (% du salaire de base). */
  feries: 0.03,
  /** Cotisation AVS/AI/APG (% du brut). */
  avs: 0.053,
  /** Contribution CAF (% du brut). */
  caf: 0.00131,
  /** Cotisation AC - assurance chômage (% du brut). */
  ac: 0.011,
  /** Retenue impôt à la source (% du brut) - frontalier. */
  impotSource: 0.05,
} as const;

/**
 * Prime LAA des accidents NON professionnels, à la charge du collaborateur et
 * déduite du brut (art. 6 du contrat de travail). Taux Baloise / Helvetia,
 * contrat 25/3.061.755-0 : à compléter chaque année à réception du courrier.
 */
const TAUX_ANP: Record<number, number> = { 2026: 0.01213, 2027: 0.01211 };
/** Premier mois salarié d'une commerciale : décembre 2026. */
const PREMIER_MOIS_ANP = Date.UTC(2026, 11, 1);

/**
 * Taux ANP d'un bulletin. 0 avant décembre 2026 et pour l'administrateur : ces
 * bulletins restent tels qu'ils ont été établis. Une année sans taux connu
 * reprend le dernier.
 */
export function tauxAccidentsNonPro(mois: Date, role: string): number {
  if (role === "ADMIN" || mois.getTime() < PREMIER_MOIS_ANP) return 0;
  const connues = Object.keys(TAUX_ANP).map(Number);
  const annee = Math.min(mois.getUTCFullYear(), Math.max(...connues));
  return TAUX_ANP[annee] ?? 0;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface PayslipInput {
  /** Salaire de base = somme des commissions dues ce mois (prime). */
  baseCommission: number;
  /** Forfait de déplacement + remboursements (non soumis aux cotisations). */
  frais: number;
  /**
   * Taux d'impôt à la source (ratio, ex. 0.05). 0 pour un résident suisse
   * (aucune retenue à la source, ex. le patron). Défaut : 5 % (frontalier).
   */
  impotSourceRate?: number;
  /** Taux de la prime accidents non professionnels (`tauxAccidentsNonPro`). */
  accidentsNonProRate: number;
}

export interface PayslipLine {
  /** Code genre de salaire (ex. "5010"). */
  gs?: string;
  label: string;
  /** Texte de la colonne « Déterminant » (base de calcul). */
  determinant?: string;
  /** Taux en % affiché (ex. "8.33", "5.30"). */
  taux?: string;
  montant: number;
}

export interface PayslipResult {
  base: number;
  indemniteVacances: number;
  indemniteFeries: number;
  brut: number;
  cotisationAVS: number;
  contributionCAF: number;
  cotisationAC: number;
  accidentsNonPro: number;
  impotSource: number;
  totalDeductions: number;
  net: number;
  frais: number;
  montantVerse: number;
  gains: PayslipLine[];
  deductions: PayslipLine[];
}

/** Taux en % avec 2 décimales (ex. 0.053 → "5.30", 0.00131 → "0.131"). */
function pct(r: number): string {
  // La CAF a 3 décimales (0.131 %), les autres 2.
  const v = r * 100;
  return v < 1 ? v.toFixed(3) : v.toFixed(2);
}

export function computePayslip({
  baseCommission,
  frais,
  impotSourceRate = PAYSLIP_RATES.impotSource,
  accidentsNonProRate,
}: PayslipInput): PayslipResult {
  const base = round2(baseCommission);
  const indemniteVacances = round2(base * PAYSLIP_RATES.vacances);
  const indemniteFeries = round2(base * PAYSLIP_RATES.feries);
  const brut = round2(base + indemniteVacances + indemniteFeries);

  const cotisationAVS = round2(brut * PAYSLIP_RATES.avs);
  const contributionCAF = round2(brut * PAYSLIP_RATES.caf);
  const cotisationAC = round2(brut * PAYSLIP_RATES.ac);
  const accidentsNonPro = round2(brut * accidentsNonProRate);
  const impotSource = round2(brut * impotSourceRate);
  const totalDeductions = round2(
    cotisationAVS + contributionCAF + cotisationAC + accidentsNonPro + impotSource,
  );

  const net = round2(brut - totalDeductions);
  const fraisR = round2(frais);
  const montantVerse = round2(net + fraisR);

  const gains: PayslipLine[] = [
    { label: "Salaire de base", montant: base },
    {
      label: "Indemnité vacances",
      determinant: base.toFixed(2),
      taux: pct(PAYSLIP_RATES.vacances),
      montant: indemniteVacances,
    },
    {
      label: "Indemnité jours fériés",
      determinant: base.toFixed(2),
      taux: pct(PAYSLIP_RATES.feries),
      montant: indemniteFeries,
    },
  ];

  const deductions: PayslipLine[] = [
    {
      gs: "5010",
      label: "Cotisation AVS/AI/APG",
      determinant: brut.toFixed(2),
      taux: pct(PAYSLIP_RATES.avs),
      montant: -cotisationAVS,
    },
    {
      gs: "5011",
      label: "Contribution CAF",
      determinant: brut.toFixed(2),
      taux: pct(PAYSLIP_RATES.caf),
      montant: -contributionCAF,
    },
    {
      gs: "5020",
      label: "Cotisation AC (chômage)",
      determinant: brut.toFixed(2),
      taux: pct(PAYSLIP_RATES.ac),
      montant: -cotisationAC,
    },
  ];
  if (accidentsNonProRate > 0) {
    deductions.push({
      gs: "5040",
      label: "Assurance accidents non professionnels (LAA)",
      determinant: brut.toFixed(2),
      taux: (accidentsNonProRate * 100).toFixed(3),
      montant: -accidentsNonPro,
    });
  }
  // Impôt à la source : uniquement pour les frontaliers (taux > 0). Le patron
  // résident suisse (taux 0) n'a pas de retenue à la source.
  if (impotSourceRate > 0) {
    deductions.push({
      gs: "5060",
      label: "Retenue impôt à la source",
      determinant: brut.toFixed(2),
      taux: pct(impotSourceRate),
      montant: -impotSource,
    });
  }

  return {
    base,
    indemniteVacances,
    indemniteFeries,
    brut,
    cotisationAVS,
    contributionCAF,
    cotisationAC,
    accidentsNonPro,
    impotSource,
    totalDeductions,
    net,
    frais: fraisR,
    montantVerse,
    gains,
    deductions,
  };
}

export interface Remboursement {
  libelle: string;
  montant: number;
}

/** Remboursements enregistrés sur une fiche (colonne JSON, null = aucun). */
export function lireRemboursements(brut: unknown): Remboursement[] {
  if (!Array.isArray(brut)) return [];
  return brut.flatMap((r) => {
    const { libelle, montant } = (r ?? {}) as Partial<Remboursement>;
    return typeof libelle === "string" && typeof montant === "number" && montant > 0
      ? [{ libelle, montant: round2(montant) }]
      : [];
  });
}

/**
 * Lignes de frais d'une fiche : le forfait de déplacement, puis chaque
 * remboursement. `frais` est le total des deux.
 */
export function detailFrais(
  frais: number,
  remboursements: Remboursement[],
): { forfait: number; remboursements: Remboursement[] } {
  const rembourse = remboursements.reduce((s, r) => s + r.montant, 0);
  return { forfait: round2(frais - rembourse), remboursements };
}

const cleMois = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();

/**
 * Regroupe des versements par mois d'échéance, du plus ancien au plus récent.
 * Un bulletin peut reprendre des mois antérieurs restés impayés.
 */
export function grouperParMois<T extends { mois: Date }>(
  lignes: T[],
): Array<{ mois: Date; lignes: T[] }> {
  const groupes = new Map<number, { mois: Date; lignes: T[] }>();
  for (const l of lignes) {
    const g = groupes.get(cleMois(l.mois));
    if (g) g.lignes.push(l);
    else groupes.set(cleMois(l.mois), { mois: l.mois, lignes: [l] });
  }
  return [...groupes.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => g);
}

/** « de décembre 2026 », « d'octobre 2026 ». */
export function duMois(d: Date): string {
  const nom = d.toLocaleDateString("fr-CH", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return /^[aeiou]/.test(nom) ? `d'${nom}` : `de ${nom}`;
}

/**
 * Nature d'un versement sur une fiche. « ACCORDEE » : versement pris sur le
 * contrat d'un collègue, et non sur un contrat du titulaire de la fiche.
 */
export function natureVersement(
  typePart: string,
  titulaireCommissionId: string,
  titulaireFicheId: string,
): string {
  return titulaireCommissionId === titulaireFicheId ? typePart : "ACCORDEE";
}

/** Libellé détaillé du type de versement d'une commission (page 2). */
export function payslipLineLabel(
  typePart: string,
  numeroMois: number | null,
): string {
  switch (typePart) {
    case "SIGNATURE":
      return "1er versement - 50 % à la signature";
    case "ETALEMENT":
      return numeroMois
        ? `Étalement - solde des 50 % (mois ${numeroMois})`
        : "Étalement - solde des 50 %";
    case "ACCORDEE":
      return "Commission sur contrat";
    case "RENOUVELLEMENT":
      return "Renouvellement - 10 % du mensuel récurrent";
    default:
      return typePart;
  }
}
