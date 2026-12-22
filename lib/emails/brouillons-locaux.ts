/**
 * Copie de secours, dans le navigateur, de ce qui n'est pas encore confirmé par
 * le serveur.
 *
 * Quand une page se ferme, personne n'est plus là pour savoir si le dernier
 * enregistrement est arrivé (réseau coupé, session expirée, envoi arrivé dans le
 * désordre). La copie reste donc ici, et repart au prochain affichage du CRM.
 *
 * Rangée par personne : sur un ordinateur partagé, le texte de l'un ne doit
 * jamais finir dans la boîte de l'autre.
 */
export interface CopieLocale<T> {
  contenu: T;
  /** Moment de la dernière frappe (horloge du navigateur). */
  le: number;
  /** Le serveur a déjà confirmé ce brouillon : s'il n'existe plus, ne pas le recréer. */
  cree: boolean;
}

type Stockage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** Au-delà, une copie jamais confirmée est abandonnée. */
const AGE_MAX_MS = 30 * 24 * 3600 * 1000;

const prefixe = (userId: string) => `brouillon-mail:${userId}:`;

/** Le stockage peut être plein ou interdit : l'enregistrement en ligne suffit alors. */
function sansErreur<R>(f: () => R, sinon: R): R {
  try {
    return f();
  } catch {
    return sinon;
  }
}

export function garderCopie<T>(s: Stockage, userId: string, id: string, copie: CopieLocale<T>) {
  sansErreur(() => s.setItem(prefixe(userId) + id, JSON.stringify(copie)), undefined);
}

export function lireCopie<T>(s: Stockage, userId: string, id: string): CopieLocale<T> | null {
  return sansErreur(() => {
    const v = JSON.parse(s.getItem(prefixe(userId) + id) ?? "null") as CopieLocale<T> | null;
    return v && typeof v.le === "number" && v.contenu ? v : null;
  }, null);
}

/** Retire la copie ; avec `contenu`, seulement si elle n'a pas changé depuis. */
export function retirerCopie(s: Stockage, userId: string, id: string, contenu?: unknown) {
  if (contenu !== undefined) {
    const copie = lireCopie(s, userId, id);
    if (copie && JSON.stringify(copie.contenu) !== JSON.stringify(contenu)) return;
  }
  sansErreur(() => s.removeItem(prefixe(userId) + id), undefined);
}

/** Copies en attente de cette personne. Les illisibles et les trop vieilles partent. */
export function listerCopies<T>(
  s: Stockage,
  userId: string,
  maintenant = Date.now(),
): (CopieLocale<T> & { id: string })[] {
  return sansErreur(() => {
    const debut = prefixe(userId);
    const cles = Array.from({ length: s.length }, (_, i) => s.key(i)).filter(
      (k): k is string => !!k && k.startsWith(debut),
    );
    return cles.flatMap((k) => {
      const id = k.slice(debut.length);
      const copie = lireCopie<T>(s, userId, id);
      if (copie && maintenant - copie.le < AGE_MAX_MS) return [{ ...copie, id }];
      s.removeItem(k);
      return [];
    });
  }, []);
}
