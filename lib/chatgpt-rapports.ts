/**
 * Rapports hebdomadaires de ChatGPT reçus par mail (« Weekly insights for … ») :
 * vérifie qu'ils viennent bien d'OpenAI, puis les range dans les statistiques du
 * client (planner/lib/chatgpt). Appelé à l'arrivée du mail et chaque nuit, en filet.
 */
import "server-only";

import { OBJET_RAPPORT } from "@planner/lib/chatgpt/rapport";
import { rangerRapport } from "@planner/lib/chatgpt";

import { estRapportOpenAI } from "@/lib/chatgpt-expediteur";
import { prisma } from "@/lib/db";
import { fetchResendInboundContent } from "@/lib/resend-inbound";

type Entetes = Record<string, string> | Array<{ name: string; value: string }> | undefined;

/** Ne lève jamais : un rapport illisible ne doit pas gêner la réception du mail. */
export async function noterRapportChatgpt(mail: { expediteur: string; objet: string; texte: string; entetes: Entetes }): Promise<boolean> {
  if (!OBJET_RAPPORT.test(mail.objet) || !estRapportOpenAI(mail.expediteur, mail.entetes)) return false;
  try {
    const range = await rangerRapport(mail.objet, mail.texte);
    if (!range) console.error("[chatgpt] rapport reçu mais illisible : la présentation du mail a peut-être changé");
    return range !== null;
  } catch (erreur) {
    console.error("[chatgpt] rapport non rangé :", erreur instanceof Error ? erreur.message : erreur);
    return false;
  }
}

/** Relit les rapports des derniers jours, même à la corbeille. Ranger deux fois la même semaine ne change rien. */
export async function rattraperRapportsChatgpt(jours = 10): Promise<number> {
  const mails = await prisma.email.findMany({
    where: {
      direction: "ENTRANT",
      expediteurEmail: { endsWith: "@tm.openai.com", mode: "insensitive" },
      objet: { startsWith: "Weekly insights for", mode: "insensitive" },
      resendInboundId: { not: null },
      createdAt: { gte: new Date(Date.now() - jours * 86_400_000) },
    },
    orderBy: { createdAt: "asc" },
    take: 60,
    select: { resendInboundId: true, expediteurEmail: true, objet: true },
  });
  let n = 0;
  for (const mail of mails) {
    const contenu = await fetchResendInboundContent(mail.resendInboundId!);
    if (contenu && (await noterRapportChatgpt({ expediteur: mail.expediteurEmail, objet: mail.objet, texte: contenu.text, entetes: contenu.headers }))) n += 1;
  }
  return n;
}
