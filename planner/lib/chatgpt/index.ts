/**
 * Chiffres de ChatGPT d'un client (contrat, section 98), tirés du rapport reçu par mail chaque semaine.
 *
 *   rangerRapport(objet, texte)            garde une semaine ; la même semaine relue remplace l'ancienne
 *   chargerChatgpt(marqueIds, periode)     les semaines finies dans la période, fiche par fiche
 *   fichesChatgptARelier / relierFicheChatgpt   l'administrateur dit à quel client appartient une fiche
 *
 * Rangé dans `Reglage`, clé `chatgpt:fiche:<profil>`, sans changer le schéma Prisma. La boîte mail
 * est celle du CRM : c'est lui qui vérifie l'expéditeur et appelle `rangerRapport`.
 */
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { lireRapport, nomSimple, type SemaineChatgpt } from "@planner/lib/chatgpt/rapport";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { estAdmin, type Acteur } from "@planner/lib/permissions";

const PREFIXE = "chatgpt:fiche:";
/** Deux ans de semaines. */
const SEMAINES_MAX = 110;

const nombre = z.number().nullable();
const SchemaFiche = z.object({
  profil: z.string(),
  nom: z.string(),
  marqueId: z.string().nullable(),
  semaines: z.array(
    z.object({
      debut: z.string(),
      fin: z.string(),
      mentions: z.number(),
      clicsFiche: nombre,
      clicsSite: nombre,
      evolution: z.object({ mentions: nombre, clicsFiche: nombre, clicsSite: nombre }),
      sujets: z.array(z.object({ nom: z.string(), mentions: z.number(), part: z.number() })),
    }),
  ),
});
type Fiche = z.infer<typeof SchemaFiche>;

function lire(valeur: string): Fiche | null {
  try {
    return SchemaFiche.parse(JSON.parse(valeur));
  } catch {
    return null;
  }
}

/** Le client du même nom, s'il n'y en a qu'un ; sinon une personne choisit : jamais les chiffres d'un client chez un autre. */
async function clientDuMemeNom(nom: string): Promise<string | null> {
  const marques = await prisma.marque.findMany({ where: { archive: false }, select: { id: true, nom: true } });
  const memes = marques.filter((m) => nomSimple(m.nom) === nomSimple(nom));
  return memes.length === 1 ? memes[0].id : null;
}

export async function rangerRapport(objet: string, texte: string): Promise<{ profil: string; semaine: SemaineChatgpt; reliee: boolean } | null> {
  const rapport = lireRapport(objet, texte);
  if (!rapport) return null;
  const cle = `${PREFIXE}${rapport.profil}`;
  const memeNom = await clientDuMemeNom(rapport.nom);
  const fiche = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
    const avant = ligne ? lire(ligne.valeur) : null;
    const apres: Fiche = {
      profil: rapport.profil,
      nom: rapport.nom,
      marqueId: avant ? avant.marqueId : memeNom,
      semaines: [...(avant?.semaines ?? []).filter((s) => s.debut !== rapport.semaine.debut), rapport.semaine].sort((a, b) => a.debut.localeCompare(b.debut)).slice(-SEMAINES_MAX),
    };
    const valeur = JSON.stringify(apres);
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur }, update: { valeur } });
    return apres;
  });
  return { profil: fiche.profil, semaine: rapport.semaine, reliee: fiche.marqueId !== null };
}

async function toutes(): Promise<Fiche[]> {
  const lignes = await prisma.reglage.findMany({ where: { cle: { startsWith: PREFIXE } }, select: { valeur: true } });
  return lignes.flatMap((l) => lire(l.valeur) ?? []);
}

export interface ChatgptClient {
  profil: string;
  marque: { id: string; nom: string };
  /** De la plus récente à la plus ancienne. */
  semaines: SemaineChatgpt[];
}

/** `marqueIds` : celles que l'appelant a le droit de voir. Une semaine compte dans la période où elle finit. */
export async function chargerChatgpt(marqueIds: readonly string[], periode: { debut: string; fin: string }): Promise<ChatgptClient[]> {
  const fiches = (await toutes()).filter((f) => f.marqueId !== null && marqueIds.includes(f.marqueId));
  if (fiches.length === 0) return [];
  const noms = new Map((await prisma.marque.findMany({ where: { id: { in: fiches.map((f) => f.marqueId!) } }, select: { id: true, nom: true } })).map((m) => [m.id, m.nom]));
  return fiches
    .flatMap((f) => {
      const nom = noms.get(f.marqueId!);
      const semaines = f.semaines.filter((s) => s.fin >= periode.debut && s.fin <= periode.fin).reverse();
      return nom && semaines.length > 0 ? [{ profil: f.profil, marque: { id: f.marqueId!, nom }, semaines }] : [];
    })
    .sort((a, b) => a.marque.nom.localeCompare(b.marque.nom, "fr"));
}

/** Vide pour qui n'est pas administrateur. */
export async function fichesChatgptARelier(acteur: Acteur): Promise<{ profil: string; nom: string }[]> {
  if (!estAdmin(acteur)) return [];
  return (await toutes()).filter((f) => f.marqueId === null).map(({ profil, nom }) => ({ profil, nom }));
}

export async function relierFicheChatgpt(acteur: Acteur, saisie: { profil: string; marqueId: string }): Promise<void> {
  if (acteur.type !== "utilisateur" || !estAdmin(acteur)) throw new ErreurAcces("interdit", "Réservé à l'administrateur.");
  const marque = await prisma.marque.findFirst({ where: { id: saisie.marqueId, archive: false }, select: { id: true } });
  if (!marque) throw new ErreurMetier("Ce client n'existe plus. Recharge la page et réessaie.");
  const cle = `${PREFIXE}${saisie.profil}`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const ligne = await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } });
    const fiche = ligne ? lire(ligne.valeur) : null;
    if (!fiche) throw new ErreurMetier("Cette fiche ChatGPT est introuvable. Recharge la page.");
    await tx.reglage.update({ where: { cle }, data: { valeur: JSON.stringify({ ...fiche, marqueId: marque.id }), majParId: acteur.id } });
  });
  await audit("chatgpt.fiche_reliee", { userId: acteur.id, entite: "Marque", entiteId: marque.id });
}
