/**
 * État du formulaire de l'éditeur de publication, et ses conversions vers les
 * saisies attendues par lib/publications/workflow.ts.
 *
 * Fichier pur (ni React, ni base de données) : tout ce qui se calcule à partir
 * de la saisie est ici, et testé dans __tests__/formulaire.test.ts.
 *
 *   saisieVide / saisieDepuisPublication     état de départ
 *   basculerCanal / changerFormat            gestes sur les canaux
 *   versCreation / versModification          saisie → workflow
 *   estModifiee / contenuModifie             « modifications non enregistrées », règle 3
 *   entreeControle                           saisie → controlerPublication
 *   compteursTexte / limitesMedias           aides d'affichage
 *   heureDepuisAdresse / choixRapides        dates
 */
import type { FormatCible, Reseau, TypeMedia } from "@myc/planner-prisma";

import { ajouterJoursLocal, estHeureLocaleValide, utcVersLocal } from "@planner/lib/dates";
import { MEDIAS_MAX } from "@planner/lib/publications/schemas";
import type {
  SaisieCible,
  SaisieCreationPublication,
  SaisieModificationPublication,
} from "@planner/lib/publications/schemas";
import type { CanalVue, MediaVue, PublicationVue } from "@planner/lib/publications/vues";
import {
  compterHashtags,
  estFormatValide,
  LISTE_RESEAUX,
  longueurTexte,
  optionsDuReseau,
  optionsParDefaut,
  regleFormat,
  RESEAUX,
  type CibleAControler,
  type EntreeControlePublication,
  type OptionsCible,
} from "@planner/lib/reseaux";

/** Un canal choisi, tel que le formulaire le tient. */
export interface CibleSaisie {
  canalId: string;
  reseau: Reseau;
  format: FormatCible;
  /** Interrupteur « texte propre à ce canal ». */
  textePropre: boolean;
  /** Texte propre (gardé en mémoire même quand l'interrupteur est coupé). */
  texte: string;
  titre: string;
  options: OptionsCible;
}

export interface SaisiePublication {
  /** null tant qu'aucun client n'est choisi (nouvelle publication). */
  marqueId: string | null;
  /** Libellé interne, jamais publié. */
  titre: string;
  /** Texte commun à tous les canaux. */
  texte: string;
  /** Heure murale dans le fuseau du client, « 2026-12-07T09:00 ». */
  heureLocale: string | null;
  cibles: CibleSaisie[];
  /** Médias dans l'ordre de publication. */
  medias: MediaVue[];
  premierCommentaire: string;
}

/** Ce qu'il faut connaître d'un canal pour le proposer. */
export type CanalChoisissable = Pick<CanalVue, "id" | "reseau" | "ordre">;

// ───────────────────────── État de départ ─────────────────────────

export function saisieVide(
  marqueId: string | null = null,
  heureLocale: string | null = null,
  medias: MediaVue[] = [],
): SaisiePublication {
  return {
    marqueId,
    titre: "",
    texte: "",
    heureLocale,
    cibles: [],
    medias,
    premierCommentaire: "",
  };
}

export function saisieDepuisPublication(publication: PublicationVue): SaisiePublication {
  return {
    marqueId: publication.marque.id,
    titre: publication.titre ?? "",
    texte: publication.texte,
    heureLocale: publication.heureLocale,
    cibles: publication.cibles.map((cible) => ({
      canalId: cible.canalId,
      reseau: cible.reseau,
      format: cible.format,
      textePropre: cible.texte !== null && cible.texte.trim() !== "",
      texte: cible.texte ?? "",
      titre: cible.titre ?? "",
      options: cible.options ?? {},
    })),
    medias: publication.medias,
    premierCommentaire: publication.premierCommentaire ?? "",
  };
}

// ───────────────────────── Canaux ─────────────────────────

/** Nouvelle cible sur un canal : format et options de départ du réseau. */
export function nouvelleCible(canal: Pick<CanalVue, "id" | "reseau">): CibleSaisie {
  const format = RESEAUX[canal.reseau].formatParDefaut;
  return {
    canalId: canal.id,
    reseau: canal.reseau,
    format,
    textePropre: false,
    texte: "",
    titre: "",
    options: optionsParDefaut(canal.reseau, format),
  };
}

/** Range les cibles comme les canaux sont affichés : par réseau, puis par ordre du canal. */
function trier(cibles: CibleSaisie[], canaux: readonly CanalChoisissable[]): CibleSaisie[] {
  const rang = new Map(canaux.map((c) => [c.id, c.ordre]));
  return [...cibles].sort((a, b) => {
    const reseaux = LISTE_RESEAUX.indexOf(a.reseau) - LISTE_RESEAUX.indexOf(b.reseau);
    if (reseaux !== 0) return reseaux;
    return (rang.get(a.canalId) ?? 0) - (rang.get(b.canalId) ?? 0);
  });
}

/** Ajoute le canal s'il n'est pas choisi, le retire sinon. */
export function basculerCanal(
  saisie: SaisiePublication,
  canal: CanalChoisissable,
  canaux: readonly CanalChoisissable[] = [canal],
): SaisiePublication {
  const dejaChoisi = saisie.cibles.some((c) => c.canalId === canal.id);
  const cibles = dejaChoisi
    ? saisie.cibles.filter((c) => c.canalId !== canal.id)
    : trier([...saisie.cibles, nouvelleCible(canal)], canaux);
  return { ...saisie, cibles };
}

/**
 * Change le format d'une cible. Les options déjà réglées sont gardées, celles
 * de départ du nouveau format complètent ce qui manque.
 */
export function changerFormat(cible: CibleSaisie, format: FormatCible): CibleSaisie {
  if (!estFormatValide(cible.reseau, format)) return cible;
  const depart = optionsParDefaut(cible.reseau, format);
  const options: OptionsCible = { ...cible.options };
  for (const cle of Object.keys(depart) as (keyof OptionsCible)[]) {
    options[cle] = { ...depart[cle], ...cible.options[cle] } as never;
  }
  return { ...cible, format, options };
}

/** Remplace une cible (repérée par son canal) dans la saisie. */
export function remplacerCible(
  saisie: SaisiePublication,
  canalId: string,
  modifier: (cible: CibleSaisie) => CibleSaisie,
): SaisiePublication {
  return {
    ...saisie,
    cibles: saisie.cibles.map((c) => (c.canalId === canalId ? modifier(c) : c)),
  };
}

/** Changer de client : les canaux et les médias appartiennent au client, ils sont retirés. */
export function changerDeClient(saisie: SaisiePublication, marqueId: string): SaisiePublication {
  if (saisie.marqueId === marqueId) return saisie;
  return { ...saisie, marqueId, cibles: [], medias: [] };
}

// ───────────────────────── Vers le workflow ─────────────────────────

function texteOuNul(valeur: string): string | null {
  return valeur.trim() === "" ? null : valeur.trim();
}

/** Cible du formulaire → cible attendue par le workflow. */
export function cibleVersSaisie(cible: CibleSaisie): SaisieCible {
  return {
    canalId: cible.canalId,
    format: cible.format,
    texte: cible.textePropre && cible.texte.trim() !== "" ? cible.texte : null,
    titre: texteOuNul(cible.titre),
    options: optionsDuReseau(cible.reseau, cible.options),
  };
}

/** Saisie complète d'une nouvelle publication ; null tant qu'aucun client n'est choisi. */
export function versCreation(saisie: SaisiePublication): SaisieCreationPublication | null {
  if (!saisie.marqueId) return null;
  return {
    marqueId: saisie.marqueId,
    titre: texteOuNul(saisie.titre),
    texte: saisie.texte,
    heureLocale: saisie.heureLocale,
    cibles: saisie.cibles.map(cibleVersSaisie),
    mediaIds: saisie.medias.map((m) => m.id),
    premierCommentaire: texteOuNul(saisie.premierCommentaire),
  };
}

/** Écriture stable d'une valeur : clés triées, champs absents ignorés. */
function empreinte(valeur: unknown): string {
  if (valeur === null || valeur === undefined) return "null";
  if (Array.isArray(valeur)) return `[${valeur.map(empreinte).join(",")}]`;
  if (typeof valeur === "object") {
    const entrees = Object.entries(valeur as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([cle, v]) => `${JSON.stringify(cle)}:${empreinte(v)}`);
    return `{${entrees.join(",")}}`;
  }
  return JSON.stringify(valeur);
}

function empreinteCibles(cibles: CibleSaisie[]): string {
  return empreinte(
    cibles
      .map(cibleVersSaisie)
      .sort((a, b) => (a.canalId < b.canalId ? -1 : a.canalId > b.canalId ? 1 : 0)),
  );
}

/**
 * Ce qui a changé entre l'état enregistré et la saisie en cours, sous la forme
 * attendue par `modifierPublication` : un champ absent n'est pas touché.
 */
export function versModification(
  initiale: SaisiePublication,
  courante: SaisiePublication,
): SaisieModificationPublication {
  const modification: SaisieModificationPublication = {};
  if (texteOuNul(initiale.titre) !== texteOuNul(courante.titre)) {
    modification.titre = texteOuNul(courante.titre);
  }
  if (initiale.texte !== courante.texte) modification.texte = courante.texte;
  if (initiale.heureLocale !== courante.heureLocale) {
    modification.heureLocale = courante.heureLocale;
  }
  if (empreinteCibles(initiale.cibles) !== empreinteCibles(courante.cibles)) {
    modification.cibles = courante.cibles.map(cibleVersSaisie);
  }
  const avant = initiale.medias.map((m) => m.id);
  const apres = courante.medias.map((m) => m.id);
  if (avant.join("\n") !== apres.join("\n")) modification.mediaIds = apres;
  if (texteOuNul(initiale.premierCommentaire) !== texteOuNul(courante.premierCommentaire)) {
    modification.premierCommentaire = texteOuNul(courante.premierCommentaire);
  }
  return modification;
}

/** Y a-t-il des modifications non enregistrées ? */
export function estModifiee(initiale: SaisiePublication, courante: SaisiePublication): boolean {
  return Object.keys(versModification(initiale, courante)).length > 0;
}

/**
 * Le CONTENU a-t-il changé (règle 3) ? Le libellé interne et la date ne
 * comptent pas : ils ne remettent pas la validation à zéro.
 */
export function contenuModifie(initiale: SaisiePublication, courante: SaisiePublication): boolean {
  return Object.keys(versModification(initiale, courante)).some(
    (champ) => champ !== "titre" && champ !== "heureLocale",
  );
}

/**
 * Empreinte du contenu d'une publication enregistrée : elle change quand le
 * serveur renvoie un contenu différent, ce qui remet le formulaire à neuf.
 */
export function empreintePublication(publication: PublicationVue): string {
  const saisie = saisieDepuisPublication(publication);
  return empreinte({
    id: publication.id,
    titre: texteOuNul(saisie.titre),
    texte: saisie.texte,
    heureLocale: saisie.heureLocale,
    cibles: empreinteCibles(saisie.cibles),
    medias: saisie.medias.map((m) => m.id),
    premierCommentaire: texteOuNul(saisie.premierCommentaire),
  });
}

// ───────────────────────── Contrôles ─────────────────────────

/** Saisie → entrée de `controlerPublication` (lib/reseaux.ts). */
export function entreeControle(
  saisie: SaisiePublication,
  canaux: readonly CanalVue[],
): EntreeControlePublication {
  const parId = new Map(canaux.map((c) => [c.id, c]));
  const cibles: CibleAControler[] = saisie.cibles.map((cible) => {
    const canal = parId.get(cible.canalId);
    return {
      canalId: cible.canalId,
      reseau: cible.reseau,
      format: cible.format,
      texte: cible.textePropre ? cible.texte : null,
      titre: cible.titre,
      options: cible.options,
      canal:
        canal && canal.statutConnexion && canal.fournisseur
          ? {
              libelle: canal.libelle,
              actif: canal.actif,
              statutConnexion: canal.statutConnexion,
              fournisseur: canal.fournisseur,
              sousType: canal.sousType,
              fenetreDeRelais: canal.fenetreDeRelais,
            }
          : undefined,
    };
  });
  return {
    texte: saisie.texte,
    premierCommentaire: saisie.premierCommentaire,
    medias: saisie.medias,
    cibles,
  };
}

// ───────────────────────── Aides d'affichage ─────────────────────────

export interface CompteurTexte {
  reseau: Reseau;
  longueur: number;
  /** null : pas de limite sur ce réseau. */
  max: number | null;
  hashtags: number;
  hashtagsMax: number | null;
  /** Vrai si le texte ou les hashtags dépassent la limite. */
  depasse: boolean;
}

/**
 * Compteur du texte commun pour chaque réseau qui le publie (un canal avec son
 * propre texte, ou une story, ne compte pas).
 */
export function compteursTexte(saisie: SaisiePublication): CompteurTexte[] {
  const longueur = longueurTexte(saisie.texte);
  const hashtags = compterHashtags(saisie.texte);
  return LISTE_RESEAUX.filter((reseau) =>
    saisie.cibles.some(
      (c) =>
        c.reseau === reseau &&
        !(c.textePropre && c.texte.trim() !== "") &&
        (regleFormat(c.reseau, c.format)?.textePublie ?? true),
    ),
  ).map((reseau) => {
    const { texteMax, hashtagsMax } = RESEAUX[reseau];
    return {
      reseau,
      longueur,
      max: texteMax,
      hashtags,
      hashtagsMax,
      depasse:
        (texteMax !== null && longueur > texteMax) ||
        (hashtagsMax !== null && hashtags > hashtagsMax),
    };
  });
}

const TOUS_LES_TYPES: TypeMedia[] = ["IMAGE", "VIDEO", "DOCUMENT"];

/**
 * Ce que le sélecteur de médias doit proposer pour les canaux choisis : le
 * plus grand nombre accepté par l'un d'eux, et les types qu'au moins un accepte.
 * (Les contrôles disent ensuite, canal par canal, ce qui ne convient pas.)
 */
export function limitesMedias(cibles: readonly Pick<CibleSaisie, "reseau" | "format">[]): {
  max: number;
  types: TypeMedia[];
} {
  const regles = cibles
    .map((c) => regleFormat(c.reseau, c.format)?.medias)
    .filter((r) => r !== undefined);
  if (regles.length === 0) return { max: MEDIAS_MAX, types: TOUS_LES_TYPES };
  const max = Math.min(MEDIAS_MAX, Math.max(...regles.map((r) => r.max)));
  const types = TOUS_LES_TYPES.filter((type) => regles.some((r) => r.types.includes(type)));
  return { max: Math.max(1, max), types: types.length > 0 ? types : TOUS_LES_TYPES };
}

// ───────────────────────── Dates ─────────────────────────

const MOTIF_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MOTIF_HEURE = /^\d{2}:\d{2}$/;

/**
 * Date de départ lue dans l'adresse (« ?date=2026-12-07&heure=09:00 »).
 * Sans heure : 09:00. Sans date, ou valeur illisible : null.
 */
export function heureDepuisAdresse(
  date: string | null | undefined,
  heure: string | null | undefined,
): string | null {
  if (!date || !MOTIF_DATE.test(date)) return null;
  const valeur = `${date}T${heure && MOTIF_HEURE.test(heure) ? heure : "09:00"}`;
  return estHeureLocaleValide(valeur) ? valeur : null;
}

export interface ChoixRapide {
  libelle: string;
  /** Heure murale dans le fuseau du client. */
  valeur: string;
}

/** Jour de la semaine d'une date « 2026-12-07 » (0 = dimanche). */
function jourDeSemaine(date: string): number {
  const [annee, mois, jour] = date.split("-").map(Number);
  return new Date(Date.UTC(annee, mois - 1, jour)).getUTCDay();
}

/**
 * Raccourcis de date, calculés dans le fuseau du client : demain matin, midi
 * et soir, puis lundi prochain.
 */
export function choixRapides(maintenant: Date, fuseau: string): ChoixRapide[] {
  const aujourdhui = utcVersLocal(maintenant, fuseau).slice(0, 10);
  const demain = (heure: string) => ajouterJoursLocal(`${aujourdhui}T${heure}`, 1);
  // Lundi prochain : au moins dans deux jours, pour ne pas doublonner « demain ».
  const jour = jourDeSemaine(aujourdhui);
  let jusquAuLundi = (8 - jour) % 7 || 7;
  if (jusquAuLundi < 2) jusquAuLundi += 7;
  return [
    { libelle: "Demain 9 h", valeur: demain("09:00") },
    { libelle: "Demain 12 h", valeur: demain("12:00") },
    { libelle: "Demain 18 h", valeur: demain("18:00") },
    { libelle: "Lundi 9 h", valeur: ajouterJoursLocal(`${aujourdhui}T09:00`, jusquAuLundi) },
  ];
}

/** Premier jour acceptable dans le calendrier : aujourd'hui, dans le fuseau du client. */
export function aujourdhuiLocal(maintenant: Date, fuseau: string): string {
  return `${utcVersLocal(maintenant, fuseau).slice(0, 10)}T00:00`;
}
