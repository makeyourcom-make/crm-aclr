/**
 * Réglages choisis à l'écran par l'administrateur (table `Reglage`).
 *
 *   modePublicationActif()   mode de publication en vigueur
 *   modeEmailActif()         mode d'envoi des e-mails en vigueur
 *   etatReglages()           les deux modes, d'où ils viennent, et ce qui empêche l'envoi réel des e-mails
 *   changerModePublication(acteur, mode)
 *   changerModeEmail(acteur, mode)
 *
 * Règle : une valeur choisie à l'écran l'emporte sur le fichier de configuration
 * du serveur (MODE_PUBLICATION, EMAIL_MODE) ; sans choix à l'écran, c'est le
 * fichier qui vaut. Si la base ne répond pas, on retombe sur le fichier.
 *
 * Les clés secrètes (RESEND_API_KEY…) ne passent jamais par ici : elles restent
 * dans le fichier du serveur, saisies par la personne qui l'administre.
 *
 * Tests : les tests partagent la base locale. Pour qu'un réglage de tous les
 * jours ne change pas leur comportement, la table est ignorée sous Vitest, sauf
 * si le test pose REGLAGES_EN_TEST=1.
 */
import { cache } from "react";

import { audit } from "@planner/lib/audit";
import { lireModeEmail, modeEmail, modePublication, type ModeEmailActif } from "@planner/lib/config";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { lireModePublication, type ModePublication } from "@planner/lib/mode";
import { estAdmin, type Acteur } from "@planner/lib/permissions";

export const CLE_MODE_PUBLICATION = "mode_publication";
export const CLE_MODE_EMAIL = "mode_email";

export type OrigineReglage = "ecran" | "fichier";

function tableIgnoree(): boolean {
  return Boolean(process.env.VITEST) && process.env.PLANNER_REGLAGES_EN_TEST !== "1";
}

async function lireValeur(cle: string): Promise<string | null> {
  if (tableIgnoree()) return null;
  try {
    const ligne = await prisma.reglage.findUnique({ where: { cle }, select: { valeur: true } });
    return ligne?.valeur ?? null;
  } catch (erreur) {
    console.error(`[reglages] lecture de « ${cle} » impossible, valeur du fichier gardée :`, erreur);
    return null;
  }
}

/** Une lecture par rendu de page au plus (le bandeau et la page lisent le même mode). */
const valeurDuRendu = cache(lireValeur);

/** Mode de publication en vigueur : celui choisi à l'écran, sinon celui du fichier. */
export async function modePublicationActif(): Promise<ModePublication> {
  const choisi = await lireValeur(CLE_MODE_PUBLICATION);
  return choisi === null ? modePublication() : lireModePublication(choisi);
}

/** Comme `modePublicationActif`, pour les écrans : une seule lecture par rendu. */
export async function modePublicationAffiche(): Promise<ModePublication> {
  const choisi = await valeurDuRendu(CLE_MODE_PUBLICATION);
  return choisi === null ? modePublication() : lireModePublication(choisi);
}

/** Mode d'envoi des e-mails en vigueur : celui choisi à l'écran, sinon celui du fichier. */
export async function modeEmailActif(): Promise<ModeEmailActif> {
  const choisi = await lireValeur(CLE_MODE_EMAIL);
  return choisi === null ? modeEmail() : lireModeEmail(choisi);
}

/** Vrai si la clé du service d'envoi est renseignée sur le serveur (sa valeur n'est jamais lue ici). */
export function cleEmailPresente(): boolean {
  return (process.env.PLANNER_RESEND_API_KEY ?? "").trim() !== "";
}

export interface EtatReglages {
  /** `programmees` : publications programmées sur un canal publié par une fenêtre (hors essai à blanc) : elles partent pour de vrai en mode réel. */
  publication: { mode: ModePublication; origine: OrigineReglage; programmees: number };
  emails: { mode: ModeEmailActif; origine: OrigineReglage; clePresente: boolean };
}

function exigerAdministrateur(acteur: Acteur) {
  if (!estAdmin(acteur)) throw new ErreurAcces("interdit", "Ce réglage est réservé à l'administrateur.");
  return acteur;
}

export async function etatReglages(acteur: Acteur): Promise<EtatReglages> {
  exigerAdministrateur(acteur);
  const [publication, emails, programmees] = await Promise.all([
    lireValeur(CLE_MODE_PUBLICATION),
    lireValeur(CLE_MODE_EMAIL),
    // Seules comptent celles qui sortiraient vraiment : un canal publié par une fenêtre, hors essai à blanc.
    prisma.publication.count({
      where: { statut: "PROGRAMME", cibles: { some: { canal: { fournisseur: { in: ["NAVIGATEUR", "YOUTUBE", "META"] }, aBlanc: false } } } },
    }),
  ]);
  return {
    publication: {
      mode: publication === null ? modePublication() : lireModePublication(publication),
      origine: publication === null ? "fichier" : "ecran",
      programmees,
    },
    emails: {
      mode: emails === null ? modeEmail() : lireModeEmail(emails),
      origine: emails === null ? "fichier" : "ecran",
      clePresente: cleEmailPresente(),
    },
  };
}

async function enregistrer(acteur: Acteur, cle: string, valeur: string, avant: string) {
  const admin = exigerAdministrateur(acteur);
  const userId = admin.type === "utilisateur" ? admin.id : null;
  await prisma.reglage.upsert({
    where: { cle },
    create: { cle, valeur, majParId: userId },
    update: { valeur, majParId: userId },
  });
  await audit("reglage.change", {
    userId: userId ?? undefined,
    entite: "Reglage",
    entiteId: cle,
    metadata: { avant, apres: valeur },
  });
}

const MODES_PUBLICATION: readonly ModePublication[] = ["simulation", "brouillon", "reel"];

/** Change le mode de publication. Prend effet au prochain passage du moteur. */
export async function changerModePublication(acteur: Acteur, mode: ModePublication): Promise<ModePublication> {
  exigerAdministrateur(acteur);
  if (!MODES_PUBLICATION.includes(mode)) throw new ErreurMetier("Ce mode de publication n'existe pas.");
  const avant = await modePublicationActif();
  await enregistrer(acteur, CLE_MODE_PUBLICATION, mode, avant);
  return mode;
}

/** Change le mode d'envoi des e-mails. L'envoi réel exige la clé du service d'envoi sur le serveur. */
export async function changerModeEmail(acteur: Acteur, mode: ModeEmailActif): Promise<ModeEmailActif> {
  exigerAdministrateur(acteur);
  if (mode !== "essai" && mode !== "reel") throw new ErreurMetier("Ce mode d'envoi n'existe pas.");
  if (mode === "reel" && !cleEmailPresente()) {
    throw new ErreurMetier(
      "L'envoi réel n'est pas possible pour l'instant : la clé du service d'envoi (RESEND_API_KEY) n'est pas renseignée sur le serveur.",
    );
  }
  const avant = await modeEmailActif();
  await enregistrer(acteur, CLE_MODE_EMAIL, mode, avant);
  return mode;
}
