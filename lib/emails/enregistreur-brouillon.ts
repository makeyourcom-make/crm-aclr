/**
 * Enregistrement automatique d'un mail en cours d'écriture dans les brouillons.
 *
 * Un enregistreur = un mail. L'identifiant du brouillon est choisi ici, dans le
 * navigateur : deux envois qui se croisent (frappe puis fermeture de l'onglet)
 * écrivent donc dans le même brouillon, jamais dans deux.
 *
 * - Au plus un enregistrement à la fois, environ 2 s après la première frappe
 *   non enregistrée (et non après la dernière : écrire sans pause est couvert).
 * - `arreter()` avant d'envoyer ou de supprimer : plus rien ne part ensuite,
 *   sinon un enregistrement en retard recréerait le brouillon.
 */
export type EtatBrouillon = "rien" | "en-cours" | "enregistre" | "erreur";

/** « refus » : le serveur a dit non, réessayer le même contenu ne sert à rien. */
export type ResultatEnvoi = "ok" | "refus" | "echec";

interface Options<T> {
  /** Brouillon repris ; null = nouveau mail. */
  id: string | null;
  /** Contenu à l'ouverture : tant qu'il ne change pas, rien n'est enregistré. */
  initial: T;
  envoyer: (id: string, contenu: T, enQuittant: boolean) => Promise<ResultatEnvoi>;
  surEtat?: (etat: EtatBrouillon) => void;
  delaiMs?: number;
  delaiReessaiMs?: number;
  nouvelId?: () => string;
}

const REESSAIS_MAX = 5;

export function creerEnregistreur<T>({
  id: idRepris,
  initial,
  envoyer,
  surEtat = () => {},
  delaiMs = 2000,
  delaiReessaiMs = 5000,
  nouvelId = () => crypto.randomUUID(),
}: Options<T>) {
  const id = idRepris ?? nouvelId();
  /** Vrai dès qu'un brouillon existe (ou peut exister) sur le serveur. */
  let existe = idRepris !== null;
  let aServi = false;
  let courant = initial;
  let vide = !existe;
  let enregistre = JSON.stringify(initial);
  let refuse: string | null = null;
  let enPartance: string | null = null;
  let echecs = 0;
  let arrete = false;
  /** Vrai : enregistrer jusqu'à la dernière version, sans attendre le prochain tour. */
  let presse = false;
  let minuteur: ReturnType<typeof setTimeout> | null = null;
  let enVol: Promise<boolean> | null = null;

  const aEnregistrer = () => {
    if (arrete || (vide && !existe)) return false;
    const json = JSON.stringify(courant);
    return json !== enregistre && json !== refuse;
  };

  const planifier = (ms: number) => {
    if (minuteur || arrete) return;
    minuteur = setTimeout(() => {
      minuteur = null;
      void lancer();
    }, ms);
  };

  const boucle = async (): Promise<boolean> => {
    while (aEnregistrer()) {
      const contenu = courant;
      const json = JSON.stringify(contenu);
      enPartance = json;
      existe = true;
      aServi = true;
      surEtat("en-cours");
      const res = await envoyer(id, contenu, false).catch((): ResultatEnvoi => "echec");
      enPartance = null;
      if (res === "ok") {
        enregistre = json;
        echecs = 0;
        surEtat("enregistre");
        if (presse) continue;
        // Ce qui a été écrit pendant l'envoi attend le prochain tour.
        if (aEnregistrer()) planifier(delaiMs);
        break;
      }
      surEtat("erreur");
      if (res === "refus") {
        refuse = json;
      } else if (++echecs <= REESSAIS_MAX) {
        planifier(delaiReessaiMs);
      }
      return false;
    }
    return JSON.stringify(courant) === enregistre || (vide && !existe);
  };

  function lancer(): Promise<boolean> {
    enVol ??= boucle().finally(() => {
      enVol = null;
      presse = false;
    });
    return enVol;
  }

  /** Enregistre tout de suite ce qui ne l'est pas. Vrai si tout est à l'abri. */
  function vider(): Promise<boolean> {
    if (minuteur) clearTimeout(minuteur);
    minuteur = null;
    presse = true;
    return lancer();
  }

  return {
    id,
    /** Vrai si un brouillon a été repris ou enregistré. */
    existe: () => existe,
    /** Vrai si cet enregistreur a envoyé quelque chose au serveur. */
    aServi: () => aServi,
    /** Vrai si quelque chose n'est pas encore confirmé par le serveur. */
    enAttente: aEnregistrer,
    ecrire(contenu: T, estVide: boolean) {
      courant = contenu;
      vide = estVide;
      if (aEnregistrer()) {
        echecs = 0;
        planifier(delaiMs);
      }
    },
    vider,
    /** Page fermée : un dernier envoi, sans attendre celui qui est en route. */
    quitter() {
      if (!aEnregistrer()) return;
      const json = JSON.stringify(courant);
      if (json === enPartance) return;
      existe = true;
      aServi = true;
      void envoyer(id, courant, true)
        .then((res) => {
          if (res === "ok") enregistre = json;
        })
        .catch(() => {});
    },
    /** Plus aucun enregistrement. Rend le brouillon existant, s'il y en a un. */
    async arreter(): Promise<string | null> {
      arrete = true;
      if (minuteur) clearTimeout(minuteur);
      minuteur = null;
      await enVol;
      return existe ? id : null;
    },
    /** L'envoi a échoué : l'enregistrement automatique repart. */
    reprendre() {
      arrete = false;
      if (aEnregistrer()) planifier(delaiMs);
    },
  };
}

export type Enregistreur<T> = ReturnType<typeof creerEnregistreur<T>>;
