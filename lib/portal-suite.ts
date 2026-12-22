/** Page de l'espace client demandée avant la connexion. Jamais une autre adresse. Fichier pur. */
export function pageDemandee(suite: string | null | undefined): string {
  return suite && /^\/espace-client(\/[A-Za-z0-9-]+)*$/.test(suite) ? suite : "/espace-client";
}

/** Lien à écrire dans un e-mail : la page s'ouvre tout de suite, ou juste après la connexion. */
export const cheminAvecConnexion = (page: string) => `/espace-client/login?suite=${encodeURIComponent(pageDemandee(page))}`;
