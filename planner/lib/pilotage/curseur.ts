/**
 * Curseur du journal d'activité.
 *
 * Le journal réunit deux tables (historique des publications et des clients,
 * journal d'audit) triées de la plus récente à la plus ancienne. À instant
 * égal, l'historique passe avant l'audit, puis l'ordre est celui des
 * identifiants décroissants. Le curseur désigne la dernière ligne affichée :
 * la page suivante commence juste après elle, sans doublon ni trou, même
 * quand plusieurs lignes portent le même instant.
 *
 * Fichier pur.
 */

/** « e » : historique (Evenement) ; « a » : audit (AuditLog). */
export type SourceActivite = "e" | "a";

/** Filtre Prisma sur `createdAt` et `id`, valable pour les deux tables. */
export type ConditionCurseur =
  | Record<string, never>
  | { createdAt: { lt: Date } }
  | { createdAt: { lte: Date } }
  | { OR: [{ createdAt: { lt: Date } }, { createdAt: Date; id: { lt: string } }] };

export interface Curseur {
  /** Instant de la dernière ligne affichée, en millisecondes. */
  instant: number;
  source: SourceActivite;
  id: string;
}

const MOTIF = /^(\d{10,16})-(e|a)-([A-Za-z0-9_-]{1,80})$/;

export function ecrireCurseur(curseur: Curseur): string {
  return `${curseur.instant}-${curseur.source}-${curseur.id}`;
}

/** Curseur lu dans l'adresse ; null s'il est absent ou mal formé. */
export function lireCurseur(valeur: string | null | undefined): Curseur | null {
  const m = MOTIF.exec((valeur ?? "").trim());
  if (!m) return null;
  const instant = Number(m[1]);
  if (!Number.isSafeInteger(instant)) return null;
  return { instant, source: m[2] as SourceActivite, id: m[3] };
}

/**
 * Condition « strictement après le curseur » pour une des deux tables.
 * Sans curseur : pas de condition.
 */
export function conditionApres(curseur: Curseur | null, table: SourceActivite): ConditionCurseur {
  if (!curseur) return {};
  const instant = new Date(curseur.instant);
  if (table === curseur.source) {
    return { OR: [{ createdAt: { lt: instant } }, { createdAt: instant, id: { lt: curseur.id } }] };
  }
  // À instant égal, l'historique (« e ») précède l'audit (« a »).
  if (table === "a" && curseur.source === "e") return { createdAt: { lte: instant } };
  return { createdAt: { lt: instant } };
}

/**
 * Fusionne deux listes déjà triées (plus récent d'abord) en gardant l'ordre de
 * chacune : à instant égal, l'historique d'abord.
 */
export function fusionner<E extends { instant: number }, A extends { instant: number }>(
  evenements: readonly E[],
  audits: readonly A[],
): ({ source: "e"; ligne: E } | { source: "a"; ligne: A })[] {
  const fusion: ({ source: "e"; ligne: E } | { source: "a"; ligne: A })[] = [];
  let i = 0;
  let j = 0;
  while (i < evenements.length || j < audits.length) {
    const e = evenements[i];
    const a = audits[j];
    if (e !== undefined && (a === undefined || e.instant >= a.instant)) {
      fusion.push({ source: "e", ligne: e });
      i += 1;
    } else if (a !== undefined) {
      fusion.push({ source: "a", ligne: a });
      j += 1;
    }
  }
  return fusion;
}
