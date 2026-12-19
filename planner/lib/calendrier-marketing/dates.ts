/**
 * Les dates du calendrier marketing (contrat, section 66). Fichier pur.
 *
 * Chaque date est fixe (« MM-JJ ») ou calculée chaque année (Pâques, n-ième
 * jour d'un mois…). `pays` : INT (partout), CH, FR. `lieu` précise un canton
 * ou une région quand la date n'est pas suisse ou française partout.
 * Les fêtes qui suivent le calendrier lunaire (Nouvel An chinois, Ramadan,
 * Aïd, Hanoucca) ne sont pas calculées : l'équipe les ajoute à la main.
 */

export type Pays = "INT" | "CH" | "FR";
export type TypeDate = "ferie" | "fete" | "journee" | "commerce";

export const LIBELLE_TYPE_DATE: Record<TypeDate, string> = {
  ferie: "Jour férié",
  fete: "Fête et tradition",
  journee: "Journée mondiale",
  commerce: "Temps fort commercial",
};
export const LIBELLE_PAYS: Record<Pays, string> = { INT: "International", CH: "Suisse", FR: "France" };

/** Quand tombe la date une année donnée (« MM-JJ »). */
export type Quand = string | ((annee: number) => string);

export interface DefDate {
  quand: Quand;
  nom: string;
  pays: Pays;
  type: TypeDate;
  lieu?: string;
}

const deux = (n: number) => String(n).padStart(2, "0");
const mmjj = (d: Date) => `${deux(d.getUTCMonth() + 1)}-${deux(d.getUTCDate())}`;
const utc = (annee: number, mois: number, jour: number) => new Date(Date.UTC(annee, mois - 1, jour));
const plusJours = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** Dimanche de Pâques (calendrier grégorien, méthode de Meeus). */
export function paques(annee: number): Date {
  const a = annee % 19;
  const b = Math.floor(annee / 100);
  const c = annee % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31);
  const jour = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(annee, mois, jour);
}

/** Le n-ième jour `jourSemaine` (0 = dimanche) d'un mois ; n = -1 : le dernier. */
export function nieme(annee: number, mois: number, jourSemaine: number, n: number): Date {
  if (n > 0) {
    const premier = utc(annee, mois, 1);
    const decalage = (jourSemaine - premier.getUTCDay() + 7) % 7;
    return plusJours(premier, decalage + (n - 1) * 7);
  }
  const dernier = utc(annee, mois + 1, 0);
  return plusJours(dernier, -((dernier.getUTCDay() - jourSemaine + 7) % 7));
}

const P = (decalage: number) => (annee: number) => mmjj(plusJours(paques(annee), decalage));
const N = (mois: number, jourSemaine: number, n: number, apres = 0) => (annee: number) => mmjj(plusJours(nieme(annee, mois, jourSemaine, n), apres));
const DIM = 0, LUN = 1, MAR = 2, MER = 3, JEU = 4, VEN = 5, SAM = 6;

/** Fête des mères en France : dernier dimanche de mai, ou premier de juin si c'est la Pentecôte. */
function fetesDesMeresFrance(annee: number): string {
  const d = nieme(annee, 5, DIM, -1);
  return mmjj(d.getTime() === plusJours(paques(annee), 49).getTime() ? plusJours(d, 7) : d);
}

/** Black Friday : le lendemain du quatrième jeudi de novembre. */
const blackFriday = (annee: number) => plusJours(nieme(annee, 11, JEU, 4), 1);

/** Premier dimanche de l'Avent : quatre dimanches avant Noël. */
function premierAvent(annee: number): string {
  const veille = utc(annee, 12, 24);
  return mmjj(plusJours(veille, -veille.getUTCDay() - 21));
}

export const DATES: DefDate[] = [
  // ── Janvier ──
  { quand: "01-01", nom: "Nouvel An", pays: "INT", type: "ferie" },
  { quand: "01-01", nom: "Début du Dry January", pays: "INT", type: "fete" },
  { quand: "01-02", nom: "Saint-Berchtold", pays: "CH", type: "ferie", lieu: "plusieurs cantons (VD, NE, JU, FR, BE…)" },
  { quand: "01-04", nom: "Journée mondiale du braille", pays: "INT", type: "journee" },
  { quand: "01-06", nom: "Épiphanie, la galette ou le gâteau des rois", pays: "INT", type: "fete" },
  { quand: N(1, MER, 2), nom: "Début des soldes d'hiver", pays: "FR", type: "commerce" },
  { quand: N(1, LUN, 3), nom: "Blue Monday, le jour le plus déprimant de l'année", pays: "INT", type: "commerce" },
  { quand: "01-21", nom: "Journée internationale des câlins", pays: "INT", type: "journee" },
  { quand: "01-24", nom: "Journée internationale de l'éducation", pays: "INT", type: "journee" },
  { quand: "01-27", nom: "Journée de la mémoire de l'Holocauste", pays: "INT", type: "journee" },
  { quand: "01-30", nom: "Journée mondiale du croissant", pays: "INT", type: "journee" },
  // ── Février ──
  { quand: "02-02", nom: "Chandeleur, les crêpes", pays: "INT", type: "fete" },
  { quand: "02-02", nom: "Journée mondiale des zones humides", pays: "INT", type: "journee" },
  { quand: "02-04", nom: "Journée mondiale contre le cancer", pays: "INT", type: "journee" },
  { quand: N(2, MAR, 2), nom: "Journée pour un internet plus sûr (Safer Internet Day)", pays: "INT", type: "journee" },
  { quand: "02-10", nom: "Journée mondiale des légumineuses", pays: "INT", type: "journee" },
  { quand: "02-11", nom: "Journée internationale des femmes et des filles de science", pays: "INT", type: "journee" },
  { quand: "02-13", nom: "Journée mondiale de la radio", pays: "INT", type: "journee" },
  { quand: "02-14", nom: "Saint-Valentin", pays: "INT", type: "commerce" },
  { quand: "02-20", nom: "Journée mondiale de la justice sociale", pays: "INT", type: "journee" },
  { quand: "02-21", nom: "Journée internationale de la langue maternelle", pays: "INT", type: "journee" },
  { quand: P(-47), nom: "Mardi gras", pays: "INT", type: "fete" },
  { quand: P(-46), nom: "Mercredi des Cendres, début du Carême", pays: "INT", type: "fete" },
  { quand: P(-41), nom: "Carnaval de Bâle (Basler Fasnacht)", pays: "CH", type: "fete", lieu: "Bâle" },
  // ── Mars ──
  { quand: "03-01", nom: "Instauration de la République", pays: "CH", type: "ferie", lieu: "Neuchâtel" },
  { quand: N(3, DIM, 1), nom: "Fête des grands-mères", pays: "FR", type: "commerce" },
  { quand: "03-08", nom: "Journée internationale des droits des femmes", pays: "INT", type: "journee" },
  { quand: "03-14", nom: "Pi Day (3,14)", pays: "INT", type: "journee" },
  { quand: "03-15", nom: "Journée mondiale des droits des consommateurs", pays: "INT", type: "journee" },
  { quand: "03-17", nom: "Saint-Patrick", pays: "INT", type: "fete" },
  { quand: "03-18", nom: "Journée mondiale du recyclage", pays: "INT", type: "journee" },
  { quand: "03-19", nom: "Saint-Joseph", pays: "CH", type: "ferie", lieu: "Valais et quelques cantons catholiques" },
  { quand: "03-20", nom: "Journée internationale du bonheur", pays: "INT", type: "journee" },
  { quand: "03-20", nom: "Journée internationale de la Francophonie", pays: "INT", type: "journee" },
  { quand: "03-21", nom: "Journée internationale des forêts", pays: "INT", type: "journee" },
  { quand: "03-21", nom: "Journée mondiale de la poésie", pays: "INT", type: "journee" },
  { quand: "03-21", nom: "Journée mondiale de la trisomie 21", pays: "INT", type: "journee" },
  { quand: "03-22", nom: "Journée mondiale de l'eau", pays: "INT", type: "journee" },
  { quand: "03-23", nom: "Journée météorologique mondiale", pays: "INT", type: "journee" },
  { quand: "03-25", nom: "Journée internationale de la gaufre", pays: "INT", type: "journee" },
  { quand: "03-27", nom: "Journée mondiale du théâtre", pays: "INT", type: "journee" },
  { quand: N(3, SAM, -1), nom: "Earth Hour, une heure sans lumière", pays: "INT", type: "journee" },
  { quand: N(3, DIM, -1), nom: "Passage à l'heure d'été", pays: "INT", type: "fete" },
  // ── Avril ──
  { quand: "04-01", nom: "Poisson d'avril", pays: "INT", type: "fete" },
  { quand: "04-02", nom: "Journée mondiale de sensibilisation à l'autisme", pays: "INT", type: "journee" },
  { quand: "04-07", nom: "Journée mondiale de la santé", pays: "INT", type: "journee" },
  { quand: P(-7), nom: "Rameaux", pays: "INT", type: "fete" },
  { quand: P(-2), nom: "Vendredi saint", pays: "CH", type: "ferie", lieu: "presque tous les cantons" },
  { quand: P(-2), nom: "Vendredi saint", pays: "FR", type: "ferie", lieu: "Alsace et Moselle" },
  { quand: P(0), nom: "Pâques", pays: "INT", type: "fete" },
  { quand: P(1), nom: "Lundi de Pâques", pays: "CH", type: "ferie", lieu: "presque tous les cantons" },
  { quand: P(1), nom: "Lundi de Pâques", pays: "FR", type: "ferie" },
  { quand: N(4, LUN, 3), nom: "Sechseläuten", pays: "CH", type: "fete", lieu: "Zurich" },
  { quand: "04-21", nom: "Journée mondiale de la créativité et de l'innovation", pays: "INT", type: "journee" },
  { quand: "04-22", nom: "Jour de la Terre", pays: "INT", type: "journee" },
  { quand: "04-23", nom: "Journée mondiale du livre et du droit d'auteur", pays: "INT", type: "journee" },
  { quand: "04-26", nom: "Journée mondiale de la propriété intellectuelle", pays: "INT", type: "journee" },
  { quand: "04-28", nom: "Journée mondiale de la sécurité et de la santé au travail", pays: "INT", type: "journee" },
  { quand: "04-29", nom: "Journée internationale de la danse", pays: "INT", type: "journee" },
  { quand: "04-30", nom: "Journée internationale du jazz", pays: "INT", type: "journee" },
  // ── Mai ──
  { quand: "05-01", nom: "Fête du travail", pays: "FR", type: "ferie" },
  { quand: "05-01", nom: "Fête du travail", pays: "CH", type: "ferie", lieu: "quelques cantons (ZH, BS, NE, JU…)" },
  { quand: N(5, DIM, 1), nom: "Journée mondiale du rire", pays: "INT", type: "journee" },
  { quand: N(5, JEU, 1), nom: "Journée mondiale du mot de passe", pays: "INT", type: "journee" },
  { quand: "05-03", nom: "Journée mondiale de la liberté de la presse", pays: "INT", type: "journee" },
  { quand: "05-04", nom: "Star Wars Day (May the 4th be with you)", pays: "INT", type: "fete" },
  { quand: "05-05", nom: "Journée mondiale de l'hygiène des mains", pays: "INT", type: "journee" },
  { quand: "05-08", nom: "Victoire du 8 mai 1945", pays: "FR", type: "ferie" },
  { quand: "05-08", nom: "Journée mondiale de la Croix-Rouge", pays: "INT", type: "journee" },
  { quand: "05-09", nom: "Journée de l'Europe", pays: "INT", type: "journee" },
  { quand: N(5, DIM, 2), nom: "Fête des mères", pays: "CH", type: "commerce" },
  { quand: fetesDesMeresFrance, nom: "Fête des mères", pays: "FR", type: "commerce" },
  { quand: "05-12", nom: "Journée internationale des infirmières", pays: "INT", type: "journee" },
  { quand: "05-15", nom: "Journée internationale des familles", pays: "INT", type: "journee" },
  { quand: "05-17", nom: "Journée mondiale des télécommunications et de la société de l'information", pays: "INT", type: "journee" },
  { quand: "05-18", nom: "Journée internationale des musées", pays: "INT", type: "journee" },
  { quand: "05-20", nom: "Journée mondiale des abeilles", pays: "INT", type: "journee" },
  { quand: "05-21", nom: "Journée internationale du thé", pays: "INT", type: "journee" },
  { quand: "05-21", nom: "Journée mondiale de la diversité culturelle", pays: "INT", type: "journee" },
  { quand: "05-22", nom: "Journée internationale de la biodiversité", pays: "INT", type: "journee" },
  { quand: N(5, VEN, -1), nom: "Fête des voisins (date la plus courante)", pays: "FR", type: "fete" },
  { quand: "05-28", nom: "Journée internationale du burger", pays: "INT", type: "journee" },
  { quand: "05-31", nom: "Journée mondiale sans tabac", pays: "INT", type: "journee" },
  { quand: P(39), nom: "Ascension", pays: "CH", type: "ferie" },
  { quand: P(39), nom: "Ascension", pays: "FR", type: "ferie" },
  { quand: P(49), nom: "Pentecôte", pays: "INT", type: "fete" },
  { quand: P(50), nom: "Lundi de Pentecôte", pays: "CH", type: "ferie", lieu: "presque tous les cantons" },
  { quand: P(50), nom: "Lundi de Pentecôte", pays: "FR", type: "ferie" },
  { quand: P(60), nom: "Fête-Dieu", pays: "CH", type: "ferie", lieu: "cantons catholiques (VS, FR, JU…)" },
  // ── Juin ──
  { quand: "06-01", nom: "Journée mondiale des parents", pays: "INT", type: "journee" },
  { quand: "06-01", nom: "Journée mondiale du lait", pays: "INT", type: "journee" },
  { quand: N(6, DIM, 1), nom: "Fête des pères", pays: "CH", type: "commerce" },
  { quand: "06-03", nom: "Journée mondiale de la bicyclette", pays: "INT", type: "journee" },
  { quand: "06-05", nom: "Journée mondiale de l'environnement", pays: "INT", type: "journee" },
  { quand: "06-08", nom: "Journée mondiale des océans", pays: "INT", type: "journee" },
  { quand: "06-14", nom: "Journée mondiale du don de sang", pays: "INT", type: "journee" },
  { quand: N(6, DIM, 3), nom: "Fête des pères", pays: "FR", type: "commerce" },
  { quand: "06-20", nom: "Journée mondiale des réfugiés", pays: "INT", type: "journee" },
  { quand: "06-21", nom: "Fête de la musique", pays: "INT", type: "fete" },
  { quand: "06-21", nom: "Journée internationale du yoga", pays: "INT", type: "journee" },
  { quand: "06-23", nom: "Journée olympique", pays: "INT", type: "journee" },
  { quand: "06-23", nom: "Commémoration du plébiscite jurassien", pays: "CH", type: "ferie", lieu: "Jura" },
  { quand: N(6, MER, -1), nom: "Début des soldes d'été", pays: "FR", type: "commerce" },
  { quand: "06-27", nom: "Journée des micro, petites et moyennes entreprises", pays: "INT", type: "journee" },
  { quand: "06-30", nom: "Journée mondiale des réseaux sociaux", pays: "INT", type: "journee" },
  // ── Juillet ──
  { quand: N(7, SAM, 1), nom: "Journée internationale des coopératives", pays: "INT", type: "journee" },
  { quand: "07-07", nom: "Journée mondiale du chocolat", pays: "INT", type: "journee" },
  { quand: "07-11", nom: "Journée mondiale de la population", pays: "INT", type: "journee" },
  { quand: "07-14", nom: "Fête nationale française", pays: "FR", type: "ferie" },
  { quand: "07-17", nom: "Journée mondiale des émojis", pays: "INT", type: "journee" },
  { quand: "07-18", nom: "Journée internationale Nelson Mandela", pays: "INT", type: "journee" },
  { quand: "07-30", nom: "Journée internationale de l'amitié", pays: "INT", type: "journee" },
  // ── Août ──
  { quand: "08-01", nom: "Fête nationale suisse", pays: "CH", type: "ferie" },
  { quand: N(8, VEN, 1), nom: "Journée internationale de la bière", pays: "INT", type: "journee" },
  { quand: "08-08", nom: "Journée internationale du chat", pays: "INT", type: "journee" },
  { quand: "08-12", nom: "Journée internationale de la jeunesse", pays: "INT", type: "journee" },
  { quand: "08-13", nom: "Journée internationale des gauchers", pays: "INT", type: "journee" },
  { quand: "08-15", nom: "Assomption", pays: "FR", type: "ferie" },
  { quand: "08-15", nom: "Assomption", pays: "CH", type: "ferie", lieu: "cantons catholiques (VS, FR, JU…)" },
  { quand: "08-19", nom: "Journée mondiale de la photographie", pays: "INT", type: "journee" },
  { quand: "08-19", nom: "Journée mondiale de l'aide humanitaire", pays: "INT", type: "journee" },
  { quand: "08-26", nom: "Journée internationale du chien", pays: "INT", type: "journee" },
  // ── Septembre ──
  { quand: N(9, DIM, 1, 4), nom: "Jeûne genevois", pays: "CH", type: "ferie", lieu: "Genève" },
  { quand: "09-08", nom: "Journée internationale de l'alphabétisation", pays: "INT", type: "journee" },
  { quand: "09-10", nom: "Journée mondiale de prévention du suicide", pays: "INT", type: "journee" },
  { quand: "09-15", nom: "Journée internationale de la démocratie", pays: "INT", type: "journee" },
  { quand: N(9, DIM, 3), nom: "Jeûne fédéral", pays: "CH", type: "fete" },
  { quand: N(9, DIM, 3, 1), nom: "Lundi du Jeûne fédéral", pays: "CH", type: "ferie", lieu: "Vaud" },
  { quand: N(9, SAM, 3), nom: "Journées européennes du patrimoine", pays: "FR", type: "fete" },
  { quand: "09-21", nom: "Journée internationale de la paix", pays: "INT", type: "journee" },
  { quand: "09-22", nom: "Journée mondiale sans voiture", pays: "INT", type: "journee" },
  { quand: "09-27", nom: "Journée mondiale du tourisme", pays: "INT", type: "journee" },
  { quand: "09-29", nom: "Journée mondiale du cœur", pays: "INT", type: "journee" },
  { quand: "09-30", nom: "Journée internationale de la traduction", pays: "INT", type: "journee" },
  // ── Octobre ──
  { quand: "10-01", nom: "Début d'Octobre rose (cancer du sein)", pays: "INT", type: "journee" },
  { quand: "10-01", nom: "Journée internationale du café", pays: "INT", type: "journee" },
  { quand: "10-01", nom: "Journée internationale des personnes âgées", pays: "INT", type: "journee" },
  { quand: "10-02", nom: "Journée internationale de la non-violence", pays: "INT", type: "journee" },
  { quand: N(10, LUN, 1), nom: "Journée mondiale de l'habitat", pays: "INT", type: "journee" },
  { quand: "10-04", nom: "Journée mondiale des animaux", pays: "INT", type: "journee" },
  { quand: "10-05", nom: "Journée mondiale des enseignants", pays: "INT", type: "journee" },
  { quand: N(10, JEU, 2), nom: "Journée mondiale de la vue", pays: "INT", type: "journee" },
  { quand: N(10, VEN, 2), nom: "Journée mondiale de l'œuf", pays: "INT", type: "journee" },
  { quand: N(10, SAM, 2), nom: "Journée nationale du commerce de proximité", pays: "FR", type: "commerce" },
  { quand: "10-10", nom: "Journée mondiale de la santé mentale", pays: "INT", type: "journee" },
  { quand: "10-11", nom: "Journée internationale de la fille", pays: "INT", type: "journee" },
  { quand: "10-16", nom: "Journée mondiale de l'alimentation", pays: "INT", type: "journee" },
  { quand: "10-16", nom: "Journée mondiale du pain", pays: "INT", type: "journee" },
  { quand: "10-25", nom: "Journée mondiale des pâtes", pays: "INT", type: "journee" },
  { quand: N(10, DIM, -1), nom: "Passage à l'heure d'hiver", pays: "INT", type: "fete" },
  { quand: "10-31", nom: "Halloween", pays: "INT", type: "commerce" },
  { quand: "10-31", nom: "Journée mondiale des villes", pays: "INT", type: "journee" },
  // ── Novembre ──
  { quand: "11-01", nom: "Toussaint", pays: "FR", type: "ferie" },
  { quand: "11-01", nom: "Toussaint", pays: "CH", type: "ferie", lieu: "cantons catholiques (VS, FR, JU…)" },
  { quand: "11-01", nom: "Début de Movember", pays: "INT", type: "journee" },
  { quand: "11-01", nom: "Début du Mois sans tabac", pays: "FR", type: "journee" },
  { quand: "11-01", nom: "Journée mondiale du véganisme", pays: "INT", type: "journee" },
  { quand: "11-10", nom: "Journée mondiale de la science", pays: "INT", type: "journee" },
  { quand: "11-11", nom: "Armistice de 1918", pays: "FR", type: "ferie" },
  { quand: "11-11", nom: "Singles' Day, la journée des célibataires", pays: "INT", type: "commerce" },
  { quand: "11-13", nom: "Journée mondiale de la gentillesse", pays: "INT", type: "journee" },
  { quand: "11-14", nom: "Journée mondiale du diabète", pays: "INT", type: "journee" },
  { quand: "11-16", nom: "Journée internationale de la tolérance", pays: "INT", type: "journee" },
  { quand: N(11, JEU, 3), nom: "Beaujolais nouveau", pays: "FR", type: "fete" },
  { quand: N(11, JEU, 3), nom: "Journée mondiale de la philosophie", pays: "INT", type: "journee" },
  { quand: "11-19", nom: "Journée internationale des hommes", pays: "INT", type: "journee" },
  { quand: "11-20", nom: "Journée mondiale de l'enfance et des droits de l'enfant", pays: "INT", type: "journee" },
  { quand: "11-21", nom: "Journée mondiale de la télévision", pays: "INT", type: "journee" },
  { quand: "11-25", nom: "Journée pour l'élimination de la violence à l'égard des femmes", pays: "INT", type: "journee" },
  { quand: (a) => mmjj(blackFriday(a)), nom: "Black Friday", pays: "INT", type: "commerce" },
  { quand: (a) => mmjj(plusJours(blackFriday(a), 3)), nom: "Cyber Monday", pays: "INT", type: "commerce" },
  { quand: (a) => mmjj(plusJours(blackFriday(a), 4)), nom: "Giving Tuesday, la journée du don", pays: "INT", type: "journee" },
  { quand: premierAvent, nom: "Premier dimanche de l'Avent", pays: "INT", type: "fete" },
  // ── Décembre ──
  { quand: "12-01", nom: "Journée mondiale de lutte contre le sida", pays: "INT", type: "journee" },
  { quand: "12-03", nom: "Journée internationale des personnes handicapées", pays: "INT", type: "journee" },
  { quand: "12-05", nom: "Journée internationale des bénévoles", pays: "INT", type: "journee" },
  { quand: "12-05", nom: "Journée mondiale des sols", pays: "INT", type: "journee" },
  { quand: "12-06", nom: "Saint-Nicolas", pays: "CH", type: "fete" },
  { quand: "12-06", nom: "Saint-Nicolas", pays: "FR", type: "fete", lieu: "Est de la France" },
  { quand: "12-08", nom: "Immaculée Conception", pays: "CH", type: "ferie", lieu: "cantons catholiques (VS, FR…)" },
  { quand: "12-10", nom: "Journée des droits de l'homme", pays: "INT", type: "journee" },
  { quand: "12-11", nom: "Journée internationale de la montagne", pays: "INT", type: "journee" },
  { quand: "12-12", nom: "Fête de l'Escalade", pays: "CH", type: "fete", lieu: "Genève" },
  { quand: "12-24", nom: "Veille de Noël", pays: "INT", type: "fete" },
  { quand: "12-25", nom: "Noël", pays: "INT", type: "ferie" },
  { quand: "12-26", nom: "Saint-Étienne", pays: "CH", type: "ferie", lieu: "presque tous les cantons" },
  { quand: "12-26", nom: "Saint-Étienne", pays: "FR", type: "ferie", lieu: "Alsace et Moselle" },
  { quand: "12-31", nom: "Saint-Sylvestre", pays: "INT", type: "fete" },
  { quand: "12-31", nom: "Restauration de la République", pays: "CH", type: "ferie", lieu: "Genève" },
];

/** La date d'une entrée une année donnée, « AAAA-MM-JJ ». */
export const dateDe = (d: Pick<DefDate, "quand">, annee: number) => `${annee}-${typeof d.quand === "string" ? d.quand : d.quand(annee)}`;
