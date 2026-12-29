/**
 * Rapport hebdomadaire de ChatGPT (contrat, section 98) : le mail « Weekly insights for … »
 * d'OpenAI, lu dans sa version texte. Fonctions pures.
 */

export interface SujetChatgpt {
  nom: string;
  mentions: number;
  /** En pour cent. */
  part: number;
}
export interface SemaineChatgpt {
  debut: string;
  fin: string;
  mentions: number;
  clicsFiche: number | null;
  clicsSite: number | null;
  /** Évolution donnée par ChatGPT face à la semaine d'avant, en pour cent. */
  evolution: { mentions: number | null; clicsFiche: number | null; clicsSite: number | null };
  sujets: SujetChatgpt[];
}
export interface RapportChatgpt {
  /** L'identifiant de la fiche chez ChatGPT : il ne change pas d'une semaine à l'autre. */
  profil: string;
  nom: string;
  semaine: SemaineChatgpt;
}

export const OBJET_RAPPORT = /^\s*Weekly insights for\s+(.{1,120}?)\s*$/i;

const MOIS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const entier = (t: string) => Number(t.replace(/[,\s\u00a0\u202f]/g, ""));

function jour(mois: string, quantieme: string, annee: number): string | null {
  const m = MOIS.indexOf(mois.slice(0, 3).toLowerCase());
  if (m < 0) return null;
  const d = new Date(Date.UTC(annee, m, Number(quantieme)));
  return d.getUTCMonth() === m ? d.toISOString().slice(0, 10) : null;
}

/** « Dec 20 - 26, 2026 », « Dec 27 - Jan 2, 2027 », « Dec 27, 2026 - Jan 2, 2027 ». */
export function lireDates(texte: string): { debut: string; fin: string } | null {
  const m = texte.match(/\b([A-Z][a-z]{2,8})\.?\s+(\d{1,2})(?:,\s*(\d{4}))?\s*[\u2010-\u2015-]\s*(?:([A-Z][a-z]{2,8})\.?\s+)?(\d{1,2}),\s*(\d{4})\b/);
  if (!m) return null;
  const [, moisDebut, jourDebut, anneeDebut, moisFin, jourFin, annee] = m;
  const fin = jour(moisFin ?? moisDebut, jourFin, Number(annee));
  let debut = jour(moisDebut, jourDebut, Number(anneeDebut ?? annee));
  // La semaine du Nouvel An : l'année écrite est celle de la fin.
  if (debut && fin && debut > fin && !anneeDebut) debut = jour(moisDebut, jourDebut, Number(annee) - 1);
  if (!debut || !fin || debut > fin) return null;
  return (Date.parse(fin) - Date.parse(debut)) / 86_400_000 <= 13 ? { debut, fin } : null;
}

function mesure(texte: string, nom: string): { valeur: number | null; evolution: number | null } {
  const m = texte.match(new RegExp(`^\\s*${nom}\\s*:\\s*([\\d][\\d,\\s\\u00a0\\u202f]*)(?:\\(\\s*([+\\-\\u2212\\u2013]?)\\s*([\\d.,]+)\\s*%\\s*\\))?`, "im"));
  if (!m) return { valeur: null, evolution: null };
  const valeur = entier(m[1]);
  const pourcent = m[3] ? Number(m[3].replace(/,/g, "")) : null;
  return {
    valeur: Number.isSafeInteger(valeur) ? valeur : null,
    evolution: pourcent === null || !Number.isFinite(pourcent) ? null : m[2] && m[2] !== "+" ? -pourcent : pourcent,
  };
}

/** null : ce n'est pas un rapport, ou sa présentation a changé. */
export function lireRapport(objet: string, texte: string): RapportChatgpt | null {
  const nom = objet.match(OBJET_RAPPORT)?.[1];
  const profil = texte.match(/business-hub\/(bizprof_[A-Za-z0-9]{8,80})/)?.[1];
  const dates = lireDates(texte);
  const mentions = mesure(texte, "Mentions");
  if (!nom || !profil || !dates || mentions.valeur === null) return null;
  const fiche = mesure(texte, "Profile clicks");
  const site = mesure(texte, "Website clicks");
  const sujets = [...texte.matchAll(/^\s*(.{2,140}?)\s*\|\s*([\d,]+)\s*\|\s*([\d.]+)\s*%\s*$/gm)].slice(0, 10).map(([, sujet, n, part]) => ({ nom: sujet, mentions: entier(n), part: Number(part) }));
  return {
    profil,
    nom,
    semaine: {
      ...dates,
      mentions: mentions.valeur,
      clicsFiche: fiche.valeur,
      clicsSite: site.valeur,
      evolution: { mentions: mentions.evolution, clicsFiche: fiche.evolution, clicsSite: site.evolution },
      sujets,
    },
  };
}

/** ChatGPT écrit ses sujets en anglais : ceux déjà vus sont traduits, un nouveau reste tel quel. */
const SUJETS: Record<string, string> = {
  "local restaurants, bars and cafés": "Restaurants, bars et cafés du coin",
  "local venues and service recommendations": "Lieux et services recommandés dans la région",
  "gift ideas and personal touches": "Idées cadeaux et attentions personnelles",
};
export const sujetEnFrancais = (nom: string) => SUJETS[nom.trim().toLowerCase()] ?? nom;

/** « Restaurant Elmer Sàrl » → « restaurant elmer » : pour reconnaître un client sans se tromper. */
export const nomSimple = (nom: string) =>
  nom
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(sarl|sagl|sa|gmbh|ag)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
