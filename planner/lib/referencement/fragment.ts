/**
 * Retrouver une phrase dans le code d'une page, et ne changer qu'elle (contrat,
 * section 82). Fichier pur. La phrase doit tenir dans un seul morceau de texte,
 * sans balise au milieu : ainsi la mise en page ne peut pas bouger.
 */
import { decoder } from "@planner/lib/referencement/page";

export interface Place {
  debut: number;
  fin: number;
  /** Déjà dans un lien, un titre ou un bouton. */
  dansLien: boolean;
}

const BALISES = /<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w:-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
const FERMEES_AUX_LIENS = /^(a|button|h[1-6])$/;

/** Texte simplifié d'un morceau, avec la place de chaque caractère dans le code. */
function simplifier(code: string): { texte: string; places: number[] } {
  let texte = "";
  const places: number[] = [];
  const ajouter = (c: string, ou: number) => {
    for (const x of c) {
      const propre = /[\s\u00a0\u202f]/.test(x) ? " " : x.replace(/[’‘]/, "'").replace(/[“”]/, '"');
      if (propre === " " && texte.endsWith(" ")) continue;
      const bas = propre.toLowerCase();
      for (let k = 0; k < bas.length; k++) places.push(ou);
      texte += bas;
    }
  };
  for (let i = 0; i < code.length; ) {
    const entite = code[i] === "&" ? /^&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/i.exec(code.slice(i, i + 12)) : null;
    ajouter(entite ? decoder(entite[0]) : code[i], i);
    i += entite ? entite[0].length : 1;
  }
  places.push(code.length);
  return { texte, places };
}

/** Toutes les places d'une phrase dans du code HTML (ou du texte simple). */
export function placesDe(code: string, phrase: string): Place[] {
  const cherche = simplifier(phrase.trim()).texte.trim();
  if (!cherche) return [];
  const places: Place[] = [];
  let liens = 0;
  const lire = (debut: number, fin: number) => {
    const s = simplifier(code.slice(debut, fin));
    for (let i = s.texte.indexOf(cherche); i >= 0; i = s.texte.indexOf(cherche, i + cherche.length)) {
      places.push({ debut: debut + s.places[i], fin: debut + s.places[i + cherche.length], dansLien: liens > 0 });
    }
  };
  let position = 0;
  BALISES.lastIndex = 0;
  for (let m = BALISES.exec(code); m; m = BALISES.exec(code)) {
    lire(position, m.index);
    position = BALISES.lastIndex;
    if (m[3] && FERMEES_AUX_LIENS.test(m[3].toLowerCase())) liens = Math.max(0, liens + (m[2] === "/" ? -1 : 1));
  }
  lire(position, code.length);
  return places;
}

export const echapper = (texte: string) => texte.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Des mots entiers : relier « sucre » ne coupe pas « sucrerie ». */
export function motsEntiers(code: string, p: Place): boolean {
  const lettre = /[\p{L}\p{N}]/u;
  return !lettre.test(code[p.debut - 1] ?? " ") && !lettre.test(code[p.fin] ?? " ");
}

/** Réglages d'un bloc Elementor qui contiennent du texte lu par les visiteurs. */
const TEXTES_ELEMENTOR = /^(editor|title|text|description|description_text|title_text|tab_title|tab_content|item_title|item_description|testimonial_content|content)$/;
const RICHES_ELEMENTOR = /^(editor|tab_content)$/;

/** Passe sur chaque texte d'une page Elementor. `changer` rend le nouveau texte, ou le même. `avecCode` : aussi les blocs de code HTML, signalés par `estCode`. */
export function parcourirElementor(noeud: unknown, changer: (texte: string, riche: boolean, estCode: boolean) => string, avecCode = false): void {
  if (Array.isArray(noeud)) {
    for (const n of noeud) parcourirElementor(n, changer, avecCode);
  } else if (noeud && typeof noeud === "object") {
    const objet = noeud as Record<string, unknown>;
    for (const [cle, valeur] of Object.entries(objet)) {
      if (typeof valeur === "string") {
        const code = avecCode && cle === "html";
        if (code || TEXTES_ELEMENTOR.test(cle)) objet[cle] = changer(valeur, code || RICHES_ELEMENTOR.test(cle), code);
      } else parcourirElementor(valeur, changer, avecCode);
    }
  }
}
