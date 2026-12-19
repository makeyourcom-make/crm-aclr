/**
 * Schémas de validation (zod) des saisies du module « Clients » : fiche d'un
 * client, canal, lien de partage. Ils contrôlent la forme ; les règles qui
 * demandent la base (nom déjà pris, canal utilisé…) sont dans index.ts.
 *
 * Fichier pur : utilisable dans le navigateur.
 */
import type { Fournisseur, Reseau } from "@myc/planner-prisma";
import { z } from "zod";

import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { lireHex } from "@planner/lib/couleurs";
import { estFuseauValide } from "@planner/lib/dates";
import {
  aPageOuProfil,
  DUREE_LIEN_MAX_JOURS,
  FOURNISSEURS_CANAL,
  normaliserAdresseWeb,
  SOUS_TYPES_LINKEDIN,
  type SousTypeLinkedin,
} from "@planner/lib/marques/regles";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";

export const NOM_CLIENT_MAX = 80;
export const GROUPE_MAX = 60;
export const NOTES_MAX = 5_000;
export const LIBELLE_CANAL_MAX = 80;
export const LIBELLE_LIEN_MAX = 80;
export const ADRESSE_MAX = 300;

/** Texte facultatif : null, absent ou vide sont ramenés à null. */
function texteOuNul(max: number, message: string) {
  return z
    .string({ error: message })
    .max(max, message)
    .nullable()
    .transform((v) => {
      const propre = (v ?? "").replace(/\s+/g, " ").trim();
      return propre === "" ? null : propre;
    });
}

/** Notes : comme `texteOuNul`, mais les retours à la ligne sont gardés. */
function notesOuNul(max: number, message: string) {
  return z
    .string({ error: message })
    .max(max, message)
    .nullable()
    .transform((v) => {
      const propre = (v ?? "").trim();
      return propre === "" ? null : propre;
    });
}

const MESSAGE_ADRESSE = "Cette adresse web n'est pas valable. Exemple : https://monsite.ch";

/** Adresse web facultative ; « monsite.ch » est complétée en « https://monsite.ch ». */
const adresseOuNulle = z
  .string({ error: MESSAGE_ADRESSE })
  .max(ADRESSE_MAX, "Cette adresse web est trop longue.")
  .nullable()
  .transform((v, ctx) => {
    const adresse = normaliserAdresseWeb(v);
    if (adresse === undefined) {
      ctx.addIssue({ code: "custom", message: MESSAGE_ADRESSE });
      return z.NEVER;
    }
    return adresse;
  });

const nom = z
  .string({ error: "Donne un nom à ce client." })
  .transform((v) => v.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Donne un nom à ce client.")
      .max(NOM_CLIENT_MAX, `Le nom du client dépasse ${NOM_CLIENT_MAX} caractères.`),
  );

const fuseau = z
  .string({ error: "Choisis un fuseau horaire." })
  .trim()
  .refine(estFuseauValide, "Ce fuseau horaire n'est pas reconnu. Choisis-en un dans la liste.");

const couleur = z
  .string({ error: "Choisis une couleur." })
  .trim()
  .refine((v) => lireHex(v) !== null, "Cette couleur n'est pas valable. Choisis-en une dans la liste.");

const champsMarque = {
  nom,
  groupe: texteOuNul(GROUPE_MAX, `Le nom du groupe dépasse ${GROUPE_MAX} caractères.`),
  fuseau,
  couleur,
  siteWeb: adresseOuNulle,
  validationRequise: z.boolean({ error: "Indique si le client doit valider les publications." }),
  validationTaciteHeures: z
    .number()
    .int()
    .refine((n) => [24, 48, 72].includes(n), "Délai sans réponse : 24, 48 ou 72 heures.")
    .nullable(),
  notes: notesOuNul(NOTES_MAX, "Les notes dépassent 5 000 caractères."),
};

/** Création : seul le nom est obligatoire. La couleur absente est choisie dans la palette. */
export const SchemaCreationMarque = z.object({
  nom: champsMarque.nom,
  groupe: champsMarque.groupe.default(null),
  fuseau: champsMarque.fuseau.default(FUSEAU_PAR_DEFAUT),
  couleur: champsMarque.couleur.optional(),
  siteWeb: champsMarque.siteWeb.default(null),
  validationRequise: champsMarque.validationRequise.default(false),
  notes: champsMarque.notes.default(null),
});

/** Modification : un champ absent n'est pas touché. */
export const SchemaModificationMarque = z.object({
  nom: champsMarque.nom.optional(),
  groupe: champsMarque.groupe.optional(),
  fuseau: champsMarque.fuseau.optional(),
  couleur: champsMarque.couleur.optional(),
  siteWeb: champsMarque.siteWeb.optional(),
  validationRequise: champsMarque.validationRequise.optional(),
  validationTaciteHeures: champsMarque.validationTaciteHeures.optional(),
  notes: champsMarque.notes.optional(),
});

export type SaisieCreationMarque = z.input<typeof SchemaCreationMarque>;
export type DonneesCreationMarque = z.output<typeof SchemaCreationMarque>;
export type SaisieModificationMarque = z.input<typeof SchemaModificationMarque>;
export type DonneesModificationMarque = z.output<typeof SchemaModificationMarque>;

// ───────────────────────── Canaux ─────────────────────────

const libelleCanal = z
  .string({ error: "Donne un nom à ce canal." })
  .transform((v) => v.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Donne un nom à ce canal.")
      .max(LIBELLE_CANAL_MAX, `Le nom du canal dépasse ${LIBELLE_CANAL_MAX} caractères.`),
  );

const champsCanal = {
  libelle: libelleCanal,
  sousType: z.string().trim().max(40).nullable(),
  urlPublique: adresseOuNulle,
  fournisseur: z.enum(FOURNISSEURS_CANAL, { error: "Cette façon de publier n'existe pas." }),
  metricoolBlogId: z
    .string({ error: "Le numéro de marque Metricool n'est pas valable." })
    .max(40, "Le numéro de marque Metricool est trop long.")
    .nullable()
    .transform((v) => {
      const propre = (v ?? "").replace(/\s+/g, "");
      return propre === "" ? null : propre;
    }),
};

export const SchemaCreationCanal = z.object({
  reseau: z.enum(LISTE_RESEAUX as readonly [Reseau, ...Reseau[]], {
    error: "Choisis un réseau.",
  }),
  libelle: champsCanal.libelle,
  sousType: champsCanal.sousType.optional(),
  urlPublique: champsCanal.urlPublique.default(null),
  /** Absent : publication à la main pour un site, sinon par Metricool si un numéro est donné. */
  fournisseur: champsCanal.fournisseur.optional(),
  metricoolBlogId: champsCanal.metricoolBlogId.default(null),
});

/** Modification : un champ absent n'est pas touché. Le réseau ne se change pas. */
export const SchemaModificationCanal = z.object({
  libelle: champsCanal.libelle.optional(),
  sousType: champsCanal.sousType.optional(),
  urlPublique: champsCanal.urlPublique.optional(),
  fournisseur: champsCanal.fournisseur.optional(),
  metricoolBlogId: champsCanal.metricoolBlogId.optional(),
  /** Essai à blanc sur ce canal seul (canal publié par une fenêtre). */
  aBlanc: z.boolean().optional(),
});

export type SaisieCreationCanal = z.input<typeof SchemaCreationCanal>;
export type SaisieModificationCanal = z.input<typeof SchemaModificationCanal>;

export interface ReglagesCanal {
  fournisseur: Fournisseur;
  metricoolBlogId: string | null;
  sousType: string | null;
}

export type ResultatReglagesCanal =
  | { ok: true; reglages: ReglagesCanal }
  | { ok: false; erreur: string };

/**
 * Règles d'un canal, une fois la forme validée (fonction pure) :
 *  - un site web se publie à la main, ou par son blog une fois le blog réglé ;
 *  - Metricool exige le numéro de la marque Metricool, en chiffres ;
 *  - hors Metricool, ce numéro n'est pas gardé ;
 *  - LinkedIn et Facebook : page ou profil personnel (page par défaut) ;
 *    pour les autres réseaux, le sous-type reçu est gardé tel quel.
 */
export function reglerCanal(
  reseau: Reseau,
  voulu: { fournisseur: Fournisseur; metricoolBlogId: string | null; sousType: string | null },
): ResultatReglagesCanal {
  if (reseau === "SITE_WEB" && voulu.fournisseur !== "MANUEL" && voulu.fournisseur !== "SITE") {
    return {
      ok: false,
      erreur: "Un site web se publie à la main, ou par son blog : choisis « À la main, avec un rappel ».",
    };
  }
  if (reseau !== "SITE_WEB" && voulu.fournisseur === "SITE") {
    return { ok: false, erreur: "Seul un site web peut publier par un blog." };
  }

  let metricoolBlogId: string | null = null;
  if (voulu.fournisseur === "METRICOOL") {
    if (!voulu.metricoolBlogId) {
      return {
        ok: false,
        erreur:
          "Pour publier par Metricool, indique le numéro de la marque dans Metricool (il se lit dans l'adresse de Metricool, après « blogId= »).",
      };
    }
    if (!/^\d{1,20}$/.test(voulu.metricoolBlogId)) {
      return {
        ok: false,
        erreur: "Le numéro de marque Metricool ne contient que des chiffres.",
      };
    }
    metricoolBlogId = voulu.metricoolBlogId;
  }

  let sousType: string | null = voulu.sousType || null;
  if (aPageOuProfil(reseau)) {
    const choisi = (sousType ?? "PAGE").toUpperCase();
    if (!(SOUS_TYPES_LINKEDIN as readonly string[]).includes(choisi)) {
      return {
        ok: false,
        erreur:
          reseau === "FACEBOOK"
            ? "Pour Facebook, indique s'il s'agit d'une page ou d'un profil personnel."
            : "Pour LinkedIn, indique s'il s'agit d'une page d'entreprise ou d'un profil personnel.",
      };
    }
    sousType = choisi as SousTypeLinkedin;
  }

  return { ok: true, reglages: { fournisseur: voulu.fournisseur, metricoolBlogId, sousType } };
}

// ───────────────────────── Liens de partage ─────────────────────────

export const SchemaCreationLien = z.object({
  libelle: z
    .string({ error: "Donne un nom à ce lien (par exemple le nom de la personne qui le recevra)." })
    .transform((v) => v.replace(/\s+/g, " ").trim())
    .pipe(
      z
        .string()
        .min(1, "Donne un nom à ce lien (par exemple le nom de la personne qui le recevra).")
        .max(LIBELLE_LIEN_MAX, `Le nom du lien dépasse ${LIBELLE_LIEN_MAX} caractères.`),
    ),
  droit: z.enum(["VALIDATION", "LECTURE"], { error: "Choisis ce que ce lien permet." }).default("VALIDATION"),
  /** Durée de validité en jours ; null ou absent = sans limite. */
  expireDansJours: z
    .number({ error: "La durée de validité n'est pas valable." })
    .int("La durée de validité n'est pas valable.")
    .min(1, "La durée de validité est d'au moins un jour.")
    .max(DUREE_LIEN_MAX_JOURS, "La durée de validité ne peut pas dépasser deux ans.")
    .nullable()
    .default(null),
});

export type SaisieCreationLien = z.input<typeof SchemaCreationLien>;
