/**
 * Petits outils de couleur, pour poser un texte lisible sur une couleur
 * choisie librement (couleur d'une marque, couleur d'un réseau). Fichier pur.
 */

const NAVY = "#0E1936";
const BLANC = "#FFFFFF";
const NOIR = "#000000";
/** Couleur de repli quand la valeur enregistrée n'est pas un hexadécimal. */
export const COULEUR_MARQUE_PAR_DEFAUT = "#2F4470";

/** Lit « #abc » ou « #aabbcc » ; null si ce n'est pas une couleur hexadécimale. */
export function lireHex(couleur: string | null | undefined): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((couleur ?? "").trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

/** Couleur hexadécimale normalisée (« #AABBCC »), ou la couleur de repli. */
export function couleurSure(
  couleur: string | null | undefined,
  repli = COULEUR_MARQUE_PAR_DEFAUT,
): string {
  const rvb = lireHex(couleur);
  if (!rvb) return repli;
  return `#${rvb.map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/** Luminance relative (WCAG 2), de 0 (noir) à 1 (blanc). */
export function luminance([r, v, b]: [number, number, number]): number {
  const canal = (valeur: number) => {
    const c = valeur / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(r) + 0.7152 * canal(v) + 0.0722 * canal(b);
}

/** Rapport de contraste WCAG entre deux couleurs hexadécimales (1 à 21). */
export function contraste(a: string, b: string): number {
  const la = luminance(lireHex(a) ?? [0, 0, 0]);
  const lb = luminance(lireHex(b) ?? [0, 0, 0]);
  const [clair, sombre] = la >= lb ? [la, lb] : [lb, la];
  return (clair + 0.05) / (sombre + 0.05);
}

/**
 * Couleur de texte lisible sur un fond : blanc si le contraste suffit (4.5:1),
 * sinon navy, et pour les rares teintes moyennes où ni l'un ni l'autre ne
 * suffit, le plus contrasté du blanc et du noir. Le contraste obtenu est
 * toujours d'au moins 4.5:1.
 * @example texteLisibleSur("#00CED1") → "#0E1936" ; texteLisibleSur("#0A66C2") → "#FFFFFF"
 */
export function texteLisibleSur(fond: string | null | undefined): string {
  const sur = couleurSure(fond);
  const surBlanc = contraste(sur, BLANC);
  if (surBlanc >= 4.5) return BLANC;
  if (contraste(sur, NAVY) >= 4.5) return NAVY;
  return surBlanc >= contraste(sur, NOIR) ? BLANC : NOIR;
}
