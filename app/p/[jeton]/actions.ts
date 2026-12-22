"use server";

/**
 * Actions du lien de validation sans compte.
 *
 * Aucune session ici : chaque action reçoit le jeton de l'adresse EN ARGUMENT
 * et retrouve l'acteur avec `acteurDepuisLien`, à chaque appel. Un lien
 * révoqué ou expiré cesse donc de fonctionner tout de suite, même sur une page
 * restée ouverte. Le nom du relecteur vient du cookie limité à /p : il signe
 * les approbations et les commentaires, il n'ouvre aucun droit.
 */
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

import {
  gesteApprouver,
  gesteCommenter,
  gesteDemanderModification,
  gestePreparerExemple,
  gesteToutApprouver,
} from "@planner/components/validation/gestes";
import {
  CHEMIN_COOKIE_RELECTEUR,
  COOKIE_RELECTEUR,
  DUREE_COOKIE_RELECTEUR,
  erreurNomRelecteur,
  lireNomRelecteur,
} from "@planner/components/validation/relecteur";
import type {
  ResultatCommentaire,
  ResultatToutApprouver,
  ResultatValidation,
} from "@planner/components/validation/types";
import { acteurDepuisLien } from "@planner/lib/auth/liens";
import { NOM_AGENCE } from "@planner/lib/constants";
import type { ResultatAction } from "@planner/lib/erreurs";
import type { EnvoiExemple } from "@planner/lib/exemples";
import type { Acteur } from "@planner/lib/permissions";

type Refus = { ok: false; erreur: string };

const LIEN_INVALIDE = `Ce lien n'est plus valable. Demandez un nouveau lien à votre contact chez ${NOM_AGENCE}.`;

function estRefus(valeur: Acteur | Refus): valeur is Refus {
  return "ok" in valeur;
}

/** L'acteur du lien, signé du nom donné par la personne, ou le message à afficher. */
async function acteurDuLien(jeton: unknown): Promise<Acteur | Refus> {
  const acteur = typeof jeton === "string" ? await acteurDepuisLien(jeton) : null;
  if (!acteur) return { ok: false, erreur: LIEN_INVALIDE };

  const nom = lireNomRelecteur((await cookies()).get(COOKIE_RELECTEUR)?.value);
  if (!nom) {
    return {
      ok: false,
      erreur: "Indiquez d'abord votre nom : rechargez la page, il vous sera demandé.",
    };
  }
  return {
    type: "lien",
    lienId: acteur.lienId,
    marqueId: acteur.marqueId,
    droit: acteur.droit,
    nom,
  };
}

export async function approuverParLien(jeton: string, saisie: unknown): Promise<ResultatValidation> {
  const acteur = await acteurDuLien(jeton);
  if (estRefus(acteur)) return acteur;
  return gesteApprouver(acteur, saisie);
}

export async function demanderModificationParLien(
  jeton: string,
  saisie: unknown,
): Promise<ResultatValidation> {
  const acteur = await acteurDuLien(jeton);
  if (estRefus(acteur)) return acteur;
  return gesteDemanderModification(acteur, saisie);
}

export async function commenterParLien(jeton: string, saisie: unknown): Promise<ResultatCommentaire> {
  const acteur = await acteurDuLien(jeton);
  if (estRefus(acteur)) return acteur;
  return gesteCommenter(acteur, saisie);
}

export async function preparerExempleParLien(jeton: string, saisie: unknown): Promise<ResultatAction<EnvoiExemple>> {
  const acteur = await acteurDuLien(jeton);
  if (estRefus(acteur)) return acteur;
  return gestePreparerExemple(acteur, saisie);
}

export async function toutApprouverParLien(
  jeton: string,
  saisie: unknown,
): Promise<ResultatToutApprouver> {
  const acteur = await acteurDuLien(jeton);
  if (estRefus(acteur)) return acteur;
  return gesteToutApprouver(acteur, saisie);
}

export interface EtatNom {
  erreur?: string;
  /** Nom saisi, remis dans le champ après une erreur. */
  nom?: string;
}

/** Enregistre le nom du relecteur (demandé une seule fois). */
export async function enregistrerNom(
  jeton: string,
  _etat: EtatNom | undefined,
  formulaire: FormData,
): Promise<EtatNom> {
  const saisi = formulaire.get("nom");
  const brut = typeof saisi === "string" ? saisi : "";

  const acteur = typeof jeton === "string" ? await acteurDepuisLien(jeton) : null;
  if (!acteur) return { erreur: LIEN_INVALIDE, nom: brut };

  const nom = lireNomRelecteur(brut);
  if (!nom) return { erreur: erreurNomRelecteur(brut) ?? "Indiquez votre nom.", nom: brut };

  (await cookies()).set(COOKIE_RELECTEUR, nom, {
    path: CHEMIN_COOKIE_RELECTEUR,
    maxAge: DUREE_COOKIE_RELECTEUR,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  revalidatePath("/p/[jeton]", "page");
  return {};
}

/** Oublie le nom enregistré : la page le redemande. */
export async function changerNom(): Promise<void> {
  (await cookies()).set(COOKIE_RELECTEUR, "", {
    path: CHEMIN_COOKIE_RELECTEUR,
    maxAge: 0,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  revalidatePath("/p/[jeton]", "page");
}
