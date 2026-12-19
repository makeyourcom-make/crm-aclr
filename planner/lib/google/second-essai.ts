/**
 * Second essai pour les LECTURES chez Google (contrat, section 33). Search
 * Console répond en une seconde, mais une demande de temps en temps reste
 * coincée 5 à 25 secondes : sans réponse après trois secondes, la même demande
 * repart, et la première réponse arrivée est gardée.
 *
 * À ne jamais poser sur un envoi (publication, téléversement) : il pourrait
 * partir deux fois. Un refus rapide n'est pas réessayé.
 */
import type { Requeteur } from "@planner/lib/google/oauth";

export const ATTENTE_SECOND_ESSAI_MS = 3_000;

export function avecSecondEssai(requeteur: Requeteur, attenteMs: number = ATTENTE_SECOND_ESSAI_MS): Requeteur {
  return (async (entree: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const arrets: AbortController[] = [];
    const lancer = async () => {
      const arret = new AbortController();
      const numero = arrets.push(arret) - 1;
      const signal = init?.signal ? AbortSignal.any([init.signal, arret.signal]) : arret.signal;
      return { reponse: await requeteur(entree as never, { ...init, signal } as never), numero };
    };

    let minuteur: ReturnType<typeof setTimeout> | undefined;
    try {
      const premier = lancer();
      const attente = new Promise<null>((fini) => {
        minuteur = setTimeout(() => fini(null), attenteMs);
      });
      const gagnant = (await Promise.race([premier, attente])) ?? (await Promise.any([premier, lancer()]));
      // L'autre demande ne sert plus ; celle qui a gagné doit encore livrer son contenu.
      arrets.forEach((arret, i) => {
        if (i !== gagnant.numero) arret.abort();
      });
      return gagnant.reponse;
    } finally {
      clearTimeout(minuteur);
    }
  }) as Requeteur;
}
