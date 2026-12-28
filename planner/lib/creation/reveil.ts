/**
 * Appeler l'agent de création tout de suite (contrat, section 94).
 *
 * L'agent est une tâche Claude dans le nuage, sur l'abonnement de l'agence. Son déclencheur
 * « API » le lance à la demande : l'adresse et l'en-tête sont ceux de la documentation officielle
 * (platform.claude.com, « routines-fire »). Le code d'accès se crée sur claude.ai par le titulaire,
 * ne vaut que pour cette tâche, et reste chiffré ici. Sans lui, ou si l'appel échoue, la demande
 * attend le passage de chaque heure.
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { chiffrer, dechiffrer } from "@planner/lib/chiffrement";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estAdmin, type Acteur } from "@planner/lib/permissions";

/** Qui a droit à l'espace, et la tâche Claude qui répond. */
export const CLE_REGLAGE_CREATION = "creation:reglage";
export const CLE_JETON_CREATION = "creation:jeton";
const DELAI_MS = 10_000;

const SchemaReglage = z.object({ personnes: z.array(z.string()).default([]), tache: z.string().regex(/^trig_\w+$/).nullable().default(null) });

export async function reglageCreation(): Promise<z.infer<typeof SchemaReglage>> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_REGLAGE_CREATION }, select: { valeur: true } });
  try {
    return SchemaReglage.parse(ligne ? JSON.parse(ligne.valeur) : {});
  } catch {
    return { personnes: [], tache: null };
  }
}

async function lireJeton(): Promise<string | null> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_JETON_CREATION }, select: { valeur: true } });
  if (!ligne) return null;
  try {
    return dechiffrer(ligne.valeur) || null;
  } catch {
    return null;
  }
}

async function appeler(tache: string, jeton: string, texte: string, requeteur: typeof fetch): Promise<number> {
  const reponse = await requeteur(`https://api.anthropic.com/v1/claude_code/routines/${tache}/fire`, {
    method: "POST",
    headers: { authorization: `Bearer ${jeton}`, "anthropic-version": "2026-10-21", "content-type": "application/json" },
    body: JSON.stringify({ text: texte }),
    signal: AbortSignal.timeout(DELAI_MS),
  });
  return reponse.status;
}

/** Vrai : l'agent a été lancé. Ne lève jamais : la demande est déjà gardée. */
export async function appelerAgent(creationId: string, requeteur: typeof fetch = fetch): Promise<boolean> {
  try {
    const [{ tache }, jeton] = await Promise.all([reglageCreation(), lireJeton()]);
    if (!tache || !jeton) return false;
    const code = await appeler(tache, jeton, `Une création attend : ${creationId}`, requeteur);
    if (code !== 200) console.error("[creation] l'agent n'a pas été lancé, réponse", code);
    return code === 200;
  } catch (erreur) {
    console.error("[creation] l'agent n'a pas été lancé :", erreur instanceof Error ? erreur.name : "erreur");
    return false;
  }
}

export async function etatReveil(acteur: Acteur): Promise<{ tache: string | null; pret: boolean }> {
  if (!estAdmin(acteur)) throw new ErreurAcces("interdit", "Réservé à l'administrateur.");
  const [{ tache }, jeton] = await Promise.all([reglageCreation(), lireJeton()]);
  return { tache, pret: tache !== null && jeton !== null };
}

/** Range le code d'accès, après un vrai lancement. */
export async function rangerJeton(acteur: Acteur, saisie: string, requeteur: typeof fetch = fetch): Promise<void> {
  if (acteur.type !== "utilisateur" || !estAdmin(acteur)) throw new ErreurAcces("interdit", "Le code d'accès de l'agent se donne par un administrateur.");
  const jeton = saisie.trim();
  if (!/^sk-ant-[\w-]{20,300}$/.test(jeton)) throw new ErreurMetier("Ce n'est pas le bon code : il commence par « sk-ant- » et tient en un seul mot.");
  const { tache } = await reglageCreation();
  if (!tache) throw new ErreurMetier("L'agent de création n'est pas encore en place.");
  const code = await appeler(tache, jeton, "Essai du branchement : regarde s'il y a une création en attente.", requeteur).catch(() => 0);
  if (code === 401 || code === 403 || code === 404) throw new ErreurMetier("Claude refuse ce code : vérifie qu'il a bien été créé dans la tâche de l'agent de création, puis copie-le en entier.");
  if (code !== 200) throw new ErreurMetier("Claude ne répond pas pour l'instant. Réessaie dans quelques minutes : rien n'a été enregistré.");
  const valeur = chiffrer(jeton);
  await prisma.reglage.upsert({ where: { cle: CLE_JETON_CREATION }, create: { cle: CLE_JETON_CREATION, valeur, majParId: acteur.id }, update: { valeur, majParId: acteur.id } });
  await audit("creation.jeton", { userId: acteur.id, entite: "Reglage", entiteId: CLE_JETON_CREATION });
}
