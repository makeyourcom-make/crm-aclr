/** Mois et périodes comparées de « Mes statistiques » (fonctions pures, testées). */

const MOIS = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

/** « 2026-12 » → « décembre 2026 ». */
export function libelleMois(mois: string): string {
  const [a, m] = mois.split("-").map(Number);
  return `${MOIS[m - 1]} ${a}`;
}

function decalerMois(mois: string, n: number): string {
  const [a, m] = mois.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function dernierJour(mois: string): number {
  const [a, m] = mois.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

const jour = (mois: string, n: number) => `${mois}-${String(n).padStart(2, "0")}`;

/** Les `n` derniers mois, du plus récent au plus ancien, pour un jour « AAAA-MM-JJ ». */
export function derniersMois(aujourdhui: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => decalerMois(aujourdhui.slice(0, 7), -i));
}

/** Les tout premiers jours d'un mois n'ont presque rien à montrer : on ouvre alors sur le mois écoulé. */
export function moisParDefaut(aujourdhui: string): string {
  const mois = aujourdhui.slice(0, 7);
  return Number(aujourdhui.slice(8)) <= 3 ? decalerMois(mois, -1) : mois;
}

export interface PeriodeDuMois {
  du: string;
  au: string;
  /** Le mois est encore en cours. */
  enCours: boolean;
  /** Mois auquel il est comparé. */
  moisAvant: string;
  /** Jours comparés du mois d'avant ; null quand il est trop tôt pour comparer. */
  avant: { du: string; au: string } | null;
}

/**
 * Un mois fini se compare au mois d'avant en entier. Un mois en cours se compare
 * au même nombre de jours, moins `retard` : les chiffres des derniers jours ne
 * sont pas encore rendus (1 jour pour les réseaux, 2 pour la recherche Google).
 */
export function periodeDuMois(mois: string, aujourdhui: string, retard = 1): PeriodeDuMois {
  const enCours = mois === aujourdhui.slice(0, 7);
  const moisAvant = decalerMois(mois, -1);
  const jours = enCours ? Number(aujourdhui.slice(8)) : dernierJour(mois);
  const compares = enCours ? Math.min(jours - retard, dernierJour(moisAvant)) : dernierJour(moisAvant);
  return {
    du: jour(mois, 1),
    au: jour(mois, jours),
    enCours,
    moisAvant,
    avant: enCours && jours <= 3 ? null : { du: jour(moisAvant, 1), au: jour(moisAvant, compares) },
  };
}

/**
 * Total d'une mesure sur plusieurs comptes. `avant` n'est rendu que si chaque
 * compte qui a le chiffre l'avait aussi, en entier, sur la période comparée :
 * un compte relié entre-temps ne doit pas passer pour une hausse.
 */
export function totalCompare(
  comptes: readonly { actuel: number | null; avant: number | null; complet: boolean }[],
): { actuel: number | null; avant: number | null } {
  const lus = comptes.filter((c) => c.actuel !== null);
  if (lus.length === 0) return { actuel: null, avant: null };
  const comparable = lus.every((c) => c.avant !== null && c.complet);
  return {
    actuel: lus.reduce((s, c) => s + (c.actuel ?? 0), 0),
    avant: comparable ? lus.reduce((s, c) => s + (c.avant ?? 0), 0) : null,
  };
}

/** Somme des chiffres connus ; null quand il n'y en a aucun. */
export function sommeConnue(valeurs: readonly (number | null)[]): number | null {
  const lus = valeurs.filter((v) => v !== null);
  return lus.length === 0 ? null : lus.reduce((s, v) => s + v, 0);
}

/**
 * Somme de plusieurs courbes, jour par jour ; null les jours sans aucun chiffre.
 * Avec `ensemble` (les abonnés), un jour ne compte que si toutes les courbes qui
 * ont des chiffres en ont ce jour-là : une entité suivie depuis le 10 du mois ne
 * doit pas dessiner un bond le 10.
 */
export function sommeParJour(
  courbes: readonly (readonly { jour: string; valeur: number | null }[])[],
  ensemble = false,
): { jour: string; valeur: number | null }[] {
  const suivies = courbes.filter((c) => c.some((p) => p.valeur !== null));
  const jours = [...new Set(courbes.flatMap((c) => c.map((p) => p.jour)))].sort();
  const lues = suivies.map((c) => new Map(c.map((p) => [p.jour, p.valeur])));
  return jours.map((jour) => {
    const valeurs = lues.map((l) => l.get(jour) ?? null);
    return { jour, valeur: ensemble && valeurs.includes(null) ? null : sommeConnue(valeurs) };
  });
}
