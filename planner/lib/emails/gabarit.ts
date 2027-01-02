/**
 * Mise en page commune des e-mails : une seule colonne de 560 px au plus,
 * lisible sur téléphone, aux couleurs de l'agence (navy et corail).
 *
 * Tout est en tableaux et en styles en ligne : c'est ce que les messageries
 * affichent de façon fiable. Aucune image distante, sauf les visuels d'une
 * publication montrés à l'équipe (visuels.ts).
 *
 * Les gabarits passent leurs textes par `echapper()` : une donnée saisie
 * (nom, texte de publication, commentaire) ne peut pas injecter de HTML.
 */
import { APP_NAME, NOM_AGENCE } from "@planner/lib/constants";

const NAVY = "#0E1936";
const CORAIL = "#F47174";
const FOND = "#F4F6FB";
const BORD = "#E3E7F2";
const TEXTE = "#0E1936";
const DISCRET = "#5B6478";
const POLICE = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** Rend un texte inoffensif dans du HTML. */
export function echapper(texte: string | null | undefined): string {
  return (texte ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Texte saisi → HTML : échappé, retours à la ligne conservés. */
export function texteVersHtml(texte: string | null | undefined): string {
  return echapper(texte).replace(/\r?\n/g, "<br>");
}

/** Extrait d'un texte long, coupé proprement. */
export function extrait(texte: string | null | undefined, longueur = 220): string {
  const propre = (texte ?? "").replace(/\s+/g, " ").trim();
  if (propre.length <= longueur) return propre;
  return `${propre.slice(0, longueur - 1).trimEnd()}…`;
}

/** Paragraphe courant. `html` doit déjà être sûr (texte échappé). */
export function paragraphe(html: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${TEXTE};">${html}</p>`;
}

/** Citation (texte d'une publication, commentaire d'un client). */
export function citation(texte: string | null | undefined): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td style="border-left:4px solid ${CORAIL};background:${FOND};border-radius:0 12px 12px 0;padding:12px 16px;font-size:14px;line-height:1.6;color:${TEXTE};">${texteVersHtml(texte)}</td></tr></table>`;
}

export interface LigneFiche {
  libelle: string;
  /** Valeur en texte brut (elle est échappée ici). */
  valeur: string;
}

/** Petite fiche « libellé : valeur » (client, date, réseaux…). */
export function fiche(lignes: LigneFiche[]): string {
  const rangs = lignes
    .filter((l) => l.valeur.trim() !== "")
    .map(
      (l) =>
        `<tr><td style="padding:6px 12px 6px 0;font-size:13px;color:${DISCRET};white-space:nowrap;vertical-align:top;">${echapper(l.libelle)}</td><td style="padding:6px 0;font-size:14px;font-weight:600;color:${TEXTE};vertical-align:top;">${echapper(l.valeur)}</td></tr>`,
    )
    .join("");
  if (!rangs) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px;border-top:1px solid ${BORD};border-bottom:1px solid ${BORD};width:100%;"><tr><td style="padding:6px 0;"><table role="presentation" cellpadding="0" cellspacing="0">${rangs}</table></td></tr></table>`;
}

/** Liste à puces. Chaque élément est du HTML déjà sûr. */
export function liste(elements: string[]): string {
  if (elements.length === 0) return "";
  const puces = elements
    .map(
      (e) =>
        `<tr><td style="padding:0 10px 10px 0;vertical-align:top;font-size:15px;line-height:1.5;color:${CORAIL};">&#9679;</td><td style="padding:0 0 10px;font-size:14px;line-height:1.55;color:${TEXTE};">${e}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">${puces}</table>`;
}

function bouton(libelle: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;"><tr><td style="border-radius:12px;background:${NAVY};"><a href="${echapper(url)}" style="display:inline-block;padding:14px 24px;font-family:${POLICE};font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">${echapper(libelle)}</a></td></tr></table><p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:${DISCRET};">Si le bouton ne fonctionne pas, copiez cette adresse dans votre navigateur :<br><a href="${echapper(url)}" style="color:${DISCRET};word-break:break-all;">${echapper(url)}</a></p>`;
}

export interface ContenuEmail {
  /** Titre affiché en tête du message (texte brut). */
  titre: string;
  /** Phrase d'aperçu montrée par la messagerie à côté du sujet (texte brut). */
  apercu?: string;
  /** Corps, en HTML déjà sûr (voir `paragraphe`, `citation`, `fiche`, `liste`). */
  corps: string;
  bouton?: { libelle: string; url: string };
  /** Petite note sous le bouton, en HTML déjà sûr. */
  note?: string;
  /**
   * Formule de l'aide sous le bouton : vouvoiement (défaut, e-mails aux
   * clients) ou tutoiement (e-mails à l'équipe).
   */
  tutoiement?: boolean;
}

/** Assemble un e-mail complet (document HTML). */
export function gabaritEmail(contenu: ContenuEmail): string {
  let blocBouton = contenu.bouton ? bouton(contenu.bouton.libelle, contenu.bouton.url) : "";
  if (contenu.tutoiement) {
    blocBouton = blocBouton.replace(
      "copiez cette adresse dans votre navigateur",
      "copie cette adresse dans ton navigateur",
    );
  }
  const apercu = contenu.apercu
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${echapper(contenu.apercu)}</div>`
    : "";
  const note = contenu.note
    ? `<p style="margin:0 0 16px;font-size:13px;line-height:1.55;color:${DISCRET};">${contenu.note}</p>`
    : "";

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${echapper(contenu.titre)}</title>
</head>
<body style="margin:0;padding:0;background:${FOND};font-family:${POLICE};color:${TEXTE};-webkit-text-size-adjust:100%;">
${apercu}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${FOND};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
<tr><td style="padding:0 4px 14px;font-size:15px;font-weight:800;letter-spacing:-0.01em;color:${NAVY};">${echapper(NOM_AGENCE)} <span style="color:${CORAIL};">&#9679;</span> <span style="font-weight:600;color:${DISCRET};">Planner</span></td></tr>
<tr><td style="background:#FFFFFF;border:1px solid ${BORD};border-radius:20px;overflow:hidden;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="height:6px;background:${CORAIL};font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="padding:28px 24px 12px;">
<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;font-weight:800;letter-spacing:-0.02em;color:${NAVY};">${echapper(contenu.titre)}</h1>
${contenu.corps}
${blocBouton}
${note}
</td></tr>
</table>
</td></tr>
<tr><td style="padding:16px 8px 0;font-size:12px;line-height:1.5;color:${DISCRET};text-align:center;">Message automatique de ${echapper(APP_NAME)}, l'outil de publication de ${echapper(NOM_AGENCE)}.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

/** Un e-mail prêt à partir. */
export interface Email {
  sujet: string;
  html: string;
}
