/**
 * Schémas de validation des saisies de publication (zod).
 *
 * Les actions font `Schema.safeParse(saisie)` puis appellent
 * lib/publications/workflow.ts, qui revalide (on ne fait jamais confiance à ce
 * qui vient du navigateur). Ces schémas contrôlent la FORME des données ; les
 * règles des réseaux (longueur du texte, médias requis…) sont dans
 * lib/reseaux.ts, les règles du cycle de vie dans le workflow.
 *
 * Fichier pur : utilisable dans le navigateur (formulaires).
 */
import { z } from "zod";

import { estHeureLocaleValide } from "@planner/lib/dates";
import { LISTE_FORMATS, SchemaOptionsCible } from "@planner/lib/reseaux";

/** Longueur maximale d'un texte, tous réseaux confondus (limite de Facebook, avec marge). */
export const TEXTE_MAX = 70_000;
export const TITRE_INTERNE_MAX = 200;
export const TITRE_CIBLE_MAX = 300;
export const PREMIER_COMMENTAIRE_MAX = 2_200;
export const COMMENTAIRE_MAX = 5_000;
export const CIBLES_MAX = 40;
export const MEDIAS_MAX = 40;

const identifiant = z
  .string({ error: "Identifiant manquant." })
  .trim()
  .min(1, "Identifiant manquant.")
  .max(80, "Identifiant invalide.");

/** Texte facultatif : null, absent ou vide sont ramenés à null. */
function texteOuNul(max: number, message: string, rogner = true) {
  return z
    .string()
    .max(max, message)
    .nullable()
    .transform((v) => {
      if (v === null) return null;
      const propre = rogner ? v.trim() : v;
      return propre.trim() === "" ? null : propre;
    });
}

/** Heure murale « 2026-12-07T09:00 », dans le fuseau de la marque. */
export const SchemaHeureLocale = z
  .string({ error: "Choisis une date et une heure." })
  .refine(estHeureLocaleValide, "La date ou l'heure n'est pas valide.");

function sansDoublon(valeurs: string[]): boolean {
  return new Set(valeurs).size === valeurs.length;
}

/** Une cible : un canal, un format, et ce qui lui est propre. */
export const SchemaCible = z.object({
  canalId: identifiant,
  format: z.enum(LISTE_FORMATS, { error: "Ce format n'existe pas." }),
  /** Texte propre à ce canal ; null = texte commun. */
  texte: texteOuNul(TEXTE_MAX, "Le texte de ce canal est trop long.", false).default(null),
  titre: texteOuNul(TITRE_CIBLE_MAX, "Le titre est trop long.").default(null),
  options: SchemaOptionsCible.nullable().default(null),
});

const champs = {
  /** Libellé interne, jamais publié. */
  titre: texteOuNul(TITRE_INTERNE_MAX, "Le libellé interne dépasse 200 caractères."),
  texte: z.string({ error: "Le texte n'est pas valide." }).max(TEXTE_MAX, "Le texte est trop long."),
  heureLocale: SchemaHeureLocale.nullable(),
  cibles: z
    .array(SchemaCible)
    .max(CIBLES_MAX, "Trop de canaux sont choisis.")
    .refine((c) => sansDoublon(c.map((x) => x.canalId)), "Un même canal est choisi deux fois."),
  /** Médias, dans l'ordre de publication. */
  mediaIds: z
    .array(identifiant)
    .max(MEDIAS_MAX, "Trop de médias sont choisis.")
    .refine(sansDoublon, "Un même média est choisi deux fois."),
  premierCommentaire: texteOuNul(
    PREMIER_COMMENTAIRE_MAX,
    "Le premier commentaire dépasse 2 200 caractères.",
  ),
  /**
   * Forcer ou lever la validation du client pour cette publication ; absent =
   * règle de la marque.
   */
  validationRequise: z.boolean().optional(),
};

/** Création : seule la marque est obligatoire (un brouillon peut être vide). */
export const SchemaCreationPublication = z.object({
  marqueId: identifiant,
  titre: champs.titre.default(null),
  texte: champs.texte.default(""),
  heureLocale: champs.heureLocale.default(null),
  cibles: champs.cibles.default([]),
  mediaIds: champs.mediaIds.default([]),
  premierCommentaire: champs.premierCommentaire.default(null),
  validationRequise: champs.validationRequise,
});

/**
 * Modification : chaque champ est facultatif. Un champ absent n'est pas
 * touché ; `cibles` et `mediaIds`, s'ils sont fournis, remplacent la liste
 * entière. La marque ne se change pas (utilise « dupliquer vers un autre
 * client »).
 */
export const SchemaModificationPublication = z.object({
  titre: champs.titre.optional(),
  texte: champs.texte.optional(),
  heureLocale: champs.heureLocale.optional(),
  cibles: champs.cibles.optional(),
  mediaIds: champs.mediaIds.optional(),
  premierCommentaire: champs.premierCommentaire.optional(),
  validationRequise: champs.validationRequise,
});

export const SchemaDuplication = z.object({
  /** Marque de destination ; absente = même marque. */
  marqueId: identifiant.optional(),
  heureLocale: SchemaHeureLocale.nullable().optional(),
});

/** Texte d'un commentaire ou d'une demande de modification. */
export const SchemaTexteCommentaire = z
  .string({ error: "Écris un commentaire." })
  .trim()
  .min(1, "Écris un commentaire.")
  .max(COMMENTAIRE_MAX, "Le commentaire dépasse 5 000 caractères.");

export const SchemaListeIdentifiants = z
  .array(identifiant)
  .min(1, "Choisis au moins une publication.")
  .max(200, "Trop de publications sont choisies en une fois.");

/** Lien vers la publication en ligne (publication manuelle). */
export const SchemaUrlPublique = z
  .string()
  .trim()
  .max(2000, "L'adresse est trop longue.")
  .refine((v) => {
    if (v === "") return true;
    try {
      const url = new URL(v);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  }, "L'adresse de la publication doit commencer par https://.")
  .transform((v) => (v === "" ? null : v))
  .nullable();

/** Saisie attendue (avant validation) et données validées. */
export type SaisieCible = z.input<typeof SchemaCible>;
export type DonneesCible = z.output<typeof SchemaCible>;
export type SaisieCreationPublication = z.input<typeof SchemaCreationPublication>;
export type DonneesCreationPublication = z.output<typeof SchemaCreationPublication>;
export type SaisieModificationPublication = z.input<typeof SchemaModificationPublication>;
export type DonneesModificationPublication = z.output<typeof SchemaModificationPublication>;
export type SaisieDuplication = z.input<typeof SchemaDuplication>;

const MESSAGE_GENERIQUE = "Les informations envoyées ne sont pas valides. Recharge la page et réessaie.";

/**
 * Message affichable pour une saisie refusée : le premier message écrit dans
 * les schémas ci-dessus, sinon une phrase générique (jamais de message
 * technique de la bibliothèque).
 */
export function messageDeValidation(erreur: z.ZodError): string {
  // Les messages par défaut de zod sont en anglais : on ne garde que les nôtres.
  const parDefaut = /^(Invalid|Too (big|small)|Unrecognized|Expected|Required)\b/;
  for (const probleme of erreur.issues) {
    if (probleme.message && !parDefaut.test(probleme.message)) return probleme.message;
  }
  return MESSAGE_GENERIQUE;
}
