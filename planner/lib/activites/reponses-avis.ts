/**
 * Réponses proposées aux avis Google (contrat, section 101). Un agent écrit un
 * texte, une personne le valide dans « Engagement » : rien ne part avant.
 *
 * Rangé dans `Reglage`, sans changer le schéma Prisma :
 *   avis:reponses-proposees              clients concernés : "tous", ou une liste d'identifiants
 *   avis:reponse-proposee:<activiteId>   le texte proposé
 */
import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { reponseMax, type ActiviteVue } from "@planner/lib/activites/regles";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { exigerAccesMarque, whereMarques, type Acteur } from "@planner/lib/permissions";

export const CLE_CLIENTS_AVIS = "avis:reponses-proposees";
const PREFIXE = "avis:reponse-proposee:";
export const cleReponseProposee = (activiteId: string) => `${PREFIXE}${activiteId}`;
const EXEMPLES = 6;
const PAR_LOT = 20;

const SchemaClients = z.union([z.literal("tous"), z.array(z.string())]);

async function clientsConcernes(): Promise<z.infer<typeof SchemaClients>> {
  const ligne = await prisma.reglage.findUnique({ where: { cle: CLE_CLIENTS_AVIS }, select: { valeur: true } });
  return ligne ? SchemaClients.parse(JSON.parse(ligne.valeur)) : [];
}

/** Un avis Google auquel personne n'a répondu, ni prévu de répondre, ni choisi de ne pas répondre. */
const SANS_REPONSE = {
  type: "COMMENTAIRE",
  canal: { reseau: "GBP", actif: true },
  idExterne: { not: null },
  reponse: null,
  reponduLe: null,
  classeeLe: null,
} satisfies Prisma.ActiviteWhereInput;

/** Textes proposés pour ces activités, par identifiant. */
export async function reponsesProposees(ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const lignes = await prisma.reglage.findMany({ where: { cle: { in: ids.map(cleReponseProposee) } }, select: { cle: true, valeur: true } });
  return new Map(lignes.map((l) => [l.cle.slice(PREFIXE.length), l.valeur]));
}

/** Pour les écrans de l'équipe seulement : l'espace client ne montre jamais une proposition. Ce qui attend une validation vient en tête. */
export async function avecReponsesProposees(activites: ActiviteVue[]): Promise<ActiviteVue[]> {
  const textes = await reponsesProposees(activites.filter((a) => a.type === "COMMENTAIRE" && !a.reponse && !a.reponduLe && !a.classeeLe).map((a) => a.id));
  const vues = activites.map((a) => (textes.has(a.id) ? { ...a, reponseProposee: textes.get(a.id) } : a));
  return [...vues.filter((a) => a.reponseProposee), ...vues.filter((a) => !a.reponseProposee)];
}

export interface AvisAPreparer {
  activiteId: string;
  /** `ficheId` : à donner à lire_fiche_google (activité, ville, services). */
  client: { marqueId: string; nom: string; ficheId: string };
  auteur: string;
  /** « Avis Google · 5/5 ». */
  note: string | null;
  texte: string | null;
  /** Réponses déjà en ligne sur la même fiche : le ton, et ce qu'il ne faut pas répéter. */
  reponsesDejaFaites: string[];
}

/**
 * Le lot suivant : un seul client à la fois, pour que chaque réponse s'écrive avec sa
 * fiche, son ton et ses réponses déjà faites. Le client au dernier avis passe d'abord.
 */
export async function avisAPreparer(acteur: Acteur, maintenant: Date = new Date()): Promise<{ reste: number; avis: AvisAPreparer[] }> {
  const marques = await clientsConcernes();
  if (marques.length === 0) return { reste: 0, avis: [] };
  const avis = await prisma.activite.findMany({
    where: { ...SANS_REPONSE, canal: { reseau: "GBP", actif: true, marque: { AND: [{ ...(marques === "tous" ? {} : { id: { in: marques } }), archive: false }, whereMarques(acteur, maintenant)] } } },
    orderBy: { vueLe: "desc" },
    select: { id: true, canalId: true, auteur: true, publication: true, texte: true, canal: { select: { marque: { select: { id: true, nom: true } } } } },
  });
  const deja = await reponsesProposees(avis.map((a) => a.id));
  const aPreparer = avis.filter((a) => !deja.has(a.id));
  const restants = aPreparer.filter((a) => a.canalId === aPreparer[0].canalId).slice(0, PAR_LOT);
  const exemples = new Map<string, string[]>();
  for (const canalId of new Set(restants.map((a) => a.canalId))) {
    const faites = await prisma.activite.findMany({
      where: { canalId, reponse: { not: null }, reponduLe: { not: null } },
      orderBy: { reponduLe: "desc" },
      take: EXEMPLES,
      select: { reponse: true },
    });
    exemples.set(canalId, faites.flatMap((f) => (f.reponse ? [f.reponse] : [])));
  }
  const lot = restants.map((a) => ({
    activiteId: a.id,
    client: { marqueId: a.canal.marque.id, nom: a.canal.marque.nom, ficheId: a.canalId },
    auteur: a.auteur,
    note: a.publication,
    texte: a.texte,
    reponsesDejaFaites: exemples.get(a.canalId) ?? [],
  }));
  return { reste: aPreparer.length - lot.length, avis: lot };
}

/** Range un texte à côté de l'avis. Rien n'est envoyé : une personne valide dans « Engagement ». */
export async function proposerReponseAvis(acteur: Acteur, activiteId: string, saisie: string): Promise<void> {
  const avis = await prisma.activite.findFirst({ where: { ...SANS_REPONSE, id: activiteId }, select: { canal: { select: { marqueId: true } } } });
  if (!avis) throw new ErreurAcces("introuvable", "Cet avis est introuvable, ou il a déjà reçu une réponse.");
  await exigerAccesMarque(acteur, avis.canal.marqueId, "ecriture");
  const marques = await clientsConcernes();
  if (marques !== "tous" && !marques.includes(avis.canal.marqueId)) throw new ErreurMetier("Les réponses proposées ne sont pas allumées pour ce client.");
  const texte = saisie.trim();
  if (texte.length < 10 || texte.length > Math.min(700, reponseMax("GBP"))) throw new ErreurMetier("Une réponse fait entre 10 et 700 caractères.");
  if (/[\u2013\u2014]/.test(texte)) throw new ErreurMetier("Pas de grand tiret : seulement « - ».");
  const cle = cleReponseProposee(activiteId);
  await prisma.reglage.upsert({ where: { cle }, create: { cle, valeur: texte }, update: { valeur: texte } });
}
