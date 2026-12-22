"use server";

/** Agent d'un client (contrat, section 44) : marche, arrêt et décisions de l'équipe. */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { accepterPropositionAgent, activerAgent, activerAutonomie, activerStories, annulerRetouche, demanderRetouche, refuserPropositionAgent, relancerMontage } from "@planner/lib/agent";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { preparerExemple, type EnvoiExemple } from "@planner/lib/exemples";
import type { Acteur } from "@planner/lib/permissions";
import { acteurCourant, messageSansSession } from "@planner/lib/session";

const Saisie = z.looseObject({ marqueId: z.string().trim().min(1).max(80) });

async function agir<T extends object>(saisie: unknown, geste: (acteur: Acteur, s: z.infer<typeof Saisie>) => Promise<T>): Promise<ResultatAction<T>> {
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Les informations envoyées ne sont pas valides. Recharge la page et réessaie." };
  const acteur = await acteurCourant();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    const resultat = await geste(acteur, lu.data);
    revalidatePath(`/planner/clients/${lu.data.marqueId}`);
    return { ok: true, ...resultat };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[agent]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}

export async function changerAgent(saisie: { marqueId: string; actif: boolean }): Promise<ResultatAction<object>> {
  return agir(saisie, async (acteur, s) => {
    await activerAgent(acteur, s.marqueId, s.actif === true);
    return {};
  });
}

export async function changerAutonomie(saisie: { marqueId: string; actif: boolean }): Promise<ResultatAction<object>> {
  return agir(saisie, async (acteur, s) => {
    await activerAutonomie(acteur, s.marqueId, s.actif === true);
    return {};
  });
}

export async function changerStories(saisie: { marqueId: string; actif: boolean }): Promise<ResultatAction<object>> {
  return agir(saisie, async (acteur, s) => {
    await activerStories(acteur, s.marqueId, s.actif === true);
    return {};
  });
}

export async function accepterPropositionDeLAgent(saisie: {
  marqueId: string;
  propositionId: string;
  /** Un post par compte coché, avec son texte, son heure, son format et ses réglages (section 62). */
  posts: { canalId: string; texte: string; heureLocale: string; format: string; titre: string | null; options: unknown }[];
  programmer: boolean;
}): Promise<ResultatAction<{ publicationId: string; publicationIds: string[]; blocage: string | null }>> {
  return agir(saisie, (acteur, s) => accepterPropositionAgent(acteur, s));
}

export async function refuserPropositionDeLAgent(saisie: { marqueId: string; propositionId: string; motif: string }): Promise<ResultatAction<object>> {
  return agir(saisie, async (acteur, s) => {
    await refuserPropositionAgent(acteur, s);
    return {};
  });
}

export async function relancerMontageDeLAgent(saisie: { marqueId: string; propositionId: string }): Promise<ResultatAction<object>> {
  return agir(saisie, async (acteur, s) => {
    await relancerMontage(acteur, s);
    return {};
  });
}

export async function annulerRetoucheDeLAgent(saisie: { marqueId: string; propositionId: string }): Promise<ResultatAction<object>> {
  return agir(saisie, async (acteur, s) => {
    await annulerRetouche(acteur, s);
    return {};
  });
}

/** Section 80 : l'image ou la vidéo d'exemple part du navigateur vers le stockage. */
export async function preparerExempleDeLAgent(saisie: { marqueId: string; type: string; taille: number }): Promise<ResultatAction<EnvoiExemple>> {
  const { marqueId, type, taille } = saisie;
  return agir({ marqueId, type, taille }, (acteur, s) => preparerExemple(acteur, s));
}

export async function demanderRetoucheDeLAgent(saisie: {
  marqueId: string;
  propositionId: string;
  demande: string;
  /** Section 62 : le compte dont seul le texte change ; null : tout. */
  canalId: string | null;
  textes: Record<string, string>;
}): Promise<ResultatAction<object>> {
  return agir(saisie, async (acteur, s) => {
    await demanderRetouche(acteur, s);
    return {};
  });
}
