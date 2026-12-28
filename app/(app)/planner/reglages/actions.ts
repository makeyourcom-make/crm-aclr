"use server";

/**
 * Actions des réglages. Fines enveloppes : forme de la saisie, acteur, appel à
 * lib/pilotage (qui revérifie que l'acteur est l'administrateur), revalidation,
 * traduction des erreurs. Aucune règle métier ici.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  creerCleConnecteur,
  revoquerCleConnecteur,
  type EtatCleConnecteur,
} from "@planner/lib/connecteur/cle";
import { rangerJeton } from "@planner/lib/creation/reveil";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { formatDateHeure } from "@planner/lib/format";
import { estAdmin } from "@planner/lib/permissions";
import { lancerPassageManuel } from "@planner/lib/pilotage/moteur";
import { emailPourApercu } from "@planner/lib/pilotage/reglages";
import { changerModeEmail, changerModePublication } from "@planner/lib/reglages";
import type { LienEmail, LigneEmail } from "@planner/lib/pilotage/types";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const RESERVE_ADMIN = "Cette action est réservée à l'administrateur.";

export type EtatLancementMoteur = ResultatAction<{ phrase: string; avecEchecs: boolean }> | null;

/** Bouton « Lancer le moteur maintenant ». */
export async function lancerMoteur(
  _etatPrecedent: EtatLancementMoteur,
  _formulaire: FormData,
): Promise<EtatLancementMoteur> {
  void _etatPrecedent;
  void _formulaire;
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (!estAdmin(acteur)) return { ok: false, erreur: RESERVE_ADMIN };

  try {
    const resultat = await lancerPassageManuel(acteur);
    revalidatePath("/planner/reglages");
    revalidatePath("/planner");
    return resultat;
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[lancerMoteur]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

const SaisieApercu = z.object({ id: z.string().trim().min(1).max(80) });

export interface ApercuPourEcran {
  sujet: string;
  destinataire: string;
  /** Date déjà mise en forme (heure de Zurich). */
  quand: string;
  issue: LigneEmail["issue"];
  erreur: string | null;
  html: string;
  liens: LienEmail[];
}

/** Contenu d'un e-mail du journal, pour la fenêtre d'aperçu. */
export async function chargerApercuEmail(
  saisie: unknown,
): Promise<ResultatAction<{ apercu: ApercuPourEcran }>> {
  const lu = SaisieApercu.safeParse(saisie);
  if (!lu.success) {
    return { ok: false, erreur: "Ce message est introuvable. Recharge la page." };
  }
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (!estAdmin(acteur)) return { ok: false, erreur: RESERVE_ADMIN };

  try {
    const email = await emailPourApercu(acteur, lu.data.id);
    if (!email) {
      return { ok: false, erreur: "Ce message n'est plus dans le journal. Recharge la page." };
    }
    return {
      ok: true,
      apercu: {
        sujet: email.sujet,
        destinataire: email.destinataire,
        quand: formatDateHeure(email.quand),
        issue: email.issue,
        erreur: email.erreur,
        html: email.html,
        liens: email.liens,
      },
    };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[chargerApercuEmail]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

// ───────────────────────── Modes (publication, e-mails) ─────────────────────────

export type EtatChangementMode = ResultatAction<{ message: string }> | null;

const SaisieModePublication = z.object({
  mode: z.enum(["simulation", "brouillon", "reel"]),
  compris: z.string().optional(),
});

const MESSAGE_MODE: Record<"simulation" | "brouillon" | "reel", string> = {
  simulation: "Mode simulation enregistré : plus rien ne sort sur les réseaux.",
  brouillon: "Mode essai à blanc enregistré : tout sera rempli dans les fenêtres, sans être publié.",
  reel: "Mode réel enregistré : les publications programmées partiront pour de vrai, à leur heure.",
};

/** Formulaire « Changer le mode de publication ». */
export async function enregistrerModePublication(
  _etatPrecedent: EtatChangementMode,
  formulaire: FormData,
): Promise<EtatChangementMode> {
  void _etatPrecedent;
  const lu = SaisieModePublication.safeParse({
    mode: formulaire.get("mode"),
    compris: formulaire.get("compris") ?? undefined,
  });
  if (!lu.success) return { ok: false, erreur: "Choisis un des trois modes." };
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (!estAdmin(acteur)) return { ok: false, erreur: RESERVE_ADMIN };
  if (lu.data.mode === "reel" && lu.data.compris !== "oui") {
    return {
      ok: false,
      erreur: "Pour passer en mode réel, coche d'abord la case qui confirme que les publications partiront pour de vrai.",
    };
  }

  try {
    await changerModePublication(acteur, lu.data.mode);
    revalidatePath("/planner", "layout");
    return { ok: true, message: MESSAGE_MODE[lu.data.mode] };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[enregistrerModePublication]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

const SaisieModeEmail = z.object({ mode: z.enum(["essai", "reel"]) });

/** Formulaire « Changer l'envoi des e-mails ». */
export async function enregistrerModeEmail(
  _etatPrecedent: EtatChangementMode,
  formulaire: FormData,
): Promise<EtatChangementMode> {
  void _etatPrecedent;
  const lu = SaisieModeEmail.safeParse({ mode: formulaire.get("mode") });
  if (!lu.success) return { ok: false, erreur: "Choisis « essai » ou « envoi réel »." };
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (!estAdmin(acteur)) return { ok: false, erreur: RESERVE_ADMIN };

  try {
    await changerModeEmail(acteur, lu.data.mode);
    revalidatePath("/planner", "layout");
    return {
      ok: true,
      message:
        lu.data.mode === "reel"
          ? "Envoi réel enregistré : les prochains e-mails partiront vers les clients et l'équipe."
          : "Mode essai enregistré : plus aucun e-mail ne part, tout s'écrit dans le journal.",
    };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[enregistrerModeEmail]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

// ───────────────────────── Connecteur Claude ─────────────────────────

/** `valeur` : la clé elle-même, rendue une seule fois, juste après sa création. */
export type EtatCleCreee = ResultatAction<{ valeur: string; etat: EtatCleConnecteur }> | null;

/** Bouton « Créer la clé » (ou « Remplacer la clé ») du connecteur Claude. */
export async function creerCle(_etatPrecedent: EtatCleCreee, _formulaire: FormData): Promise<EtatCleCreee> {
  void _etatPrecedent;
  void _formulaire;
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (!estAdmin(acteur)) return { ok: false, erreur: RESERVE_ADMIN };

  try {
    const cree = await creerCleConnecteur(acteur);
    revalidatePath("/planner/reglages");
    return { ok: true, ...cree };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[creerCle]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export type EtatCleSupprimee = ResultatAction<{ message: string }> | null;

/** Bouton « Supprimer la clé » : Claude n'entre plus dans le Planner. */
export async function supprimerCle(
  _etatPrecedent: EtatCleSupprimee,
  _formulaire: FormData,
): Promise<EtatCleSupprimee> {
  void _etatPrecedent;
  void _formulaire;
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  if (!estAdmin(acteur)) return { ok: false, erreur: RESERVE_ADMIN };

  try {
    const supprimee = await revoquerCleConnecteur(acteur);
    revalidatePath("/planner/reglages");
    return {
      ok: true,
      message: supprimee
        ? "Clé supprimée : Claude n'a plus accès au Planner."
        : "Il n'y avait pas de clé à supprimer.",
    };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[supprimerCle]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

/** « Créer avec Claude » (section 94) : le code d'accès de l'agent, essayé avant d'être gardé. */
export async function enregistrerCodeCreation(saisie: { code: string }): Promise<ResultatAction<object>> {
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    await rangerJeton(acteur, typeof saisie?.code === "string" ? saisie.code : "");
    revalidatePath("/planner/reglages");
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[creation] code d'accès");
    return { ok: false, erreur: messageErreur(erreur) };
  }
}
