/**
 * Erreurs métier : leur message est en français et peut être affiché tel quel.
 * Les actions les traduisent en `{ ok: false, erreur: message }`.
 */

/** Erreur attendue (règle métier non respectée, donnée manquante…). */
export class ErreurMetier extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErreurMetier";
  }
}

/** Annulation en route : la vidéo est en train d'être retirée du réseau, la suite se fait toute seule. */
export class RetraitEnCours extends ErreurMetier {
  constructor(message: string) {
    super(message);
    this.name = "RetraitEnCours";
  }
}

export type MotifRefus = "introuvable" | "interdit";

/**
 * Accès refusé par lib/permissions.ts.
 *
 * `introuvable` couvre aussi « existe mais ne te regarde pas » : on ne révèle
 * jamais à un client l'existence d'une autre marque ou d'un brouillon.
 */
export class ErreurAcces extends ErreurMetier {
  readonly motif: MotifRefus;

  constructor(motif: MotifRefus, message: string) {
    super(message);
    this.name = "ErreurAcces";
    this.motif = motif;
  }
}

/** Résultat standard d'une action serveur. */
export type ResultatAction<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; erreur: string };

/** Message affichable pour une erreur quelconque (jamais de détail technique). */
export function messageErreur(erreur: unknown): string {
  if (erreur instanceof ErreurMetier) return erreur.message;
  return "Une erreur est survenue. Merci de réessayer dans un instant.";
}
