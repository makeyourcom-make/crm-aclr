/** Une personne qui voit l'entreprise et son compte à elle : on ne les mélange jamais. Fichier pur, testé. */
const premierMot = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/)?.[0] ?? "";

/**
 * Le compte au nom de la personne (« Gaëdan - Clémo Immo » pour Gaëdan Hunziker),
 * s'il y en a un seul à côté d'autres comptes ; null sinon : la page garde sa vue de groupe.
 */
export function compteDeLaPersonne<T extends { nom: string }>(marques: readonly T[], personne: string | null): T | null {
  const prenom = premierMot(personne ?? "");
  if (!prenom || marques.length < 2) return null;
  const siens = marques.filter((m) => premierMot(m.nom) === prenom);
  return siens.length === 1 ? siens[0] : null;
}
