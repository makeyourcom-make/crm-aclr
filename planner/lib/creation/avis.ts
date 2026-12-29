/**
 * Prévenir la personne que Claude a répondu (contrat, section 98).
 *
 * Seul, le Planner n'a pas de notifications sur téléphone : l'encart suffit. Dans le CRM,
 * scripts/sync-planner.mjs remplace `envoyerAvis` par la notification du CRM. Ne lève jamais :
 * la réponse est déjà gardée.
 */
import type { Creation } from "@planner/lib/creation/regles";
import { envoyerAvisProduction } from "@/lib/avis-production";
import { prisma } from "@planner/lib/db";

export interface Avis {
  email: string;
  titre: string;
  texte: string;
  chemin: string;
  cle: string;
}

const envoyerAvis = (avis: Avis): Promise<void> => envoyerAvisProduction(avis);

export async function annoncerReponse(c: Pick<Creation, "id" | "parId" | "marqueId">, texte: string): Promise<void> {
  try {
    const [personne, marque] = await Promise.all([
      prisma.user.findUnique({ where: { id: c.parId }, select: { email: true, actif: true } }),
      prisma.marque.findUnique({ where: { id: c.marqueId }, select: { nom: true } }),
    ]);
    if (!personne?.actif) return;
    await envoyerAvis({ email: personne.email, titre: `Claude t'a répondu${marque ? ` : ${marque.nom}` : ""}`, texte: texte.slice(0, 160), chemin: `/planner/publications/creer/${c.id}`, cle: `creation-${c.id}` });
  } catch (erreur) {
    console.error("[creation] avis non envoyé :", erreur instanceof Error ? erreur.message : erreur);
  }
}
