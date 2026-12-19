/**
 * Le rapport « Insights » du Gestionnaire de fiches Google (contrat, section 34) :
 * lecture du fichier CSV et rapprochement des fiches avec les clients. Sans base.
 *
 * Google rend un total par fiche pour la période demandée, sans écrire cette
 * période dans le fichier : elle est donc donnée par la personne qui l'importe.
 */
import { ErreurMetier } from "@planner/lib/erreurs";
import { slugifier } from "@planner/lib/texte";

export const MESURES_FICHE = [
  "rechercheMobile",
  "rechercheOrdinateur",
  "mapsMobile",
  "mapsOrdinateur",
  "appels",
  "messages",
  "reservations",
  "itineraires",
  "clicsSite",
  "commandes",
  "clicsMenu",
  "reservationsHotel",
] as const;
export type MesureFiche = (typeof MESURES_FICHE)[number];
/** null : Google n'a pas rendu ce chiffre. */
export type ChiffresFiche = Record<MesureFiche, number | null>;

export interface FicheRapport {
  /** Ce qui reconnaît la fiche d'un rapport à l'autre : son code de magasin, sinon son nom et son adresse. */
  cle: string;
  code: string | null;
  nom: string;
  adresse: string | null;
  chiffres: ChiffresFiche;
}

const COLONNES: Record<MesureFiche, string> = {
  rechercheMobile: "recherche-google-mobile",
  rechercheOrdinateur: "recherche-google-ordinateur",
  mapsMobile: "google-maps-mobile",
  mapsOrdinateur: "google-maps-ordinateur",
  appels: "appels",
  messages: "messages",
  reservations: "reservations",
  itineraires: "itineraire",
  clicsSite: "clics-vers-le-site-web",
  commandes: "commandes-de-repas",
  clicsMenu: "clics-sur-le-menu",
  reservationsHotel: "reservations-d-hotel",
};

/** Découpe un CSV : virgules, guillemets doublés, retours à la ligne dans une case. */
export function lireCsv(texte: string): string[][] {
  const lignes: string[][] = [];
  let ligne: string[] = [];
  let case_ = "";
  let entreGuillemets = false;
  const t = texte.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (entreGuillemets) {
      if (c !== '"') case_ += c;
      else if (t[i + 1] === '"') {
        case_ += '"';
        i++;
      } else entreGuillemets = false;
    } else if (c === '"') entreGuillemets = true;
    else if (c === ",") {
      ligne.push(case_);
      case_ = "";
    } else if (c === "\n") {
      ligne.push(case_);
      lignes.push(ligne);
      ligne = [];
      case_ = "";
    } else if (c !== "\r") case_ += c;
  }
  if (case_ !== "" || ligne.length > 0) lignes.push([...ligne, case_]);
  return lignes.filter((l) => l.some((v) => v.trim() !== ""));
}

export function cleFiche(code: string | null, nom: string, adresse: string | null): string {
  return code ? `code:${code}` : `nom:${slugifier(nom)}|${adresse ? slugifier(adresse) : ""}`;
}

const PAS_LE_RAPPORT =
  "Ce fichier n'est pas le rapport des fiches Google. Dans le Gestionnaire de fiches : coche les établissements, « Actions », puis « Insights ».";

/** Les fiches du rapport. Lève une `ErreurMetier` en clair si le fichier n'est pas le bon. */
export function lireRapport(texte: string): FicheRapport[] {
  const [entetes, ...lignes] = lireCsv(texte);
  if (!entetes) throw new ErreurMetier("Ce fichier est vide.");
  const noms = entetes.map((e) => slugifier(e));
  const iCode = noms.indexOf("code-de-magasin");
  const iNom = noms.indexOf("nom-de-l-entreprise");
  const iAdresse = noms.indexOf("adresse");
  const colonnes = MESURES_FICHE.map((m) => [m, noms.indexOf(COLONNES[m])] as const);
  if (iCode < 0 || iNom < 0 || iAdresse < 0 || colonnes.some(([, i]) => i < 0)) throw new ErreurMetier(PAS_LE_RAPPORT);

  const fiches: FicheRapport[] = [];
  const vues = new Set<string>();
  for (const ligne of lignes) {
    const nom = (ligne[iNom] ?? "").trim();
    // La deuxième ligne du rapport explique les colonnes : elle n'a pas de nom d'entreprise.
    if (!nom) continue;
    const code = (ligne[iCode] ?? "").trim() || null;
    const adresse = (ligne[iAdresse] ?? "").trim() || null;
    const chiffres = {} as ChiffresFiche;
    for (const [mesure, i] of colonnes) {
      const brut = (ligne[i] ?? "").replace(/[\s'’]/g, "");
      if (brut !== "" && !/^\d{1,12}$/.test(brut)) throw new ErreurMetier(`Un chiffre de la fiche « ${nom} » n'est pas lisible. Rien n'a été importé.`);
      chiffres[mesure] = brut === "" ? null : Number(brut);
    }
    const cle = cleFiche(code, nom, adresse);
    if (vues.has(cle)) throw new ErreurMetier(`La fiche « ${nom} » est deux fois dans le rapport, sans rien pour les distinguer. Rien n'a été importé.`);
    vues.add(cle);
    fiches.push({ cle, code, nom, adresse, chiffres });
  }
  if (fiches.length === 0) throw new ErreurMetier("Ce rapport ne contient aucune fiche.");
  return fiches;
}

// ───────────────────────── Rapprochement avec les clients ─────────────────────────

const MOTS_VIDES = new Set(["sarl", "sa", "sagl", "de", "du", "des", "la", "le", "les", "d", "et", "a", "en", "by", "ch", "salon", "restaurant", "cabinet"]);

function mots(nom: string): string[] {
  return slugifier(nom.replace(/['’]/g, "")).split("-").filter((m) => !MOTS_VIDES.has(m));
}

/** Mots de métier : seuls, ils ne disent pas de quel client il s'agit. */
const MOTS_METIER = new Set(["coiffure", "beaute", "immobilier", "sanitaire", "chauffage", "atelier", "garage", "formation", "massages", "sport", "nutrition"]);

const contient = (grand: readonly string[], petit: readonly string[]) =>
  petit.filter((m) => !MOTS_METIER.has(m)).length > 0 && petit.join("").length >= 5 && petit.every((m) => grand.includes(m));

/**
 * Le client qui ressemble à la fiche, d'après le nom seul ; null dès qu'il y en a
 * plusieurs. Une simple proposition : rien n'est relié sans l'accord de la personne.
 */
export function proposerClient(nomFiche: string, clients: readonly { id: string; nom: string }[]): string | null {
  const fiche = mots(nomFiche);
  const tete = mots(nomFiche.split(/\s[-–—]\s|[:|/]/)[0]);
  const trouves = clients.filter((c) => {
    const client = mots(c.nom);
    return contient(fiche, client) || contient(client, tete) || (tete.length > 0 && tete.join("") === client.join(""));
  });
  return trouves.length === 1 ? trouves[0].id : null;
}
