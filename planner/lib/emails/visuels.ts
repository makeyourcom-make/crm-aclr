/**
 * Montrer une publication dans un e-mail à l'équipe (contrat, section 107) : ses
 * images, son texte réseau par réseau, et l'avant-après d'une correction.
 *
 * Les images passent par le service d'images du site, en petit : un carrousel
 * entier pèse moins qu'une seule photo d'origine. Un clic ouvre le fichier.
 */
import { separerExemples, adressePlanche, genreExemple } from "@planner/lib/exemples/regles";
import { citation, echapper, paragraphe } from "@planner/lib/emails/gabarit";
import { sansOptimisation } from "@planner/lib/images";

export interface VisuelPourEmail {
  id: string;
  type: "IMAGE" | "VIDEO" | "DOCUMENT";
  url: string;
  vignetteUrl: string | null;
}
/** Le texte d'un ou de plusieurs réseaux qui ont le même. */
export interface TextePourEmail {
  reseaux: string;
  texte: string;
}

const DISCRET = "#5B6478";
const BORD = "#E3E7F2";
const CORAIL = "#F47174";
/** Au-delà, un e-mail devient trop long : le reste se voit dans le Planner. */
const IMAGES_MAX = 12;

/** L'adresse d'une image réduite ; `origine` : le site qui sert les images. */
function reduite(url: string, origine: string): string {
  if (!origine.startsWith("https://") || sansOptimisation(url)) return url;
  return `${origine}/_next/image?url=${encodeURIComponent(url)}&w=640&q=75`;
}

interface Case {
  legende: string;
  /** Image à montrer ; null : pas d'aperçu (vidéo sans vignette, document). */
  image: string | null;
  lien: string;
  genre: string;
  forte?: boolean;
}

function dessiner(c: Case, origine: string): string {
  const cadre = c.forte ? `3px solid ${CORAIL}` : `1px solid ${BORD}`;
  const contenu = c.image
    ? `<img src="${echapper(reduite(c.image, origine))}" alt="${echapper(c.legende)}" width="100%" style="display:block;width:100%;height:auto;border:${cadre};border-radius:10px;box-sizing:border-box;">`
    : `<span style="display:block;border:${cadre};border-radius:10px;padding:28px 8px;text-align:center;font-size:13px;color:${DISCRET};">Ouvrir ${echapper(c.genre)}</span>`;
  return `<p style="margin:0 0 6px;font-size:12px;line-height:1.4;font-weight:700;color:${c.forte ? CORAIL : DISCRET};">${echapper(c.legende)}</p><a href="${echapper(c.lien)}" style="text-decoration:none;color:${DISCRET};">${contenu}</a>`;
}

/** Des cases côte à côte, `colonnes` par ligne. */
function grille(cases: readonly Case[], colonnes: number, origine: string): string {
  const lignes: string[] = [];
  for (let i = 0; i < cases.length; i += colonnes) {
    const rang = Array.from({ length: colonnes }, (_, k) => cases[i + k]);
    lignes.push(
      `<tr>${rang
        .map((c) => `<td width="${Math.floor(100 / colonnes)}%" style="padding:0 5px 12px;vertical-align:top;">${c ? dessiner(c, origine) : "&nbsp;"}</td>`)
        .join("")}</tr>`,
    );
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px;table-layout:fixed;">${lignes.join("")}</table>`;
}

const GENRES = { IMAGE: "l'image", VIDEO: "la vidéo", DOCUMENT: "le document" } as const;
const NOMS = { IMAGE: "Image", VIDEO: "Vidéo", DOCUMENT: "Document" } as const;
const enCase = (v: VisuelPourEmail, legende: string, forte = false): Case => ({
  legende,
  image: v.type === "IMAGE" ? v.url : v.vignetteUrl,
  lien: v.url,
  genre: GENRES[v.type],
  forte,
});

/** Un titre d'étape : « 1. La publication aujourd'hui ». */
export function etape(numero: number, titre: string): string {
  return `<h2 style="margin:26px 0 12px;padding-top:18px;border-top:1px solid ${BORD};font-size:17px;line-height:1.35;font-weight:800;color:#0E1936;">${numero}. ${echapper(titre)}</h2>`;
}

/** Toutes les images d'une publication, numérotées dans l'ordre. `nouvelles` : celles à signaler. */
function tous(visuels: readonly VisuelPourEmail[], origine: string, nouvelles: ReadonlySet<string> = new Set()): string {
  if (visuels.length === 0) return paragraphe("Cette publication n'a pas de visuel.");
  const cases = visuels.slice(0, IMAGES_MAX).map((v, i) => {
    const nom = visuels.length > 1 ? `${NOMS[v.type]} ${i + 1}` : NOMS[v.type];
    const nouvelle = nouvelles.has(v.id);
    return enCase(v, nouvelle ? `${nom}, nouvelle` : nom, nouvelle);
  });
  const reste = visuels.length - cases.length;
  return grille(cases, visuels.length > 4 ? 3 : 2, origine) + (reste > 0 ? paragraphe(`Et ${reste} de plus, à voir dans le Planner.`) : "");
}

const textes = (liste: readonly TextePourEmail[]) =>
  liste.map((t) => paragraphe(`<strong>Texte${t.reseaux ? ` (${echapper(t.reseaux)})` : ""} :</strong>`) + citation(t.texte || "(vide)")).join("");

/** La publication telle qu'elle est : ses visuels puis ses textes. */
export function publicationActuelle(visuels: readonly VisuelPourEmail[], liste: readonly TextePourEmail[], origine: string): string {
  return tous(visuels, origine) + textes(liste);
}

/** La demande du client : ses mots, puis ses fichiers joints en images et ses liens. */
export function demandeDuClient(message: string, origine: string): string {
  const { texte, exemples } = separerExemples(message);
  const cases: Case[] = [];
  const liens: string[] = [];
  for (const adresse of exemples) {
    const genre = genreExemple(adresse);
    if (genre === "lien") liens.push(adresse);
    else cases.push({ legende: `Fichier joint ${cases.length + 1}`, image: genre === "image" ? adresse : adressePlanche(adresse), lien: adresse, genre: genre === "image" ? GENRES.IMAGE : GENRES.VIDEO });
  }
  return (
    (texte.trim() ? citation(texte.trim()) : "") +
    (cases.length > 0 ? grille(cases, 2, origine) : "") +
    liens.map((l) => paragraphe(`<a href="${echapper(l)}" style="color:${DISCRET};word-break:break-all;">${echapper(l)}</a>`)).join("")
  );
}

/** « 2 », « 2 et 3 », « 2 à 6 et 9 ». */
function enumerer(numeros: readonly number[]): string {
  const morceaux: string[] = [];
  for (let i = 0; i < numeros.length; i += 1) {
    const debut = i;
    while (numeros[i + 1] === numeros[i] + 1) i += 1;
    if (i - debut >= 2) morceaux.push(`${numeros[debut]} à ${numeros[i]}`);
    else morceaux.push(...numeros.slice(debut, i + 1).map(String));
  }
  return morceaux.length > 1 ? `${morceaux.slice(0, -1).join(", ")} et ${morceaux.at(-1)}` : morceaux[0];
}

/**
 * Les visuels après correction. Des images remplacées à leur place : avant et
 * après côte à côte. Un ajout, un retrait ou un nouvel ordre : tout le nouveau
 * carrousel, les nouvelles images signalées.
 */
export function visuelsCorriges(avant: readonly VisuelPourEmail[], apres: readonly VisuelPourEmail[], origine: string): string {
  const connus = new Set(avant.map((v) => v.id));
  const changes = apres.flatMap((v, i) => (v.id === avant[i]?.id ? [] : [i]));
  if (avant.length === apres.length && changes.length === 0) return paragraphe("Les visuels ne changent pas.");
  const remplacees = avant.length === apres.length && changes.every((i) => !connus.has(apres[i].id));
  if (!remplacees || changes.length > IMAGES_MAX / 2) {
    return tous(apres, origine, new Set(apres.filter((v) => !connus.has(v.id)).map((v) => v.id)));
  }
  const nom = (i: number) => (apres.length > 1 ? `${NOMS[apres[i].type]} ${i + 1}, ` : "");
  const cases = changes.flatMap((i) => [enCase(avant[i], `${nom(i)}avant`), enCase(apres[i], `${nom(i)}après`, true)]);
  const pareilles = apres.flatMap((_, i) => (changes.includes(i) ? [] : [i + 1]));
  const suite =
    pareilles.length === 0 ? "" : paragraphe(pareilles.length === 1 ? `L'image ${pareilles[0]} ne change pas.` : `Les images ${enumerer(pareilles)} ne changent pas.`);
  return grille(cases, 2, origine) + suite;
}
