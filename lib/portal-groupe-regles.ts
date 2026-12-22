/** Sociétés d'un même client : ce qui ne touche pas à la base. */
export interface EntrepriseClient {
  id: string;
  nom: string;
}

/** Les sociétés à montrer : celle choisie si elle est bien au client, sinon toutes. */
export function entreprisesRegardees(entreprises: EntrepriseClient[], choix: string | undefined): EntrepriseClient[] {
  const choisie = entreprises.find((e) => e.id === choix);
  return choisie ? [choisie] : entreprises;
}
