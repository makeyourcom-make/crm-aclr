/**
 * Styles de champs MYC Arena (repris du CRM) : 44 px, rayon 12, bord #D5DAE6,
 * focus = bord navy + halo navy 100, erreur = bord alerte.
 *
 * À passer à `<Input className={CLASSE_CHAMP} />` (tailwind-merge remplace les
 * classes d'origine) ou aux `<select>` / `<textarea>` natifs.
 * 16 px sur téléphone (pas de zoom iOS au focus), 14 px dès 768 px.
 */
const BASE =
  "w-full min-w-0 rounded-[12px] border border-border-strong bg-card text-base font-medium text-foreground shadow-none outline-none transition-[border-color,box-shadow] placeholder:font-normal placeholder:text-muted-foreground focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100 disabled:cursor-not-allowed disabled:bg-navy-50 disabled:opacity-70 aria-invalid:border-alert-500 aria-invalid:ring-alert-50 md:text-sm";

/** Champ texte, nombre ou date, 44 px. */
export const CLASSE_CHAMP = `${BASE} h-11 px-3`;

/** Variante compacte (filtres, fenêtres volantes), 36 px. */
export const CLASSE_CHAMP_PETIT = `${BASE} h-9 px-2.5 md:text-[13px]`;

/** `<select>` natif, 44 px. */
export const CLASSE_LISTE = `${BASE} h-11 cursor-pointer px-3 pr-8`;

/** `<select>` natif compact, 36 px. */
export const CLASSE_LISTE_PETITE = `${BASE} h-9 cursor-pointer px-2.5 pr-7 md:text-[13px]`;

/** `<textarea>` natif. */
export const CLASSE_ZONE_TEXTE = `${BASE} min-h-[88px] px-3 py-2.5 leading-relaxed`;

/** Libellé au-dessus d'un champ (12 px, gras). */
export const CLASSE_LIBELLE = "mb-1.5 block text-xs font-bold text-foreground";

/** Aide sous un champ (12 px, discret). */
export const CLASSE_AIDE = "mt-1.5 text-xs leading-relaxed text-muted-foreground";

/** Message d'erreur sous un champ. */
export const CLASSE_ERREUR_CHAMP = "mt-1.5 text-xs font-bold text-alert-700";
