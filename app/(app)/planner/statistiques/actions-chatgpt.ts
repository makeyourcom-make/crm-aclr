"use server";

/** Relier une fiche ChatGPT à un client (contrat, section 98). Administrateur seulement, vérifié dans lib/chatgpt. */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { relierFicheChatgpt } from "@planner/lib/chatgpt";
import { ErreurMetier, messageErreur, type ResultatAction } from "@planner/lib/erreurs";
import { acteurPourEcriture, messageSansSession } from "@planner/lib/session";

const Schema = z.object({ profil: z.string().regex(/^bizprof_[A-Za-z0-9]{8,80}$/), marqueId: z.string().min(1).max(80) });

export async function relierChatgpt(saisie: unknown): Promise<ResultatAction<object>> {
  const lu = Schema.safeParse(saisie);
  if (!lu.success) return { ok: false, erreur: "Choisis un client, puis réessaie." };
  const acteur = await acteurPourEcriture();
  if (!acteur) return { ok: false, erreur: await messageSansSession() };
  try {
    await relierFicheChatgpt(acteur, lu.data);
    revalidatePath("/planner/statistiques", "layout");
    return { ok: true };
  } catch (erreur) {
    if (!(erreur instanceof ErreurMetier)) console.error("[statistiques.chatgpt]", erreur);
    return { ok: false, erreur: messageErreur(erreur) };
  }
}
