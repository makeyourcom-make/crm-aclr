/**
 * Mise en forme du corps d'un article (contrat, section 24).
 *
 * Le corps s'écrit en texte simple avec quelques repères, les mêmes que ceux
 * que pose la barre d'outils de l'éditeur (et que Claude écrit de lui-même) :
 *
 *   ## Sous-titre              ### Petit sous-titre
 *   **gras**   *italique*      [texte du lien](https://exemple.ch)
 *   - liste à puces            1. liste numérotée
 *   > citation                 --- (trait de séparation)
 *   ![description](https://…)  une image, sur sa propre ligne
 *
 * `enHtml` en fait le HTML de la page. Tout ce qui vient du texte est échappé :
 * aucune balise écrite dans le corps n'arrive telle quelle dans la page, et un
 * lien ne peut mener qu'à une adresse http(s), à une adresse du site (« / ») ou
 * à un e-mail.
 *
 * Fichier pur : lisible côté serveur comme dans le navigateur (aperçu).
 */

const ECHAPPEMENTS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Échappe un texte pour le poser dans du HTML (contenu ou attribut). */
export function echapper(texte: string): string {
  return texte.replace(/[&<>"']/g, (c) => ECHAPPEMENTS[c] ?? c);
}

/** Une adresse de lien acceptée, ou null : http(s), adresse du site, e-mail, ancre. */
export function adresseDeLien(valeur: string): string | null {
  const adresse = valeur.trim();
  if (!adresse || /[\s<>"'`]/.test(adresse)) return null;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(adresse)) return adresse;
  if (/^(\/(?!\/)|#)/.test(adresse)) return adresse;
  return null;
}

/** Une adresse d'image acceptée : https seulement, ou une image du site (« / »). */
function adresseImage(valeur: string): string | null {
  const adresse = valeur.trim();
  if (!adresse || /[\s<>"'`]/.test(adresse)) return null;
  return /^https:\/\//i.test(adresse) || /^\/(?!\/)/.test(adresse) ? adresse : null;
}

/** Gras, italique et liens dans une ligne ; le reste est échappé. */
function enLigne(texte: string): string {
  let reste = texte;
  let html = "";
  // Un lien à la fois, pour que le texte autour soit échappé sans toucher aux adresses.
  const lien = /\[([^\]\n]+)\]\(([^)\s]+)\)/;
  for (let trouve = lien.exec(reste); trouve; trouve = lien.exec(reste)) {
    html += accents(reste.slice(0, trouve.index));
    const adresse = adresseDeLien(trouve[2]);
    html += adresse
      ? `<a href="${echapper(adresse)}"${/^https?:/i.test(adresse) ? ' rel="noopener"' : ""}>${accents(trouve[1])}</a>`
      : accents(trouve[1]);
    reste = reste.slice(trouve.index + trouve[0].length);
  }
  return html + accents(reste);
}

/** Gras et italique d'un morceau de texte sans lien. */
function accents(texte: string): string {
  return echapper(texte)
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,;:!?])/g, "$1<em>$2</em>");
}

type Bloc =
  | { type: "titre"; niveau: 2 | 3; texte: string }
  | { type: "paragraphe"; lignes: string[] }
  | { type: "liste"; ordonnee: boolean; elements: string[] }
  | { type: "citation"; lignes: string[] }
  | { type: "image"; adresse: string; description: string }
  | { type: "trait" };

const TITRE = /^(#{1,3})\s+(.+?)\s*#*$/;
const PUCE = /^[-*•]\s+(.+)$/;
const NUMERO = /^\d{1,3}[.)]\s+(.+)$/;
const CITATION = /^>\s?(.*)$/;
const IMAGE = /^!\[([^\]\n]*)\]\(([^)\s]+)\)$/;
const TRAIT = /^(-{3,}|\*{3,}|_{3,})$/;

/** Découpe le corps en blocs. */
function enBlocs(corps: string): Bloc[] {
  const blocs: Bloc[] = [];
  // Dans un objet : TypeScript ne suit pas une variable changée depuis une fonction voisine.
  const etat: { courant: Bloc | null } = { courant: null };
  const fermer = () => {
    if (etat.courant) blocs.push(etat.courant);
    etat.courant = null;
  };
  for (const brute of corps.replace(/\r\n?/g, "\n").split("\n")) {
    const ligne = brute.trim();
    if (!ligne) {
      fermer();
      continue;
    }
    const titre = TITRE.exec(ligne);
    if (titre) {
      fermer();
      // Le titre de l'article est le seul grand titre de la page : « # » et « ## » donnent un sous-titre.
      blocs.push({ type: "titre", niveau: titre[1].length === 3 ? 3 : 2, texte: titre[2] });
      continue;
    }
    if (TRAIT.test(ligne)) {
      fermer();
      blocs.push({ type: "trait" });
      continue;
    }
    const image = IMAGE.exec(ligne);
    if (image) {
      fermer();
      const adresse = adresseImage(image[2]);
      if (adresse) blocs.push({ type: "image", adresse, description: image[1].trim() });
      continue;
    }
    const puce = PUCE.exec(ligne);
    const numero = puce ? null : NUMERO.exec(ligne);
    if (puce || numero) {
      const ordonnee = Boolean(numero);
      const texte = (puce ?? numero)?.[1] ?? "";
      const liste = etat.courant;
      if (liste && liste.type === "liste" && liste.ordonnee === ordonnee) liste.elements.push(texte);
      else {
        fermer();
        etat.courant = { type: "liste", ordonnee, elements: [texte] };
      }
      continue;
    }
    const citation = CITATION.exec(ligne);
    if (citation) {
      const bloc = etat.courant;
      if (bloc && bloc.type === "citation") bloc.lignes.push(citation[1]);
      else {
        fermer();
        etat.courant = { type: "citation", lignes: [citation[1]] };
      }
      continue;
    }
    const paragraphe = etat.courant;
    if (paragraphe && paragraphe.type === "paragraphe") paragraphe.lignes.push(ligne);
    else {
      fermer();
      etat.courant = { type: "paragraphe", lignes: [ligne] };
    }
  }
  fermer();
  return blocs;
}

export interface OptionsHtml {
  /** Réécrit l'adresse d'une image avant de la poser dans la page (une adresse du Planner devient complète). */
  image?: (adresse: string) => string;
}

/** Le HTML du corps d'un article. Chaîne vide pour un corps vide. */
export function enHtml(corps: string | null | undefined, options: OptionsHtml = {}): string {
  if (!corps?.trim()) return "";
  const image = options.image ?? ((adresse: string) => adresse);
  return enBlocs(corps)
    .map((bloc) => {
      switch (bloc.type) {
        case "titre":
          return `<h${bloc.niveau}>${enLigne(bloc.texte)}</h${bloc.niveau}>`;
        case "paragraphe":
          return `<p>${bloc.lignes.map(enLigne).join("<br>\n")}</p>`;
        case "liste": {
          const balise = bloc.ordonnee ? "ol" : "ul";
          return `<${balise}>\n${bloc.elements.map((e) => `  <li>${enLigne(e)}</li>`).join("\n")}\n</${balise}>`;
        }
        case "citation":
          return `<blockquote><p>${bloc.lignes.map(enLigne).join("<br>\n")}</p></blockquote>`;
        case "image":
          return `<figure><img src="${echapper(image(bloc.adresse))}" alt="${echapper(bloc.description)}" loading="lazy"></figure>`;
        case "trait":
          return "<hr>";
      }
    })
    .join("\n");
}

/** Le corps sans aucun repère : pour un résumé, une description ou un compte de mots. */
export function enTexteSimple(corps: string | null | undefined): string {
  if (!corps) return "";
  return corps
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((ligne) =>
      ligne
        .trim()
        .replace(IMAGE, "")
        .replace(TRAIT, "")
        .replace(/^#{1,3}\s+/, "")
        .replace(/^[-*•]\s+/, "")
        .replace(/^\d{1,3}[.)]\s+/, "")
        .replace(/^>\s?/, "")
        .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, "$1")
        .replace(/\*\*([^*\n]+)\*\*/g, "$1")
        .replace(/\*([^*\n]+)\*/g, "$1"),
    )
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Nombre de mots du corps. */
export function compterMots(corps: string | null | undefined): number {
  const texte = enTexteSimple(corps);
  return texte ? texte.split(" ").length : 0;
}

/** Temps de lecture, en minutes (200 mots par minute, une minute au moins). */
export function minutesDeLecture(corps: string | null | undefined): number {
  return Math.max(1, Math.round(compterMots(corps) / 200));
}

/** Coupe un texte à la longueur voulue, sur un mot, avec des points de suspension. */
export function raccourcir(texte: string, max: number): string {
  const propre = texte.replace(/\s+/g, " ").trim();
  if (propre.length <= max) return propre;
  const coupe = propre.slice(0, max - 1);
  const espace = coupe.lastIndexOf(" ");
  return `${(espace > max * 0.6 ? coupe.slice(0, espace) : coupe).replace(/[\s,;:.!?-]+$/, "")}…`;
}

/** Longueur maximale de la fin d'adresse d'un article. */
export const ADRESSE_ARTICLE_MAX = 80;

/**
 * La fin d'adresse d'un article, tirée d'un titre ou d'une saisie : minuscules,
 * sans accent, mots séparés par des tirets (« 5 erreurs des PME » → « 5-erreurs-des-pme »).
 * Chaîne vide si rien n'est utilisable.
 */
export function enAdresse(valeur: string | null | undefined): string {
  if (!valeur) return "";
  const propre = valeur
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .replace(/['’]/g, "-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (propre.length <= ADRESSE_ARTICLE_MAX) return propre;
  const coupe = propre.slice(0, ADRESSE_ARTICLE_MAX);
  const tiret = coupe.lastIndexOf("-");
  return (tiret > ADRESSE_ARTICLE_MAX * 0.6 ? coupe.slice(0, tiret) : coupe).replace(/-+$/, "");
}
