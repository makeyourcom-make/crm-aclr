/**
 * File des posts Google (contrat, section 35). Un post par cible et par essai, rangé
 * dans `Reglage` sous `fiches_google:travail:<cibleId>:<essai>`.
 *
 *   attente ─► pris ─► programme ─► publie      (programme : Google l'a, il le sortira tout seul)
 *                 └──► a_blanc | echec | a_verifier | absent
 *
 * Ce qui évite un post en double ou un post parti malgré une annulation :
 *   - chaque changement d'état compare l'ancienne valeur (`changer`) : un seul gagne ;
 *   - l'extension demande l'accord du Planner juste avant de cliquer sur « Post »
 *     (`accorderEnvoi`) ; la publication, le mode et l'essai à blanc y sont relus ;
 *   - coupure avant cet accord : rien n'est parti, le post est repris ; coupure
 *     après : « à vérifier », jamais de second essai à l'aveugle.
 */
import type { FormatCible } from "@myc/planner-prisma";
import { z } from "zod";

import { utcVersLocal } from "@planner/lib/dates";
import { prisma } from "@planner/lib/db";
import { prochainTravailAvis, type TravailAvis } from "@planner/lib/fiches-google/avis";
import { FORME_FICHE, listeARelire } from "@planner/lib/fiches-google/chrome";
import { CODE_ATTENTE_CHROME, CODE_PROGRAMME_GOOGLE } from "@planner/lib/fiches-google/codes";
import { prochainTravailProfil, type TravailProfil } from "@planner/lib/fiches-google/profil";
import {
  CODE_A_VERIFIER,
  ErreurFournisseur,
  type ContexteCible,
  type ResultatPublication,
  type ResultatVerification,
} from "@planner/lib/fournisseurs/types";
import { modePublicationActif } from "@planner/lib/reglages";
import { LIBELLES_BOUTON_GBP } from "@planner/lib/reseaux";

const PREFIXE = "fiches_google:travail:";
const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;

/** Le post est remis à Google jusqu'à trois jours à l'avance : un week-end ordinateur éteint ne gêne pas. */
export const AVANCE_FICHE_GOOGLE_MINUTES = 3 * 24 * 60;
/** Sans confirmation possible (ordinateur éteint) au bout de ce temps, on demande de vérifier. */
export const CONFIRMATION_FICHE_GOOGLE_MINUTES = 3 * 24 * 60;
/** En dessous, on ne programme plus : on attend l'heure, puis on publie directement. */
const MARGE_PROGRAMMATION = 10 * MINUTE;
/** Chrome resté fermé jusque-là après l'heure prévue : on renonce, rien n'est parti. */
const RETARD_MAX = 60 * MINUTE;
const BAIL = 10 * MINUTE;
const PRISES_MAX = 3;
const PAS_CONTROLE = 15 * MINUTE;

const SchemaPost = z.object({
  format: z.enum(["GBP_ACTUALITE", "GBP_EVENEMENT", "GBP_OFFRE"]),
  texte: z.string(),
  titre: z.string().nullable(),
  bouton: z.object({ libelle: z.string(), url: z.string().nullable() }).nullable(),
  debut: z.string().nullable(),
  fin: z.string().nullable(),
  codePromo: z.string().nullable(),
  conditions: z.string().nullable(),
  lienOffre: z.string().nullable(),
  image: z.object({ url: z.string(), nom: z.string() }).nullable(),
});
export type PostGoogle = z.infer<typeof SchemaPost>;

const SchemaTravail = z.object({
  cibleId: z.string(),
  ficheId: z.string(),
  compte: z.string(),
  aBlanc: z.boolean(),
  date: z.string(),
  /** Heure prévue dans le fuseau de la publication, telle que la personne l'a choisie. */
  dateLocale: z.string(),
  etat: z.enum(["attente", "pris", "programme", "publie", "a_blanc", "echec", "intervention", "a_verifier", "absent", "annule"]),
  prises: z.number(),
  prisLe: z.string().nullable(),
  accordLe: z.string().nullable(),
  postId: z.string().nullable(),
  controleLe: z.string().nullable(),
  retraitDemande: z.boolean(),
  message: z.string().nullable(),
  post: SchemaPost,
});
type Travail = z.infer<typeof SchemaTravail>;
type Range = { id: string; valeur: string; t: Travail };

function lire(cle: string, valeur: string): Range | null {
  try {
    const lu = SchemaTravail.safeParse(JSON.parse(valeur));
    return lu.success ? { id: cle.slice(PREFIXE.length), valeur, t: lu.data } : null;
  } catch {
    return null;
  }
}

async function trouver(id: string | null): Promise<Range | null> {
  if (!id) return null;
  const ligne = await prisma.reglage.findUnique({ where: { cle: `${PREFIXE}${id}` }, select: { cle: true, valeur: true } });
  return ligne ? lire(ligne.cle, ligne.valeur) : null;
}

/** Écrit seulement si personne n'a changé ce travail entre-temps. */
async function changer(r: Range, avec: Partial<Travail>): Promise<Range | null> {
  const t = { ...r.t, ...avec };
  const valeur = JSON.stringify(t);
  const { count } = await prisma.reglage.updateMany({ where: { cle: `${PREFIXE}${r.id}`, valeur: r.valeur }, data: { valeur } });
  return count === 1 ? { id: r.id, valeur, t } : null;
}

// ───────────────────────── Côté moteur ─────────────────────────

const FORMATS: readonly FormatCible[] = ["GBP_ACTUALITE", "GBP_EVENEMENT", "GBP_OFFRE"];

function composer(ctx: ContexteCible): PostGoogle {
  const o = ctx.cible.options.gbp ?? {};
  const image = ctx.medias.find((m) => m.type === "IMAGE");
  const offre = ctx.cible.format === "GBP_OFFRE";
  const datee = ctx.cible.format !== "GBP_ACTUALITE";
  return {
    format: ctx.cible.format as PostGoogle["format"],
    texte: ctx.texte.trim(),
    titre: datee ? ctx.cible.titre : null,
    bouton: !offre && o.bouton ? { libelle: LIBELLES_BOUTON_GBP[o.bouton.type], url: o.bouton.type === "APPELER" ? null : (o.bouton.url ?? null) } : null,
    debut: datee ? (o.debut ?? null) : null,
    fin: datee ? (o.fin ?? null) : null,
    codePromo: offre ? (o.codePromo ?? null) : null,
    conditions: offre ? (o.conditions ?? null) : null,
    lienOffre: offre ? (o.lienOffre ?? null) : null,
    image: image ? { url: image.url, nom: image.nom } : null,
  };
}

/** Dépose le post dans la file. Refaire l'appel ne crée jamais de second post. */
export async function deposerPostGoogle(ctx: ContexteCible): Promise<ResultatPublication> {
  const canal = await prisma.canal.findUnique({ where: { id: ctx.canal.id }, select: { identifiantExterne: true, aBlanc: true } });
  if (!canal?.identifiantExterne || !FORME_FICHE.test(canal.identifiantExterne)) {
    throw new ErreurFournisseur({
      code: "SANS_FICHE_GOOGLE",
      definitive: true,
      messageClair: "Ce canal n'est relié à aucune fiche Google. Ouvre le client, onglet « Canaux », choisis sa fiche, puis relance l'envoi.",
    });
  }
  if (!FORMATS.includes(ctx.cible.format)) {
    throw new ErreurFournisseur({ code: "FORMAT_INCONNU", definitive: true, messageClair: "Ce format n'existe pas sur une fiche Google." });
  }
  const aBlanc = ctx.mode !== "reel" || canal.aBlanc;
  const travail: Travail = {
    cibleId: ctx.cible.id,
    ficheId: canal.identifiantExterne,
    compte: ctx.canal.libelle,
    aBlanc,
    date: ctx.publication.dateProgrammee.toISOString(),
    dateLocale: utcVersLocal(ctx.publication.dateProgrammee, ctx.publication.fuseau),
    etat: "attente",
    prises: 0,
    prisLe: null,
    accordLe: null,
    postId: null,
    controleLe: null,
    retraitDemande: false,
    message: null,
    post: composer(ctx),
  };
  const id = `${ctx.cible.id}:${ctx.cible.tentative}`;
  await prisma.reglage.upsert({ where: { cle: `${PREFIXE}${id}` }, create: { cle: `${PREFIXE}${id}`, valeur: JSON.stringify(travail) }, update: {} });
  return {
    statut: "ENVOYE",
    idExterne: id,
    note: aBlanc ? "Remis à ton Chrome pour un essai à blanc sur la fiche Google." : "Remis à ton Chrome, qui le programmera sur la fiche Google.",
  };
}

const AILLEURS = "Regarde sur la fiche Google si le post est là : si oui, n'y touche plus ; sinon, relance l'envoi.";

export async function verifierPostGoogle(ctx: ContexteCible): Promise<ResultatVerification> {
  const r = await trouver(ctx.cible.idExterne);
  if (!r) return { statut: "ERREUR", code: CODE_A_VERIFIER, messageClair: `La trace de cet envoi est introuvable. ${AILLEURS}` };
  const { t } = r;
  const maintenant = ctx.maintenant.getTime();
  switch (t.etat) {
    case "attente":
      if (maintenant > Date.parse(t.date) + RETARD_MAX && (await changer(r, { etat: "echec" }))) {
        return {
          statut: "ERREUR",
          code: "CHROME_FERME",
          messageClair:
            "Ton Chrome n'a pas pu s'occuper de ce post à temps : ordinateur éteint, Chrome fermé ou extension arrêtée. Rien n'est parti. Ouvre Chrome, puis relance l'envoi.",
        };
      }
      return { statut: "EN_ATTENTE", codeNote: CODE_ATTENTE_CHROME };
    case "pris":
      await rattraper(r, maintenant);
      return { statut: "EN_ATTENTE", codeNote: CODE_ATTENTE_CHROME };
    case "programme":
      return { statut: "EN_ATTENTE", codeNote: CODE_PROGRAMME_GOOGLE, verifierApres: new Date(maintenant + 5 * MINUTE) };
    case "publie":
      return { statut: "PUBLIE" };
    case "a_blanc":
      return {
        statut: "A_PUBLIER_MANUELLEMENT",
        codeNote: "ESSAI_A_BLANC",
        note: "Essai à blanc réussi : tout a été rempli sur la fiche Google, sans cliquer sur « Post ». Rien n'est en ligne. Publie à la main, ou décoche l'essai à blanc de ce canal pour que le Planner publie lui-même.",
      };
    case "annule":
      return { statut: "ERREUR", code: "ENVOI_RETIRE", messageClair: "Cet envoi a été retiré avant d'être remis à Google." };
    case "absent":
      return {
        statut: "ERREUR",
        code: "POST_RETIRE_DE_GOOGLE",
        messageClair: "Ce post n'est plus sur la fiche Google : il y a été supprimé. Relance l'envoi si tu veux le remettre, sinon annule la publication.",
      };
    case "intervention":
      return { statut: "ERREUR", code: "INTERVENTION", messageClair: t.message ?? "Google demande une vérification dans ton Chrome. Rien n'est parti." };
    case "a_verifier":
      return { statut: "ERREUR", code: CODE_A_VERIFIER, messageClair: t.message ?? `L'envoi s'est interrompu après le clic sur « Post ». ${AILLEURS}` };
    case "echec":
      return { statut: "ERREUR", code: "FICHE_GOOGLE_ECHEC", messageClair: t.message ?? "Le post n'a pas pu être rempli sur la fiche Google. Rien n'est parti." };
  }
}

/** Code d'un retrait que seule une personne peut faire : son message est montré tel quel. */
export const CODE_RETRAIT_A_LA_MAIN = "RETRAIT_A_LA_MAIN";

export async function retirerPostGoogle(ctx: ContexteCible): Promise<void> {
  const r = await trouver(ctx.cible.idExterne);
  if (!r || ["annule", "absent", "echec", "a_blanc", "intervention"].includes(r.t.etat)) return;
  if (r.t.etat === "attente" && (await changer(r, { etat: "annule" }))) return;
  if (r.t.etat === "programme") {
    await changer(r, { retraitDemande: true, controleLe: null });
    throw new ErreurFournisseur({
      code: CODE_RETRAIT_A_LA_MAIN,
      definitive: true,
      messageClair: `Ce post est déjà programmé chez Google, qui le sortira tout seul. Supprime-le sur la fiche « ${r.t.compte} » (Gestionnaire de fiches Google, « Posts »), puis annule de nouveau ici quelques minutes plus tard, Chrome ouvert : le Planner vérifiera qu'il n'y est plus.`,
    });
  }
  throw new ErreurFournisseur({
    code: CODE_RETRAIT_A_LA_MAIN,
    definitive: true,
    messageClair: "Ton Chrome s'occupe de ce post en ce moment même. Attends deux minutes, puis réessaie.",
  });
}

// ───────────────────────── Côté extension ─────────────────────────

/** Un travail pris dont Chrome n'a plus donné de nouvelles. */
async function rattraper(r: Range, maintenant: number): Promise<Range | null> {
  if (r.t.etat !== "pris" || maintenant - Date.parse(r.t.prisLe ?? r.t.date) < BAIL) return r;
  if (r.t.accordLe) return changer(r, { etat: "a_verifier" });
  if (r.t.prises >= PRISES_MAX) {
    return changer(r, { etat: "echec", message: "Chrome s'est interrompu trois fois pendant le remplissage. Rien n'est parti. Relance l'envoi." });
  }
  return changer(r, { etat: "attente", prisLe: null });
}

/** La publication attend-elle toujours ce post précis ? Rien ne part pour une publication annulée ou supprimée. */
async function toujoursVoulu(r: Range): Promise<{ aBlanc: boolean } | null> {
  const cible = await prisma.cible.findUnique({
    where: { id: r.t.cibleId },
    select: {
      statut: true,
      idExterne: true,
      canal: { select: { aBlanc: true, actif: true, identifiantExterne: true } },
      publication: { select: { statut: true, marque: { select: { archive: true } } } },
    },
  });
  if (!cible || cible.statut !== "ENVOYE" || cible.idExterne !== r.id || cible.publication.statut === "ANNULE") return null;
  if (!cible.canal.actif || cible.publication.marque.archive || cible.canal.identifiantExterne !== r.t.ficheId) return null;
  return { aBlanc: cible.canal.aBlanc };
}

export type TravailChrome =
  | {
      type: "PUBLIER";
      id: string;
      ficheId: string;
      aBlanc: boolean;
      /** Heure locale à poser chez Google ; null : publier tout de suite. */
      programmerPour: string | null;
      post: PostGoogle;
    }
  | { type: "CONTROLER"; id: string; ficheId: string; postId: string }
  | { type: "LIRE_FICHES" }
  | TravailAvis
  | TravailProfil;

/** Le prochain travail de l'extension, un seul à la fois. `cibleIds` (essais) : ne regarder que ces cibles. */
/** `avecAvis` : l'extension sait lire et répondre aux avis (version 1.1 et suivantes). */
/** `avecProfil` : l'extension sait lire et modifier les fiches (version 1.2 et suivantes, section 67). */
export async function prendreTravailChrome(
  maintenant: Date = new Date(),
  cibleIds?: readonly string[],
  sansListe = false,
  avecAvis = false,
  avecProfil = false,
): Promise<TravailChrome | null> {
  const t = maintenant.getTime();
  if (!cibleIds) await prisma.reglage.deleteMany({ where: { cle: { startsWith: PREFIXE }, updatedAt: { lt: new Date(t - 60 * JOUR) } } });
  const lignes = await prisma.reglage.findMany({ where: { cle: { startsWith: PREFIXE } }, select: { cle: true, valeur: true } });
  const file: Range[] = [];
  for (const ligne of lignes) {
    const lu = lire(ligne.cle, ligne.valeur);
    if (!lu || (cibleIds && !cibleIds.includes(lu.t.cibleId))) continue;
    const suivi = await rattraper(lu, t);
    if (suivi) file.push(suivi);
  }
  // Un seul post à la fois dans Chrome.
  if (file.some((r) => r.t.etat === "pris")) return null;
  file.sort((a, b) => a.t.date.localeCompare(b.t.date));

  for (const r of file) {
    if (r.t.etat !== "attente") continue;
    const date = Date.parse(r.t.date);
    const enAvance = date - t > MARGE_PROGRAMMATION;
    if (!enAvance && (date > t || t > date + RETARD_MAX)) continue;
    if (!(await toujoursVoulu(r))) continue;
    if (!(await changer(r, { etat: "pris", prises: r.t.prises + 1, prisLe: maintenant.toISOString(), accordLe: null }))) continue;
    return { type: "PUBLIER", id: r.id, ficheId: r.t.ficheId, aBlanc: r.t.aBlanc, programmerPour: enAvance ? r.t.dateLocale : null, post: r.t.post };
  }
  for (const r of file) {
    if (r.t.etat !== "programme" || !r.t.postId) continue;
    const date = Date.parse(r.t.date);
    if (!r.t.retraitDemande && (t < date + 3 * MINUTE || t > date + CONFIRMATION_FICHE_GOOGLE_MINUTES * MINUTE)) continue;
    if (r.t.controleLe && t - Date.parse(r.t.controleLe) < PAS_CONTROLE) continue;
    if (!(await changer(r, { controleLe: maintenant.toISOString() }))) continue;
    return { type: "CONTROLER", id: r.id, ficheId: r.t.ficheId, postId: r.t.postId };
  }
  if (cibleIds) return null;
  if (!sansListe && (await listeARelire(maintenant))) return { type: "LIRE_FICHES" };
  // Les avis passent après les posts (section 61), les fiches elles-mêmes en dernier (section 67).
  const avis = avecAvis ? await prochainTravailAvis(maintenant) : null;
  if (avis) return avis;
  return avecProfil ? prochainTravailProfil(maintenant) : null;
}

/** Dernière question avant le clic sur « Post ». Faux : l'extension ferme la page sans envoyer. */
export async function accorderEnvoi(id: string, maintenant: Date = new Date()): Promise<boolean> {
  const r = await trouver(id);
  if (!r || r.t.etat !== "pris" || r.t.accordLe || r.t.aBlanc) return false;
  if (maintenant.getTime() - Date.parse(r.t.prisLe ?? r.t.date) >= BAIL) return false;
  const voulu = await toujoursVoulu(r);
  if (!voulu || voulu.aBlanc || (await modePublicationActif()) !== "reel") return false;
  return (await changer(r, { accordLe: maintenant.toISOString() })) !== null;
}

export const SchemaResultatChrome = z.object({
  id: z.string().min(3).max(120),
  issue: z.enum(["a_blanc", "programme", "echec", "intervention", "a_verifier", "en_ligne", "en_attente", "absent", "refuse"]),
  postId: z.string().regex(/^\d{6,25}$/).nullish(),
  message: z.string().trim().max(600).nullish(),
});

/** Range ce que l'extension a fait ou vu. Faux si ce travail n'attendait plus ce résultat. */
export async function rendreResultatChrome(saisie: z.infer<typeof SchemaResultatChrome>): Promise<boolean> {
  const r = await trouver(saisie.id);
  if (!r) return false;
  const message = saisie.message || null;

  if (r.t.etat === "programme") {
    switch (saisie.issue) {
      case "en_ligne":
        return (await changer(r, { etat: "publie" })) !== null;
      case "absent":
        return (await changer(r, { etat: "absent" })) !== null;
      case "refuse":
        return (await changer(r, { etat: "echec", message: message ?? "Google a refusé ce post. Ouvre la fiche pour lire son explication." })) !== null;
      default:
        return false; // Toujours en attente chez Google : on recontrôlera.
    }
  }
  // Un résultat sûr arrivé après la fin du délai rétablit un envoi « à vérifier ».
  if (r.t.etat !== "pris" && !(r.t.etat === "a_verifier" && saisie.issue === "programme")) return false;
  switch (saisie.issue) {
    case "programme":
      if (!r.t.accordLe || !saisie.postId) return false;
      return (await changer(r, { etat: "programme", postId: saisie.postId, message: null })) !== null;
    case "a_blanc":
      return (await changer(r, { etat: "a_blanc" })) !== null;
    case "echec":
    case "intervention":
    case "a_verifier":
      // Après l'accord, plus rien ne permet d'affirmer que rien n'est parti.
      return (await changer(r, r.t.accordLe ? { etat: "a_verifier", message: saisie.issue === "a_verifier" ? message : null } : { etat: saisie.issue, message })) !== null;
    default:
      return false;
  }
}
