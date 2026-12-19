/**
 * Teintes MYC Arena (reprises du CRM) : une teinte = un fond clair, un texte
 * foncé lisible, une couleur vive pour les barres et les points.
 *
 * Toutes les classes sont écrites en entier (pas de concaténation) pour que
 * Tailwind v4 les détecte. Contrastes texte sur fond : tous ≥ 4.5:1.
 */
export type Teinte =
  | "coral"
  | "navy"
  | "vert"
  | "or"
  | "bleu"
  | "violet"
  | "turquoise"
  | "rouge";

export interface ClassesTeinte {
  /** Fond clair (pastilles, tuiles d'icône). */
  fond: string;
  /** Texte ou icône foncés, lisibles sur `fond` et sur blanc. */
  texte: string;
  /** Fond vif (barre, point de statut). */
  plein: string;
  /** Couleur de contour (`ring-2 ${contour}`). */
  contour: string;
  /** Hexadécimal de la teinte vive (SVG, styles en ligne). */
  hex: string;
}

export const TEINTES: Record<Teinte, ClassesTeinte> = {
  coral: {
    fond: "bg-coral-50",
    texte: "text-coral-600",
    plein: "bg-coral-400",
    contour: "ring-coral-400",
    hex: "#F47174",
  },
  navy: {
    fond: "bg-navy-100",
    texte: "text-navy-700",
    plein: "bg-navy-700",
    contour: "ring-navy-700",
    hex: "#0E1936",
  },
  vert: {
    fond: "bg-win-50",
    texte: "text-win-700",
    plein: "bg-win-500",
    contour: "ring-win-500",
    hex: "#12A150",
  },
  or: {
    fond: "bg-gold-50",
    texte: "text-gold-700",
    plein: "bg-gold-500",
    contour: "ring-gold-500",
    hex: "#F5A524",
  },
  bleu: {
    fond: "bg-info-50",
    texte: "text-info-700",
    plein: "bg-info-500",
    contour: "ring-info-500",
    hex: "#3B6FF6",
  },
  violet: {
    fond: "bg-lvl-50",
    texte: "text-lvl-700",
    plein: "bg-lvl-500",
    contour: "ring-lvl-500",
    hex: "#7C5CFC",
  },
  turquoise: {
    fond: "bg-mail-50",
    texte: "text-mail-700",
    plein: "bg-mail-500",
    contour: "ring-mail-500",
    hex: "#0EA5A4",
  },
  rouge: {
    fond: "bg-alert-50",
    texte: "text-alert-700",
    plein: "bg-alert-500",
    contour: "ring-alert-500",
    hex: "#E5484D",
  },
};
