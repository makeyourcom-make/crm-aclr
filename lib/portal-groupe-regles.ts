/** Sociétés d'un même client et comptes visibles par chacun : ce qui ne touche pas à la base. */
export interface PerimetreClient {
  id: string;
  /**
   * Comptes (marques de la Production) que la personne a le droit de voir dans
   * cette société ; null = tous. Champ obligatoire : l'oublier en route
   * montrerait à une personne les chiffres d'une autre.
   */
  marques: string[] | null;
}

export interface EntrepriseClient extends PerimetreClient {
  nom: string;
}

/** Les sociétés à montrer : celle choisie si elle est bien au client, sinon toutes. */
export function entreprisesRegardees(entreprises: EntrepriseClient[], choix: string | undefined): EntrepriseClient[] {
  const choisie = entreprises.find((e) => e.id === choix);
  return choisie ? [choisie] : entreprises;
}

/** Limite un espace aux comptes choisis pour une personne ; liste vide = tout l'espace. */
export function limiterAuxMarques(entreprises: EntrepriseClient[], marqueIds: string[]): EntrepriseClient[] {
  return marqueIds.length === 0 ? entreprises : entreprises.map((e) => ({ ...e, marques: marqueIds }));
}

export const voitLaMarque = (e: PerimetreClient, marqueId: string): boolean => e.marques === null || e.marques.includes(marqueId);

/** Filtre de base de données : les marques actives de ces sociétés, et seulement celles que la personne peut voir. */
export function filtreMarques(entreprises: PerimetreClient[]) {
  return {
    archive: false,
    OR: entreprises.map((e) => ({ crmProspectId: e.id, ...(e.marques === null ? {} : { id: { in: e.marques } }) })),
  };
}

export type ChoixMarques = { ok: true; marqueIds: string[] } | { ok: false; erreur: string };

/** Ce que l'administrateur a coché. Tout coché = liste vide : un compte ajouté plus tard sera vu aussi. */
export function lireChoixMarques(brut: unknown, possibles: { id: string }[]): ChoixMarques {
  const choisies = Array.isArray(brut) ? possibles.filter((m) => brut.includes(m.id)).map((m) => m.id) : [];
  if (possibles.length > 0 && choisies.length === 0) return { ok: false, erreur: "Coche au moins un compte à montrer." };
  return { ok: true, marqueIds: choisies.length === possibles.length ? [] : choisies };
}
