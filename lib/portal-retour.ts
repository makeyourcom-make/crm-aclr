/**
 * Le retour préécrit d'un client sur une publication (contrat Planner, sections 100 et 104) :
 * ce qui ne va pas, puis les précisions utiles à chaque point (réseau du texte, image du
 * carrousel, nouvelle photo jointe ou à proposer, date exacte). Le message se suffit à
 * lui-même : l'agence, l'e-mail et l'agent qui prépare la correction le lisent tel quel.
 * Sans base : utilisable dans le navigateur.
 */
export const POINTS_RETOUR = [
  { cle: "texte", bouton: "Le texte" },
  { cle: "visuel", bouton: "Le visuel" },
  { cle: "date", bouton: "La date ou l'heure" },
  { cle: "autre", bouton: "Autre chose" },
] as const;
export type PointRetour = (typeof POINTS_RETOUR)[number]["cle"];

/** Ce que la publication montre : les précisions à demander en dépendent. */
export type FormeVisuel = "image" | "carrousel" | "video";
export function formeDuVisuel(medias: readonly { type: string }[]): FormeVisuel | null {
  if (medias.length === 0) return null;
  if (medias.length > 1) return "carrousel";
  return medias[0].type === "VIDEO" ? "video" : "image";
}

interface Changement {
  cle: string;
  bouton: string;
  formes: readonly FormeVisuel[];
  /** Il faut un nouveau fichier : le client le joint, ou nous laisse proposer. */
  fichier?: true;
  /** Porte sur l'ensemble : inutile de demander quelle image. */
  ensemble?: true;
}
const IMAGES = ["image", "carrousel"] as const;
export const CHANGEMENTS_VISUEL: readonly Changement[] = [
  { cle: "photo", bouton: "Changer la photo", formes: IMAGES, fichier: true },
  { cle: "ecrit", bouton: "Le texte écrit dessus", formes: IMAGES },
  { cle: "couleurs", bouton: "Les couleurs", formes: IMAGES },
  { cle: "mise_en_page", bouton: "La mise en page", formes: IMAGES },
  { cle: "retirer", bouton: "Retirer une image", formes: ["carrousel"] },
  { cle: "ajouter", bouton: "Ajouter une image", formes: ["carrousel"], fichier: true, ensemble: true },
  { cle: "ordre", bouton: "L'ordre des images", formes: ["carrousel"], ensemble: true },
  { cle: "video", bouton: "Remplacer la vidéo", formes: ["video"], fichier: true },
  { cle: "couper", bouton: "Couper un passage", formes: ["video"] },
  { cle: "sous_titres", bouton: "Les sous-titres", formes: ["video"] },
  { cle: "son", bouton: "La musique ou le son", formes: ["video"] },
  { cle: "couverture", bouton: "L'image de couverture", formes: ["video"], fichier: true },
  { cle: "forme", bouton: "Passer en photo, carrousel ou vidéo", formes: ["image", "carrousel", "video"], ensemble: true },
];
/** Avec le fichier joint, ces demandes se comprennent sans un mot de plus. */
const SANS_EXPLICATION = ["photo", "video", "couverture"];

export const USAGES_FICHIERS = [
  { cle: "utiliser", bouton: "À utiliser dans la publication" },
  { cle: "exemple", bouton: "Seulement un exemple" },
] as const;
export type UsageFichiers = (typeof USAGES_FICHIERS)[number]["cle"];
export const SOURCES_FICHIER = [
  { cle: "joint", bouton: "Je la joins ci-dessous" },
  { cle: "proposer", bouton: "Proposez-m'en une" },
] as const;
export type SourceFichier = (typeof SOURCES_FICHIER)[number]["cle"];

export interface SaisieRetour {
  points: readonly PointRetour[];
  reponses: Partial<Record<PointRetour, string>>;
  /** Le texte de quel réseau ; vide : pas encore dit. */
  reseaux: readonly string[];
  changements: readonly string[];
  /** Images du carrousel, à partir de 1 ; vide : pas encore dit. */
  images: readonly number[];
  source: SourceFichier | null;
  /** « 2027-01-14T18:00 ». */
  quand: string;
  /** Ce que l'on fait des photos et vidéos jointes ; ne compte que s'il y en a. */
  usage: UsageFichiers;
}
export const RETOUR_VIDE: SaisieRetour = { points: [], reponses: {}, reseaux: [], changements: [], images: [], source: null, quand: "", usage: "utiliser" };

/** La publication sur laquelle porte le retour. */
export interface ContexteRetour {
  /** Le compte, quand la personne en voit plusieurs. */
  compte: string | null;
  quand: string;
  reseaux: readonly string[];
  forme: FormeVisuel | null;
  nbMedias: number;
}

export const changementsPossibles = (forme: FormeVisuel | null) => CHANGEMENTS_VISUEL.filter((c) => forme !== null && c.formes.includes(forme));
const choisis = (c: ContexteRetour, s: SaisieRetour) => changementsPossibles(c.forme).filter((x) => s.changements.includes(x.cle));
export const demandeUneImage = (c: ContexteRetour, s: SaisieRetour) => c.forme === "carrousel" && choisis(c, s).some((x) => !x.ensemble);
export const demandeUnFichier = (c: ContexteRetour, s: SaisieRetour) => choisis(c, s).some((x) => x.fichier);

const minuscule = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const enLigne = (l: readonly string[]) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} et ${l[l.length - 1]}`);

/** « jeudi 14 janvier 2027 à 18h00 » ; null si la date n'est pas valable. */
export function dateLisible(local: string): string | null {
  const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? new Date(`${local}:00Z`) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  const jour = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  return `${jour} à ${local.slice(11).replace(":", "h")}`;
}

/** Tous les réseaux touchés d'un coup, ou un par un. */
export const tousLesReseaux = (c: ContexteRetour, s: SaisieRetour) => c.reseaux.every((r) => s.reseaux.includes(r));

type Resultat = { texte: string } | { erreur: string };

function usageDesFichiers(s: SaisieRetour): string {
  return `Fichiers joints : ${s.usage === "exemple" && s.source !== "joint" ? "exemple à suivre, ne pas publier" : "à utiliser dans la publication"}`;
}

export function composerRetour(c: ContexteRetour, s: SaisieRetour, fichiersJoints = false): Resultat {
  if (s.points.length === 0) return { erreur: "Choisissez ce qu'il faut changer : le texte, le visuel, la date ou autre chose." };
  const mot = (p: PointRetour) => (s.reponses[p] ?? "").trim();
  const lignes: string[] = [];

  if (s.points.includes("texte")) {
    if (c.reseaux.length > 1 && s.reseaux.length === 0) return { erreur: "Texte : choisissez le réseau concerné, ou « Tous »." };
    if (mot("texte").length < 2) return { erreur: "Texte : écrivez la phrase à changer, et par quoi la remplacer." };
    const reseaux = c.reseaux.length > 1 && tousLesReseaux(c, s) ? "tous les réseaux" : enLigne(c.reseaux.filter((r) => c.reseaux.length === 1 || s.reseaux.includes(r)));
    lignes.push(`Texte (${reseaux}) : ${mot("texte")}`);
  }

  if (s.points.includes("visuel")) {
    const liste = choisis(c, s);
    if (c.forme !== null && liste.length === 0) return { erreur: "Visuel : touchez ce qu'il faut changer." };
    const images = [...s.images].filter((n) => n >= 1 && n <= c.nbMedias).sort((a, b) => a - b);
    if (demandeUneImage(c, s) && images.length === 0) return { erreur: "Visuel : touchez l'image concernée." };
    if (demandeUnFichier(c, s)) {
      if (s.source === null) return { erreur: "Nouveau fichier : dites-nous si vous le joignez ou si nous vous en proposons un." };
      if (s.source === "joint" && !fichiersJoints) return { erreur: "Joignez votre photo ou votre vidéo, ou choisissez « Proposez-m'en une »." };
    }
    const clair = s.source === "joint" && liste.length > 0 && liste.every((x) => SANS_EXPLICATION.includes(x.cle));
    if (!clair && mot("visuel").length < 2) return { erreur: "Visuel : précisez en quelques mots ce que vous souhaitez." };
    const ou = demandeUneImage(c, s) ? (images.length === c.nbMedias ? "toutes les images" : `image${images.length > 1 ? "s" : ""} ${enLigne(images.map(String))} sur ${c.nbMedias}`) : c.forme === "video" ? "vidéo" : null;
    const quoi = liste.map((x) => minuscule(x.bouton)).join(", ");
    lignes.push([`Visuel${ou ? ` (${ou})` : ""} : ${quoi || mot("visuel")}`, quoi && mot("visuel")].filter(Boolean).join(". "));
    if (demandeUnFichier(c, s)) lignes.push(`Nouveau fichier : ${s.source === "joint" ? "joint à ce message" : "à nous de le proposer"}`);
  }

  if (s.points.includes("date")) {
    const lisible = dateLisible(s.quand);
    if (!lisible) return { erreur: "Date : choisissez le jour et l'heure que vous préférez." };
    lignes.push(`Date et heure : ${lisible} (${s.quand})${mot("date") ? `. ${mot("date")}` : ""}`);
  }
  if (s.points.includes("autre")) {
    if (mot("autre").length < 2) return { erreur: "Autre chose : dites-nous en quelques mots ce que vous souhaitez." };
    lignes.push(`Autre : ${mot("autre")}`);
  }
  if (fichiersJoints) lignes.push(usageDesFichiers(s));
  return { texte: [c.compte && `Compte : ${c.compte}`, `Publication : ${c.quand}, ${enLigne(c.reseaux)}`, ...lignes].filter(Boolean).join("\n") };
}

/** La réponse du client à une question de l'équipe : quelques mots, ou un fichier. */
export function composerReponse(s: SaisieRetour, fichiersJoints: boolean): Resultat {
  const mot = (s.reponses.autre ?? "").trim();
  if (mot.length < 2 && !fichiersJoints) return { erreur: "Écrivez votre réponse, ou joignez le fichier demandé." };
  return { texte: [mot || "Voici le fichier demandé.", fichiersJoints && usageDesFichiers(s)].filter(Boolean).join("\n") };
}
