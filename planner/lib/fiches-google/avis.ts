/**
 * Avis des fiches Google (contrat, section 61). L'extension Chrome les lit une fois par
 * jour sur la page « Avis » de chaque fiche reliée, et y publie les réponses demandées
 * dans l'espace « Engagement ». Un avis est rangé comme un commentaire (`Activite`), sa
 * note dans `publication` (« Avis Google · 4/5 ») : le schéma Prisma ne change pas.
 *
 * Rangé dans `Reglage` :
 *   fiches_google:avis_lu:<canalId>        dernière demande et dernière lecture réussie
 *   fiches_google:avis_reponse:<activiteId> réponse prise par l'extension (une seule à la fois)
 *
 * Ce qui évite une réponse en double : l'extension demande l'accord juste avant de cliquer
 * (`accorderReponseAvis`) ; une coupure après cet accord donne « à vérifier », jamais un
 * second essai à l'aveugle.
 */
import { createHash } from "node:crypto";

import { z } from "zod";

import { lireSuivi, noteAvis, reponseMax, reponsePour } from "@planner/lib/activites/regles";
import { prisma } from "@planner/lib/db";
import { modePublicationActif } from "@planner/lib/reglages";

const PREFIXE_LU = "fiches_google:avis_lu:";
const PREFIXE_REPONSE = "fiches_google:avis_reponse:";
const MINUTE = 60_000;
/** Une lecture par jour et par fiche. */
const RELECTURE = 24 * 60 * MINUTE;
/** Une lecture demandée et restée sans résultat est redemandée après ce temps. */
const NOUVEL_ESSAI = 3 * 60 * MINUTE;
const BAIL = 10 * MINUTE;
const PRISES_MAX = 3;

export const ESSAI_A_BLANC_AVIS = "Essai à blanc : la réponse a été écrite chez Google puis effacée, rien n'a été publié.";
const PEUT_ETRE_PARTIE = "La réponse a peut-être été publiée : regarde l'avis sur la fiche Google avant de relancer.";

const SchemaLu = z.object({ essaiLe: z.string().nullable(), luLe: z.string().nullable() });
const SchemaPrise = z.object({ prisLe: z.string(), accordLe: z.string().nullable(), prises: z.number() });

function json<T>(schema: z.ZodType<T>, valeur: string | undefined | null): T | null {
  if (!valeur) return null;
  try {
    const lu = schema.safeParse(JSON.parse(valeur));
    return lu.success ? lu.data : null;
  } catch {
    return null;
  }
}

async function ecrire(cle: string, valeur: unknown): Promise<void> {
  const v = JSON.stringify(valeur);
  await prisma.reglage.upsert({ where: { cle }, create: { cle, valeur: v }, update: { valeur: v } });
}

async function lu(canalId: string) {
  return json(SchemaLu, (await prisma.reglage.findUnique({ where: { cle: PREFIXE_LU + canalId } }))?.valeur) ?? { essaiLe: null, luLe: null };
}

/** Date de la dernière lecture réussie des avis de cette fiche, ou null. */
export async function derniereLectureAvis(canalId: string): Promise<string | null> {
  return (await lu(canalId)).luLe;
}

/** « Relever maintenant » : l'extension lit cette fiche à son prochain passage. */
export async function demanderLectureAvis(canalId: string): Promise<void> {
  await ecrire(PREFIXE_LU + canalId, { ...(await lu(canalId)), essaiLe: null, luLe: null });
}

const ficheReliee = {
  reseau: "GBP",
  fournisseur: "NAVIGATEUR",
  actif: true,
  identifiantExterne: { not: null },
  marque: { archive: false },
} as const;

export type TravailAvis =
  | { type: "LIRE_AVIS"; canalId: string; ficheId: string }
  | { type: "REPONDRE_AVIS"; id: string; ficheId: string; avisId: string; texte: string; aBlanc: boolean };

/** Le prochain travail d'avis pour l'extension : une réponse en attente d'abord, puis une lecture due. */
export async function prochainTravailAvis(maintenant: Date = new Date()): Promise<TravailAvis | null> {
  const t = maintenant.getTime();
  const reponses = await prisma.activite.findMany({
    where: { type: "COMMENTAIRE", reponse: { not: null }, reponduLe: null, incident: null, idExterne: { not: null }, canal: ficheReliee },
    orderBy: { vueLe: "asc" },
    take: 10,
    include: { canal: { select: { identifiantExterne: true, aBlanc: true } } },
  });
  const mode = reponses.length ? await modePublicationActif() : "reel";
  for (const a of reponses) {
    const cle = PREFIXE_REPONSE + a.id;
    const prise = json(SchemaPrise, (await prisma.reglage.findUnique({ where: { cle } }))?.valeur);
    if (prise && t - Date.parse(prise.prisLe) < BAIL) return null; // Une réponse est en cours dans Chrome.
    if (prise?.accordLe) {
      await prisma.activite.update({ where: { id: a.id }, data: { incident: PEUT_ETRE_PARTIE } });
      await prisma.reglage.deleteMany({ where: { cle } });
      continue;
    }
    if (prise && prise.prises >= PRISES_MAX) {
      await prisma.activite.update({ where: { id: a.id }, data: { incident: "Chrome s'est interrompu trois fois pendant l'écriture de la réponse. Rien n'est parti." } });
      await prisma.reglage.deleteMany({ where: { cle } });
      continue;
    }
    await ecrire(cle, { prisLe: maintenant.toISOString(), accordLe: null, prises: (prise?.prises ?? 0) + 1 });
    return {
      type: "REPONDRE_AVIS",
      id: a.id,
      ficheId: a.canal.identifiantExterne as string,
      avisId: a.idExterne as string,
      texte: a.reponse as string,
      aBlanc: mode !== "reel" || a.canal.aBlanc,
    };
  }

  const canaux = await prisma.canal.findMany({ where: ficheReliee, select: { id: true, identifiantExterne: true }, orderBy: { createdAt: "asc" } });
  const etats = new Map(
    (await prisma.reglage.findMany({ where: { cle: { in: canaux.map((c) => PREFIXE_LU + c.id) } } })).map((r) => [r.cle.slice(PREFIXE_LU.length), json(SchemaLu, r.valeur)]),
  );
  const dus = canaux
    .map((c) => ({ c, e: etats.get(c.id) ?? { essaiLe: null, luLe: null } }))
    .filter(({ e }) => (!e.luLe || t - Date.parse(e.luLe) >= RELECTURE) && (!e.essaiLe || t - Date.parse(e.essaiLe) >= NOUVEL_ESSAI))
    .sort((a, b) => (a.e.luLe ?? "").localeCompare(b.e.luLe ?? ""));
  const premier = dus[0];
  if (!premier) return null;
  await ecrire(PREFIXE_LU + premier.c.id, { ...premier.e, essaiLe: maintenant.toISOString() });
  return { type: "LIRE_AVIS", canalId: premier.c.id, ficheId: premier.c.identifiantExterne as string };
}

// ───────────────────────── Ce que l'extension rend ─────────────────────────

export const SchemaAvisLus = z.object({
  canalId: z.string().min(3).max(60),
  avis: z
    .array(
      z.object({
        id: z.string().min(8).max(300),
        auteur: z.string().trim().min(1).max(120),
        auteurUrl: z.string().max(300).nullish(),
        etoiles: z.number().int().min(1).max(5),
        texte: z.string().max(5_000).nullish(),
        /** Réponse du propriétaire déjà en ligne. */
        reponse: z.string().max(5_000).nullish(),
      }),
    )
    .max(300),
});

const empreinte = (id: string) => createHash("sha256").update(`G\u0001${id}`).digest("hex").slice(0, 40);

/**
 * Range les avis lus. Le tout premier relevé d'une fiche ne prépare aucune réponse
 * automatique (comme pour les commentaires) ; une réponse faite à la main chez Google
 * marque l'avis comme répondu.
 */
export async function rangerAvis(saisie: z.infer<typeof SchemaAvisLus>, maintenant: Date = new Date()): Promise<number> {
  const canal = await prisma.canal.findFirst({ where: { id: saisie.canalId, ...ficheReliee }, select: { id: true, suiviActivite: true } });
  if (!canal) return 0;
  const suivi = lireSuivi(canal.suiviActivite);
  const premierPassage = (await prisma.activite.count({ where: { canalId: canal.id } })) === 0;
  const regles = suivi.actif && !premierPassage;
  const connus = new Map(
    (await prisma.activite.findMany({ where: { canalId: canal.id, idExterne: { in: saisie.avis.map((a) => a.id) } } })).map((a) => [a.idExterne, a]),
  );
  let nouveaux = 0;
  // Google donne les plus récents d'abord : on range du plus ancien au plus récent.
  for (const avis of [...saisie.avis].reverse()) {
    const enLigne = avis.reponse?.trim() || null;
    const connu = connus.get(avis.id);
    if (connu) {
      await prisma.activite.update({
        where: { id: connu.id },
        data: {
          revueLe: maintenant,
          ...(avis.texte?.trim() ? { texte: avis.texte.trim() } : {}),
          // Une réponse écrite chez Google suit ce que Google montre ; celle demandée ici garde son texte.
          ...(enLigne && connu.reponduLe && !connu.demandePar ? { reponse: enLigne } : {}),
          ...(enLigne && !connu.reponduLe ? { reponduLe: maintenant, reponse: connu.reponse ?? enLigne, incident: null } : {}),
        },
      });
      continue;
    }
    const auto = regles && !enLigne ? reponsePour(avis.texte, suivi.reponses, "GBP") : null;
    await prisma.activite.create({
      data: {
        canalId: canal.id,
        type: "COMMENTAIRE",
        cle: empreinte(avis.id),
        idExterne: avis.id,
        auteur: avis.auteur,
        auteurUrl: avis.auteurUrl ?? null,
        texte: avis.texte?.trim() || null,
        publication: noteAvis(avis.etoiles),
        vueLe: new Date(maintenant.getTime() + nouveaux++),
        revueLe: maintenant,
        reponse: enLigne ?? auto?.slice(0, reponseMax("GBP")) ?? null,
        reponduLe: enLigne ? maintenant : null,
        demandePar: auto ? "regle" : null,
      },
    });
  }
  await ecrire(PREFIXE_LU + canal.id, { essaiLe: null, luLe: maintenant.toISOString() });
  return nouveaux;
}

/** Dernière question avant le clic qui publie la réponse. Faux : l'extension efface et ferme. */
export async function accorderReponseAvis(id: string, maintenant: Date = new Date()): Promise<boolean> {
  const cle = PREFIXE_REPONSE + id;
  const prise = json(SchemaPrise, (await prisma.reglage.findUnique({ where: { cle } }))?.valeur);
  if (!prise || prise.accordLe || maintenant.getTime() - Date.parse(prise.prisLe) >= BAIL) return false;
  const a = await prisma.activite.findFirst({
    where: { id, reponse: { not: null }, reponduLe: null, incident: null, canal: ficheReliee },
    select: { canal: { select: { aBlanc: true } } },
  });
  if (!a || a.canal.aBlanc || (await modePublicationActif()) !== "reel") return false;
  await ecrire(cle, { ...prise, accordLe: maintenant.toISOString() });
  return true;
}

export const SchemaReponseAvis = z.object({
  id: z.string().min(3).max(60),
  issue: z.enum(["repondu", "a_blanc", "echec", "a_verifier"]),
  message: z.string().trim().max(600).nullish(),
});

/** Range l'issue d'une réponse. Faux si cette réponse n'était plus attendue. */
export async function rendreReponseAvis(saisie: z.infer<typeof SchemaReponseAvis>, maintenant: Date = new Date()): Promise<boolean> {
  const cle = PREFIXE_REPONSE + saisie.id;
  const prise = json(SchemaPrise, (await prisma.reglage.findUnique({ where: { cle } }))?.valeur);
  if (!prise || (saisie.issue === "repondu" && !prise.accordLe)) return false;
  await prisma.reglage.deleteMany({ where: { cle } });
  const message = saisie.message || null;
  const incident =
    saisie.issue === "repondu"
      ? null
      : saisie.issue === "a_blanc"
        ? ESSAI_A_BLANC_AVIS
        : prise.accordLe || saisie.issue === "a_verifier"
          ? `${message ? `${message} ` : ""}${PEUT_ETRE_PARTIE}`
          : `${message ?? "La réponse n'a pas pu être écrite chez Google."} Rien n'est parti.`;
  await prisma.activite.update({
    where: { id: saisie.id },
    data: saisie.issue === "repondu" ? { reponduLe: maintenant, incident: null } : { incident: incident!.slice(0, 600) },
  });
  return true;
}
