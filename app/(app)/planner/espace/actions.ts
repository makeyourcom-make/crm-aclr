"use server";

/**
 * Actions de l'espace client : approuver, demander une modification,
 * commenter. Fines enveloppes : la personne est relue dans la session à chaque
 * appel, puis le geste commun (components/validation/gestes.ts) appelle le
 * workflow, qui revérifie l'accès à la publication et le droit de valider.
 */
import {
  gesteApprouver,
  gesteCommenter,
  gesteDemanderModification,
  gestePreparerExemple,
  gesteToutApprouver,
  refusSiEquipe,
} from "@planner/components/validation/gestes";
import type {
  ResultatCommentaire,
  ResultatToutApprouver,
  ResultatValidation,
} from "@planner/components/validation/types";
import type { ResultatAction } from "@planner/lib/erreurs";
import type { EnvoiExemple } from "@planner/lib/exemples";
import type { Acteur } from "@planner/lib/permissions";
import { acteurCourant, apercuCourant, messageSansSession } from "@planner/lib/session";

type Refus = { ok: false; erreur: string };

/** La personne connectée, ou le message à lui afficher. */
async function acteurDeLEspace(): Promise<Acteur | Refus> {
  const acteur = await acteurCourant();
  if (!acteur) {
    // Aperçu « Voir comme » : lecture seule, et c'est l'administrateur qui lit la phrase.
    if (await apercuCourant()) return { ok: false, erreur: await messageSansSession() };
    return {
      ok: false,
      erreur:
        "Votre session a expiré. Rouvrez le lien de connexion reçu par e-mail, puis réessayez.",
    };
  }
  return refusSiEquipe(acteur) ?? acteur;
}

function estRefus(valeur: Acteur | Refus): valeur is Refus {
  return "ok" in valeur;
}

export async function approuverPublication(saisie: unknown): Promise<ResultatValidation> {
  const acteur = await acteurDeLEspace();
  if (estRefus(acteur)) return acteur;
  return gesteApprouver(acteur, saisie);
}

export async function demanderModificationPublication(saisie: unknown): Promise<ResultatValidation> {
  const acteur = await acteurDeLEspace();
  if (estRefus(acteur)) return acteur;
  return gesteDemanderModification(acteur, saisie);
}

export async function commenterPublication(saisie: unknown): Promise<ResultatCommentaire> {
  const acteur = await acteurDeLEspace();
  if (estRefus(acteur)) return acteur;
  return gesteCommenter(acteur, saisie);
}

export async function preparerExemplePublication(saisie: unknown): Promise<ResultatAction<EnvoiExemple>> {
  const acteur = await acteurDeLEspace();
  if (estRefus(acteur)) return acteur;
  return gestePreparerExemple(acteur, saisie);
}

export async function toutApprouver(saisie: unknown): Promise<ResultatToutApprouver> {
  const acteur = await acteurDeLEspace();
  if (estRefus(acteur)) return acteur;
  return gesteToutApprouver(acteur, saisie);
}
