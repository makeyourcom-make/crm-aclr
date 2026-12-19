/**
 * Le moteur de publication vu par le tableau de bord et les réglages.
 *
 * Les fonctions de `@/lib/moteur` peuvent renvoyer des listes vides ou lever
 * une erreur tant que le moteur n'est pas branché (ou si la base ne répond
 * pas) : ici, chaque lecture est protégée et renvoie « pas lu » au lieu de
 * faire tomber la page.
 *
 *   lireEtatMoteur()                    équipe (ligne du tableau de bord)
 *   lireEtatDesMoteurs(acteur)          administrateur (réglages)
 *   lancerPassageManuel(acteur, deps)   administrateur (bouton « Lancer le moteur maintenant »)
 */
import { audit } from "@planner/lib/audit";
import type { ResultatAction } from "@planner/lib/erreurs";
import {
  derniersPassages,
  etatFournisseurs,
  etatMoteur,
  executerPassage,
  type EtatMoteur,
  type OptionsPassage,
  type ResumePassage,
} from "@planner/lib/moteur";
import { exigerAdministrateur } from "@planner/lib/pilotage/acces";
import { resumePassageEnMots } from "@planner/lib/pilotage/textes";
import type { EtatDesMoteurs, Lecture, LectureMoteur } from "@planner/lib/pilotage/types";
import type { Acteur } from "@planner/lib/permissions";

export const PASSAGES_AFFICHES = 10;

async function lire<T>(lecture: () => Promise<T>): Promise<Lecture<T>> {
  try {
    return { ok: true, valeur: await lecture() };
  } catch {
    return { ok: false };
  }
}

/** Le moteur tourne-t-il ? Ne lève jamais d'erreur. */
export async function lireEtatMoteur(
  maintenant: Date = new Date(),
  lecture: (maintenant: Date) => Promise<EtatMoteur> = etatMoteur,
): Promise<LectureMoteur> {
  try {
    return { lu: true, etat: await lecture(maintenant) };
  } catch {
    return { lu: false };
  }
}

/** État des moteurs et derniers passages, pour les réglages. Réservé à l'administrateur. */
export async function lireEtatDesMoteurs(
  acteur: Acteur,
  maintenant: Date = new Date(),
): Promise<EtatDesMoteurs> {
  exigerAdministrateur(acteur);
  const [fournisseurs, passages, moteur] = await Promise.all([
    lire(() => etatFournisseurs()),
    lire(() => derniersPassages(PASSAGES_AFFICHES)),
    lire(() => etatMoteur(maintenant)),
  ]);
  return { fournisseurs, passages, moteur };
}

export interface DependancesPassage {
  /** Remplace le moteur (tests). */
  executer?: (options: OptionsPassage) => Promise<ResumePassage>;
}

export const ECHEC_PASSAGE =
  "Le moteur n'a pas pu tourner. Rien n'a été envoyé par ce bouton ; réessaie dans une minute. Si cela continue, le moteur automatique est peut-être arrêté lui aussi : préviens la personne qui s'occupe de l'hébergement.";

/**
 * Lance un passage du moteur à la demande de l'administrateur et le raconte en
 * phrases. Lève `ErreurAcces` si l'acteur n'est pas l'administrateur ; une
 * panne du moteur donne `{ ok: false, erreur }`, jamais un détail technique.
 */
export async function lancerPassageManuel(
  acteur: Acteur,
  dependances: DependancesPassage = {},
): Promise<ResultatAction<{ phrase: string; avecEchecs: boolean }>> {
  exigerAdministrateur(acteur);
  const executer = dependances.executer ?? executerPassage;

  let resume: ResumePassage;
  try {
    resume = await executer({ source: "manuel" });
  } catch (erreur) {
    console.error("[lancerPassageManuel]", erreur instanceof Error ? erreur.message : erreur);
    await audit("moteur.passage_manuel", { userId: acteur.id, metadata: { reussi: false } });
    return { ok: false, erreur: ECHEC_PASSAGE };
  }

  await audit("moteur.passage_manuel", {
    userId: acteur.id,
    metadata: {
      reussi: true,
      ciblesPrises: resume.ciblesPrises,
      publiees: resume.publiees,
      erreurs: resume.erreurs,
    },
  });
  return { ok: true, phrase: resumePassageEnMots(resume), avecEchecs: resume.erreurs > 0 };
}
