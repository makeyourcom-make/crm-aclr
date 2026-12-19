/**
 * Classement des contenus (contrat, section 41). Les réseaux ne se comparent pas
 * entre eux (TikTok montre bien plus qu'une page) : chaque contenu est comparé
 * à la vidéo habituelle de SON compte, la médiane. Sans accès à la base.
 */
import type { Reseau } from "@myc/planner-prisma";

export interface LigneResultat {
  id: string;
  canalId: string;
  reseau: Reseau;
  compte: string;
  /** La publication du Planner ; null : postée autrement. */
  publicationId: string | null;
  url: string;
  texte: string;
  publieLe: Date;
  releveLe: Date;
  vues: number | null;
  portee: number | null;
  jaime: number | null;
  commentaires: number | null;
  partages: number | null;
  enregistrements: number | null;
  /** Vues rapportées à la médiane du compte : 2 = deux fois plus que d'habitude ; null : on ne peut pas dire. */
  rapport: number | null;
  /** Moins de 48 h en ligne au dernier relevé : trop tôt pour juger. */
  tropTot: boolean;
}

/** Contenus assez anciens qu'il faut sur un compte pour dire ce qui est habituel. */
export const CONTENUS_MIN = 4;
const AGE_MIN_MS = 48 * 3600_000;

export function mediane(nombres: readonly number[]): number | null {
  if (nombres.length === 0) return null;
  const tries = [...nombres].sort((a, b) => a - b);
  const milieu = Math.floor(tries.length / 2);
  return tries.length % 2 ? tries[milieu] : (tries[milieu - 1] + tries[milieu]) / 2;
}

export function comparer(lignes: readonly Omit<LigneResultat, "rapport" | "tropTot">[]): LigneResultat[] {
  const vuesParCanal = new Map<string, number[]>();
  const tropTot = (l: { publieLe: Date; releveLe: Date }) => l.releveLe.getTime() - l.publieLe.getTime() < AGE_MIN_MS;
  for (const l of lignes) {
    if (l.vues === null || tropTot(l)) continue;
    vuesParCanal.set(l.canalId, [...(vuesParCanal.get(l.canalId) ?? []), l.vues]);
  }
  return lignes.map((l) => {
    const vues = vuesParCanal.get(l.canalId) ?? [];
    const habituel = vues.length >= CONTENUS_MIN ? mediane(vues) : null;
    const jeune = tropTot(l);
    return { ...l, tropTot: jeune, rapport: l.vues !== null && !jeune && habituel ? l.vues / habituel : null };
  });
}

/** Les meilleurs et les moins bons, sans jamais citer le même contenu des deux côtés. */
export function extremes(lignes: readonly LigneResultat[], nombre = 3): { meilleurs: LigneResultat[]; moinsBons: LigneResultat[] } {
  const classes = lignes.filter((l) => l.rapport !== null).sort((a, b) => b.rapport! - a.rapport!);
  return {
    meilleurs: classes.filter((l) => l.rapport! > 1).slice(0, nombre),
    moinsBons: classes.filter((l) => l.rapport! < 1).reverse().slice(0, nombre),
  };
}
