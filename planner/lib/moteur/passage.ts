/**
 * Un passage du moteur de publication (contrat, section 6).
 *
 * La base est la seule file d'attente. Dans l'ordre :
 *   1. alerte des validations en retard (une fois par publication) ;
 *   2. reprise des baux expirés, puis prise des cibles dues en UNE requête
 *      (`FOR UPDATE OF cible, publication SKIP LOCKED`), bail de 5 minutes ;
 *   3. appel du fournisseur HORS transaction, puis enregistrement du résultat
 *      dans une transaction courte ;
 *   4. suivi des cibles « envoyées » auprès du fournisseur ;
 *   5. statut de chaque publication recalculé dans la transaction qui change
 *      une de ses cibles ;
 *   6. alerte d'échec (une fois par publication) ;
 *   7. une ligne `PassageMoteur`.
 *
 * Ce qui tient la route sous concurrence :
 * - une cible n'est prise que par un passage : la requête de prise verrouille
 *   la cible ET sa publication, saute ce qui est déjà verrouillé, et PostgreSQL
 *   relit la publication avant de la retenir (une validation retirée à
 *   l'instant n'est donc pas prise) ;
 * - avant d'appeler le fournisseur, le passage vérifie qu'il tient toujours le
 *   bail (même numéro d'essai, bail non expiré) et le prolonge ;
 * - un résultat n'est écrit que si la cible est toujours celle qu'on a prise ;
 * - entre deux essais, la cible reste en PREPARATION avec `prochaineTentativeLe`
 *   (le contenu reste verrouillé : API interne, note 21.4) ;
 * - un bail expiré n'est jamais suivi d'un renvoi à l'aveugle : vérification
 *   si un identifiant distant existe, sinon échec « à vérifier ».
 *
 * Un échec de fournisseur ne remonte jamais : il devient une nouvelle
 * tentative ou une cible en échec, et les autres cibles continuent.
 */
import { Fournisseur, Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import {
  CODE_A_VERIFIER,
  CODE_FENETRE_ECHEC,
  ErreurFournisseur,
  type FournisseurPublication,
  type ResultatPublication,
  type ResultatVerification,
} from "@planner/lib/fournisseurs/types";
import type { ActionEvenement } from "@planner/lib/labels";
import type { ModePublication } from "@planner/lib/mode";
import { alerterEchecs, alerterValidationsEnRetard } from "@planner/lib/moteur/alertes";
import {
  BAIL_MINUTES,
  BUDGET_MS,
  DELAI_CONFIRMATION_MINUTES,
  delaiAvantReprise,
  INTERVALLE_SUIVI_SECONDES,
  JOURS_DE_JOURNAL,
  LIMITE_MAX,
  LIMITE_PAR_DEFAUT,
  LIMITE_SUIVI,
  TENTATIVES_MAX,
} from "@planner/lib/moteur/constantes";
import { chargerCible, type CibleChargee } from "@planner/lib/moteur/contexte";
import { filtreMarques, instantSql } from "@planner/lib/moteur/sql";
import { recalculerStatut, type Tx } from "@planner/lib/publications/workflow";
import { fenetreDeRelais } from "@planner/lib/poste/relais";
import { demandeLaFenetre, lireOptions, RESEAUX } from "@planner/lib/reseaux";

// Les types du contrat vivent ici ; lib/moteur/index.ts les ré-exporte tels quels.

export interface OptionsPassage {
  /** D'où vient l'appel. Défaut : « cron ». */
  source?: "cron" | "manuel" | "test";
  /** Instant de référence (tests). Défaut : maintenant. */
  maintenant?: Date;
  /** Limite le passage à ces clients (tests : ne jamais toucher aux autres données). */
  marqueIds?: string[];
  /** Nombre maximal de cibles prises par passage. */
  limite?: number;
}

export interface ResumePassage {
  passageId: string;
  source: string;
  mode: ModePublication;
  ciblesPrises: number;
  publiees: number;
  /** Remises au fournisseur, en attente de confirmation. */
  envoyees: number;
  aPublierManuellement: number;
  erreurs: number;
  /** Erreurs passagères qui seront retentées. */
  reprises: number;
  alertesRetard: number;
  alertesEchec: number;
  dureeMs: number;
  message: string | null;
}

/** Ce dont un passage dépend, remplaçable dans les tests. */
export interface Dependances {
  mode: ModePublication;
  /** Fournisseur pour ENVOYER sur un canal (garde-fou du mode compris). */
  fournisseurPour(canal: { fournisseur: Fournisseur }, mode: ModePublication): FournisseurPublication;
  /** Fournisseur déjà utilisé par une cible (suivi, bail expiré). */
  fournisseurParId(id: Fournisseur): FournisseurPublication;
  /** Temps de travail du passage, en millisecondes. Défaut : BUDGET_MS. */
  budgetMs?: number;
  /** Restreint les destinataires des alertes (tests : ne jamais écrire aux comptes des autres). */
  destinataireAutorise?: (email: string) => boolean;
}

interface Compteurs {
  ciblesPrises: number;
  publiees: number;
  envoyees: number;
  aPublierManuellement: number;
  erreurs: number;
  reprises: number;
  alertesRetard: number;
  alertesEchec: number;
}

interface Passage {
  deps: Dependances;
  mode: ModePublication;
  marqueIds: readonly string[] | undefined;
  limite: number;
  /** Instant de début du passage (celui des tests, ou l'heure réelle). */
  maintenant: Date;
  /** Horloge du passage : part de `maintenant` et avance avec le temps réel. */
  instant(): Date;
  /** Fin du bail pour une prise faite à l'instant. */
  bail(): Date;
  tempsEcoule(): boolean;
  compteurs: Compteurs;
  remarques: string[];
}

/** Une cible prise par ce passage. `tentative` identifie la prise : c'est notre preuve de bail. */
interface Prise {
  id: string;
  publicationId: string;
  tentative: number;
}

const OPTIONS_TRANSACTION = { maxWait: 10_000, timeout: 20_000 } as const;
const MINUTE = 60_000;

function messageAVerifier(reseau: keyof typeof RESEAUX): string {
  return `L'envoi a été interrompu avant qu'on sache s'il était arrivé. Regarde ${RESEAUX[reseau].sur} si la publication est en ligne : si elle l'est, n'y touche plus ; sinon, relance l'envoi. Relancer sans vérifier pourrait la publier deux fois.`;
}

async function journal(
  tx: Tx,
  action: ActionEvenement,
  ou: { publicationId: string; marqueId: string },
  detail: Prisma.InputJsonObject,
): Promise<void> {
  await tx.evenement.create({
    data: { publicationId: ou.publicationId, marqueId: ou.marqueId, action, detail },
  });
}

/** Fait un travail en base, en réessayant deux fois : un résultat de fournisseur ne doit pas se perdre pour un incident bref. */
async function avecReprise<T>(travail: () => Promise<T>): Promise<T> {
  let derniere: unknown;
  for (let essai = 0; essai < 3; essai += 1) {
    try {
      return await travail();
    } catch (erreur) {
      derniere = erreur;
      await new Promise((r) => setTimeout(r, 150 * (essai + 1)));
    }
  }
  throw derniere;
}

/**
 * Verrouille la publication puis la cible (même ordre que le workflow : pas
 * d'interblocage) et relit la cible. Deux cibles d'une même publication
 * enregistrées en même temps passent donc l'une après l'autre, et le statut
 * recalculé voit toujours les deux.
 */
async function verrouillerCible(tx: Tx, publicationId: string, cibleId: string) {
  await tx.$queryRaw`SELECT id FROM publications WHERE id = ${publicationId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM cibles WHERE id = ${cibleId} FOR UPDATE`;
  return tx.cible.findUnique({
    where: { id: cibleId },
    select: {
      id: true,
      statut: true,
      tentatives: true,
      verrouJusqua: true,
      erreurCode: true,
      idExterne: true,
      envoyeLe: true,
    },
  });
}

function detailCible(c: CibleChargee, fournisseur: Fournisseur): Prisma.InputJsonObject {
  return {
    cibleId: c.ctx.cible.id,
    reseau: c.ctx.canal.reseau,
    canal: c.ctx.canal.libelle,
    fournisseur,
  };
}

// ───────────────────────── Étape 2 : baux expirés ─────────────────────────

/**
 * Cibles en préparation dont le bail est expiré : un passage s'est arrêté
 * entre la prise et l'enregistrement. On ne renvoie jamais à l'aveugle.
 */
async function reprendreBauxExpires(p: Passage): Promise<void> {
  const t = instantSql(p.maintenant);
  const lignes = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    UPDATE cibles AS x
    SET "verrouJusqua" = ${instantSql(p.bail())}, "updatedAt" = ${t}
    WHERE x.id IN (
      SELECT c.id
      FROM cibles c
      JOIN publications p ON p.id = c."publicationId"
      WHERE c.statut = 'PREPARATION'
        AND c."verrouJusqua" IS NOT NULL
        AND c."verrouJusqua" <= ${t}
        ${filtreMarques(p.marqueIds, "p")}
      ORDER BY c."verrouJusqua" ASC
      LIMIT ${LIMITE_SUIVI}
      FOR UPDATE OF c SKIP LOCKED
    )
    RETURNING x.id
  `);

  for (const { id } of lignes) {
    try {
      const c = await chargerCible(id, { mode: p.mode, maintenant: p.instant() });
      if (!c) continue;
      const fournisseurId = c.fournisseurFige ?? fournisseurDeLaCible(p, c.ctx.canal).id;
      const fournisseur = p.deps.fournisseurParId(fournisseurId);

      const enEchec = await avecReprise(() =>
        prisma.$transaction(async (tx): Promise<boolean> => {
          const ligne = await verrouillerCible(tx, c.publicationId, id);
          if (!ligne || ligne.statut !== "PREPARATION" || ligne.verrouJusqua === null) return false;
          let echec = false;
          const ou = { publicationId: c.publicationId, marqueId: c.marqueId };

          if (ligne.idExterne) {
            // Le fournisseur l'a reçue : le suivi (étape 4) dira où elle en est.
            await tx.cible.update({
              where: { id },
              data: {
                statut: "ENVOYE",
                envoyeLe: ligne.envoyeLe ?? p.instant(),
                verrouJusqua: null,
                prochaineTentativeLe: null,
              },
            });
            await journal(tx, "cible.envoyee", ou, {
              ...detailCible(c, fournisseurId),
              reprise: true,
            });
          } else if (fournisseur.repriseSansRisque) {
            // Rien n'a pu sortir avec ce fournisseur : on reprend simplement.
            await tx.cible.update({
              where: { id },
              data: { verrouJusqua: null, prochaineTentativeLe: p.maintenant },
            });
            return false;
          } else {
            const message = messageAVerifier(c.ctx.canal.reseau);
            await tx.cible.update({
              where: { id },
              data: {
                statut: "ERREUR",
                erreur: message,
                erreurCode: CODE_A_VERIFIER,
                verrouJusqua: null,
                prochaineTentativeLe: null,
              },
            });
            await journal(tx, "cible.erreur", ou, {
              ...detailCible(c, fournisseurId),
              code: CODE_A_VERIFIER,
              message,
              tentative: ligne.tentatives,
            });
            echec = true;
          }
          await recalculerStatut(tx, c.publicationId);
          return echec;
        }, OPTIONS_TRANSACTION),
      );
      if (enEchec) p.compteurs.erreurs += 1;
    } catch (erreur) {
      console.error("[moteur] reprise d'un bail expiré impossible", erreur);
      p.remarques.push("Un envoi interrompu n'a pas pu être repris : il le sera au prochain passage.");
    }
  }
}

// ───────────────────────── Étape 2 : prise des cibles dues ─────────────────────────

/** Fournisseur qui envoie cette cible : toujours celui du canal. */
function fournisseurDeLaCible(p: Passage, canal: { fournisseur: Fournisseur }): FournisseurPublication {
  return p.deps.fournisseurPour({ fournisseur: canal.fournisseur }, p.mode);
}

/** Délai de préparation selon le fournisseur réglé sur le canal (et son réseau, s'il a le sien), en SQL. */
function delaiPreparationSql(p: Passage): Prisma.Sql {
  const entier = (minutes: number) => (Number.isFinite(minutes) ? Math.max(0, Math.trunc(minutes)) : 0);
  // `f` et `reseau` viennent des énumérations Prisma, les délais sont des nombres : rien de saisi par quelqu'un.
  const cas = Object.values(Fournisseur).flatMap((f) => {
    const fournisseur = p.deps.fournisseurPour({ fournisseur: f }, p.mode);
    return [
      ...Object.entries(fournisseur.delaisParReseau ?? {}).map(
        ([reseau, d]) => `WHEN k.fournisseur::text = '${f}' AND k.reseau::text = '${reseau}' THEN ${entier(d.preparationMinutes)}`,
      ),
      `WHEN k.fournisseur::text = '${f}' THEN ${entier(fournisseur.delaiPreparationMinutes)}`,
    ];
  });
  return Prisma.raw(`(CASE ${cas.join(" ")} ELSE 0 END)`);
}

async function prendreCibles(p: Passage): Promise<Prise[]> {
  const t = instantSql(p.maintenant);
  return prisma.$transaction(async (tx) => {
    const lignes = await tx.$queryRaw<{ id: string; publicationId: string; tentatives: number }[]>(
      Prisma.sql`
        WITH dues AS (
          SELECT c.id
          FROM cibles c
          JOIN publications p ON p.id = c."publicationId"
          JOIN canaux k ON k.id = c."canalId"
          WHERE p.statut IN ('PROGRAMME', 'EN_COURS')
            AND p.validation IN ('NON_REQUISE', 'APPROUVEE')
            AND p."dateProgrammee" IS NOT NULL
            AND (
              (
                c.statut = 'EN_ATTENTE'
                AND p."dateProgrammee" <= ${t} + make_interval(mins => ${delaiPreparationSql(p)})
              )
              OR (
                c.statut = 'PREPARATION'
                AND c."verrouJusqua" IS NULL
                AND c."prochaineTentativeLe" IS NOT NULL
              )
            )
            AND (c."prochaineTentativeLe" IS NULL OR c."prochaineTentativeLe" <= ${t})
            AND (c."verrouJusqua" IS NULL OR c."verrouJusqua" <= ${t})
            ${filtreMarques(p.marqueIds, "p")}
          ORDER BY p."dateProgrammee" ASC, c.id ASC
          LIMIT ${p.limite}
          FOR UPDATE OF c, p SKIP LOCKED
        )
        UPDATE cibles AS x
        SET statut = 'PREPARATION',
            "verrouJusqua" = ${instantSql(p.bail())},
            tentatives = x.tentatives + 1,
            "prochaineTentativeLe" = NULL,
            "updatedAt" = ${t}
        FROM dues
        WHERE x.id = dues.id
        RETURNING x.id, x."publicationId", x.tentatives
      `,
    );
    if (lignes.length === 0) return [];

    const ids = lignes.map((l) => l.id);
    const cibles = await tx.cible.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        publicationId: true,
        tentatives: true,
        options: true,
        format: true,
        canal: { select: { id: true, reseau: true, libelle: true, fournisseur: true, sousType: true } },
        publication: { select: { marqueId: true } },
      },
    });

    // Fournisseur effectif, figé au moment de la prise (garde-fou du mode compris).
    const parFournisseur = new Map<Fournisseur, string[]>();
    for (const c of cibles) {
      // Un compte sur Meta part par sa fenêtre (ou celle du client) quand un réglage le demande (lib/poste/relais.ts).
      const relayee =
        demandeLaFenetre(c.canal, c.format, lireOptions(c.options)) &&
        (await fenetreDeRelais(c.publication.marqueId, c.canal.reseau, tx, c.canal.id)) !== null;
      const effectif = fournisseurDeLaCible(p, relayee ? { fournisseur: Fournisseur.NAVIGATEUR } : c.canal).id;
      parFournisseur.set(effectif, [...(parFournisseur.get(effectif) ?? []), c.id]);
      if (c.tentatives === 1) {
        await journal(
          tx,
          "cible.preparation",
          { publicationId: c.publicationId, marqueId: c.publication.marqueId },
          { cibleId: c.id, reseau: c.canal.reseau, canal: c.canal.libelle, fournisseur: effectif },
        );
      }
    }
    for (const [fournisseur, liste] of parFournisseur) {
      await tx.cible.updateMany({ where: { id: { in: liste } }, data: { fournisseur } });
    }
    for (const publicationId of new Set(cibles.map((c) => c.publicationId))) {
      await recalculerStatut(tx, publicationId);
    }

    return lignes
      .map((l) => ({ id: l.id, publicationId: l.publicationId, tentative: Number(l.tentatives) }))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
  }, { maxWait: 10_000, timeout: 30_000 });
}

/** Rend une cible prise mais non traitée (temps écoulé) : elle repartira au prochain passage, sans essai compté. */
async function rendreCible(p: Passage, prise: Prise): Promise<void> {
  await prisma.cible.updateMany({
    where: {
      id: prise.id,
      statut: "PREPARATION",
      tentatives: prise.tentative,
      verrouJusqua: { not: null },
    },
    data: {
      verrouJusqua: null,
      prochaineTentativeLe: p.instant(),
      tentatives: { decrement: 1 },
    },
  });
}

// ───────────────────────── Étape 3 : appel du fournisseur ─────────────────────────

type Issue =
  | { type: "resultat"; resultat: ResultatPublication }
  | { type: "echec"; code: string; definitive: boolean; messageClair: string; detail: string | null };

async function appelerFournisseur(
  c: CibleChargee,
  fournisseur: FournisseurPublication,
): Promise<Issue> {
  try {
    if (!fournisseur.reseaux.includes(c.ctx.canal.reseau)) {
      throw new ErreurFournisseur({
        code: "RESEAU_NON_PRIS_EN_CHARGE",
        definitive: true,
        messageClair: `${fournisseur.nom} ne publie pas ${RESEAUX[c.ctx.canal.reseau].sur}. Passe ce canal en publication à la main, puis relance l'envoi.`,
      });
    }
    return { type: "resultat", resultat: await fournisseur.publier(c.ctx) };
  } catch (erreur) {
    if (erreur instanceof ErreurFournisseur) {
      return {
        type: "echec",
        code: erreur.code,
        definitive: erreur.definitive,
        messageClair: erreur.messageClair,
        detail: erreur.detail,
      };
    }
    // Panne inattendue : on ne sait pas si quelque chose est parti.
    console.error(`[moteur] panne inattendue du fournisseur ${fournisseur.id}`, erreur);
    if (fournisseur.repriseSansRisque) {
      return {
        type: "echec",
        code: "PANNE_INATTENDUE",
        definitive: false,
        messageClair:
          "Une panne inattendue a interrompu l'envoi. Un nouvel essai aura lieu tout seul dans quelques minutes.",
        detail: null,
      };
    }
    return {
      type: "echec",
      code: CODE_A_VERIFIER,
      definitive: true,
      messageClair: messageAVerifier(c.ctx.canal.reseau),
      detail: null,
    };
  }
}

/** Le compteur du résumé qu'un enregistrement fait avancer ; null si rien n'a été écrit. */
type Effet = "publiees" | "envoyees" | "aPublierManuellement" | "erreurs" | "reprises" | null;

async function enregistrerIssue(
  p: Passage,
  prise: Prise,
  c: CibleChargee,
  fournisseur: FournisseurPublication,
  issue: Issue,
): Promise<Effet> {
  const id = prise.id;
  const ou = { publicationId: c.publicationId, marqueId: c.marqueId };
  const base = detailCible(c, fournisseur.id);

  return prisma.$transaction(async (tx): Promise<Effet> => {
    const ligne = await verrouillerCible(tx, c.publicationId, id);
    if (!ligne) return null;
    let effet: Effet = null;
    const aNous =
      ligne.statut === "PREPARATION" &&
      ligne.tentatives === prise.tentative &&
      ligne.verrouJusqua !== null;
    // Bail perdu entre-temps et cible déclarée « à vérifier » : un résultat sûr la rétablit.
    const aRetablir =
      issue.type === "resultat" &&
      ligne.statut === "ERREUR" &&
      ligne.erreurCode === CODE_A_VERIFIER &&
      ligne.tentatives === prise.tentative;
    if (!aNous && !aRetablir) {
      console.error(`[moteur] résultat ignoré pour la cible ${id} : elle n'appartient plus à ce passage`);
      p.remarques.push("Un résultat est arrivé trop tard pour être enregistré : vérifie les publications en cours.");
      return null;
    }
    const instant = p.instant();
    const libere = { verrouJusqua: null, prochaineTentativeLe: null };

    if (issue.type === "resultat") {
      const r = issue.resultat;
      if (r.statut === "PUBLIE") {
        await tx.cible.update({
          where: { id },
          data: {
            ...libere,
            statut: "PUBLIE",
            idExterne: r.idExterne ?? ligne.idExterne,
            urlPublique: r.urlPublique ?? null,
            envoyeLe: ligne.envoyeLe ?? instant,
            publieLe: instant,
            erreur: null,
            erreurCode: null,
          },
        });
        await journal(tx, "cible.publiee", ou, {
          ...base,
          ...(r.urlPublique ? { urlPublique: r.urlPublique } : {}),
          ...(r.note ? { note: r.note } : {}),
        });
        effet = "publiees";
      } else if (r.statut === "ENVOYE") {
        await tx.cible.update({
          where: { id },
          data: {
            statut: "ENVOYE",
            idExterne: r.idExterne,
            envoyeLe: ligne.envoyeLe ?? instant,
            verrouJusqua: null,
            prochaineTentativeLe:
              r.verifierApres ?? new Date(instant.getTime() + INTERVALLE_SUIVI_SECONDES * 1000),
            erreur: null,
            erreurCode: null,
          },
        });
        await journal(tx, "cible.envoyee", ou, { ...base, ...(r.note ? { note: r.note } : {}) });
        effet = "envoyees";
      } else {
        await tx.cible.update({
          where: { id },
          data: {
            ...libere,
            statut: "A_PUBLIER_MANUELLEMENT",
            idExterne: r.idExterne ?? ligne.idExterne,
            envoyeLe: ligne.envoyeLe ?? instant,
            // La note dit à la personne quoi faire ; elle s'efface quand la cible est marquée publiée.
            erreur: r.note ?? null,
            erreurCode: r.note ? (r.codeNote ?? "NOTE") : null,
          },
        });
        await journal(tx, "cible.a_publier_manuellement", ou, {
          ...base,
          ...(r.note ? { note: r.note } : {}),
          ...(r.codeNote ? { code: r.codeNote } : {}),
        });
        effet = "aPublierManuellement";
      }
    } else {
      const attente = issue.definitive ? null : delaiAvantReprise(prise.tentative);
      if (attente !== null) {
        const prochaine = new Date(instant.getTime() + attente * MINUTE);
        // La cible reste en PREPARATION : le contenu reste verrouillé entre deux essais.
        await tx.cible.update({
          where: { id },
          data: {
            verrouJusqua: null,
            prochaineTentativeLe: prochaine,
            erreur: issue.messageClair,
            erreurCode: issue.code,
          },
        });
        await journal(tx, "cible.nouvelle_tentative", ou, {
          ...base,
          code: issue.code,
          message: issue.messageClair,
          tentative: prise.tentative,
          prochaineTentativeLe: prochaine.toISOString(),
          ...(issue.detail ? { brut: issue.detail } : {}),
        });
        effet = "reprises";
      } else {
        const message = issue.definitive
          ? issue.messageClair
          : `${issue.messageClair.replace(/\s*Un nouvel essai aura lieu[^.]*\./, "")} Le moteur a essayé ${TENTATIVES_MAX} fois sans succès : relance l'envoi quand tu veux réessayer.`.trim();
        await tx.cible.update({
          where: { id },
          data: { ...libere, statut: "ERREUR", erreur: message, erreurCode: issue.code },
        });
        await journal(tx, "cible.erreur", ou, {
          ...base,
          code: issue.code,
          message,
          tentative: prise.tentative,
          ...(issue.detail ? { brut: issue.detail } : {}),
        });
        effet = "erreurs";
      }
    }
    await recalculerStatut(tx, c.publicationId);
    return effet;
  }, OPTIONS_TRANSACTION);
}

async function traiterCible(p: Passage, prise: Prise): Promise<void> {
  const c = await chargerCible(prise.id, { mode: p.mode, maintenant: p.instant() });
  if (!c) return;

  // Preuve de bail : même essai, bail encore valable. On le prolonge avant d'appeler le fournisseur.
  const tenu = await prisma.cible.updateMany({
    where: {
      id: prise.id,
      statut: "PREPARATION",
      tentatives: prise.tentative,
      verrouJusqua: { gt: p.instant() },
    },
    data: { verrouJusqua: p.bail() },
  });
  if (tenu.count === 0) {
    p.remarques.push("Un envoi a été laissé de côté : un autre passage s'en occupe déjà.");
    return;
  }

  // La voie figée à la prise l'emporte quand c'est un relais par la fenêtre.
  const fournisseur = fournisseurDeLaCible(
    p,
    c.fournisseurFige === Fournisseur.NAVIGATEUR ? { fournisseur: Fournisseur.NAVIGATEUR } : c.ctx.canal,
  );
  const issue = await appelerFournisseur(c, fournisseur);
  const effet = await avecReprise(() => enregistrerIssue(p, prise, c, fournisseur, issue));
  if (effet) p.compteurs[effet] += 1;
}

// ───────────────────────── Étape 4 : suivi des cibles envoyées ─────────────────────────

async function suivreEnvois(p: Passage): Promise<void> {
  const t = instantSql(p.maintenant);
  const lignes = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    UPDATE cibles AS x
    SET "verrouJusqua" = ${instantSql(p.bail())}, "updatedAt" = ${t}
    WHERE x.id IN (
      SELECT c.id
      FROM cibles c
      JOIN publications p ON p.id = c."publicationId"
      WHERE c.statut = 'ENVOYE'
        AND (c."verrouJusqua" IS NULL OR c."verrouJusqua" <= ${t})
        AND (c."prochaineTentativeLe" IS NULL OR c."prochaineTentativeLe" <= ${t})
        ${filtreMarques(p.marqueIds, "p")}
      ORDER BY c."prochaineTentativeLe" ASC NULLS FIRST, c.id ASC
      LIMIT ${LIMITE_SUIVI}
      FOR UPDATE OF c SKIP LOCKED
    )
    RETURNING x.id
  `);

  for (const { id } of lignes) {
    try {
      if (p.tempsEcoule()) {
        await prisma.cible.updateMany({
          where: { id, statut: "ENVOYE" },
          data: { verrouJusqua: null },
        });
        continue;
      }
      const c = await chargerCible(id, { mode: p.mode, maintenant: p.instant() });
      if (!c) continue;
      const fournisseurId = c.fournisseurFige ?? c.ctx.canal.fournisseur;
      const fournisseur = p.deps.fournisseurParId(fournisseurId);

      let verification: ResultatVerification = { statut: "EN_ATTENTE" };
      if (fournisseur.verifier && c.ctx.cible.idExterne) {
        try {
          verification = await fournisseur.verifier(c.ctx);
        } catch (erreur) {
          // Le suivi a échoué, pas la publication : on redemandera au prochain passage.
          if (!(erreur instanceof ErreurFournisseur)) {
            console.error(`[moteur] suivi impossible auprès de ${fournisseur.id}`, erreur);
          }
        }
      }

      // Sans nouvelle longtemps après l'heure prévue : on ne laisse pas « en cours » sans fin.
      const reference = Math.max(
        c.dateProgrammee?.getTime() ?? 0,
        c.envoyeLe?.getTime() ?? 0,
      );
      const sansNouvelle =
        verification.statut === "EN_ATTENTE" &&
        p.instant().getTime() >
          reference +
            (fournisseur.delaisParReseau?.[c.ctx.canal.reseau]?.confirmationMinutes ?? DELAI_CONFIRMATION_MINUTES) * MINUTE;

      const effet = await avecReprise(() =>
        prisma.$transaction(async (tx): Promise<Effet> => {
          const ligne = await verrouillerCible(tx, c.publicationId, id);
          if (!ligne || ligne.statut !== "ENVOYE") return null;
          let effet: Effet = null;
          const ou = { publicationId: c.publicationId, marqueId: c.marqueId };
          const base = detailCible(c, fournisseurId);
          const instant = p.instant();
          const libere = { verrouJusqua: null, prochaineTentativeLe: null };

          if (verification.statut === "PUBLIE") {
            await tx.cible.update({
              where: { id },
              data: {
                ...libere,
                statut: "PUBLIE",
                publieLe: instant,
                urlPublique: verification.urlPublique ?? null,
                erreur: null,
                erreurCode: null,
              },
            });
            await journal(tx, "cible.publiee", ou, {
              ...base,
              ...(verification.urlPublique ? { urlPublique: verification.urlPublique } : {}),
              ...(verification.note ? { note: verification.note } : {}),
            });
            effet = "publiees";
          } else if (verification.statut === "A_PUBLIER_MANUELLEMENT") {
            await tx.cible.update({
              where: { id },
              data: {
                ...libere,
                statut: "A_PUBLIER_MANUELLEMENT",
                erreur: verification.note,
                erreurCode: verification.codeNote ?? "NOTE",
              },
            });
            await journal(tx, "cible.a_publier_manuellement", ou, {
              ...base,
              note: verification.note,
              ...(verification.codeNote ? { code: verification.codeNote } : {}),
            });
            effet = "aPublierManuellement";
          } else if (
            verification.statut === "ERREUR" &&
            verification.code === CODE_FENETRE_ECHEC &&
            (await premierEchecDeFenetre(tx, id))
          ) {
            // Rien n'est parti : une seule nouvelle tentative, quelques minutes plus tard, avant d'appeler l'équipe
            // (et avant de couper « Publier tout seul », qui ne voit que les envois en échec).
            await rangerTravauxTermines(tx, id);
            await tx.cible.update({
              where: { id },
              data: {
                statut: "EN_ATTENTE",
                tentatives: 0,
                verrouJusqua: null,
                prochaineTentativeLe: new Date(instant.getTime() + REESSAI_FENETRE_MINUTES * MINUTE),
                idExterne: null,
                envoyeLe: null,
                erreur: null,
                erreurCode: null,
              },
            });
            await journal(tx, "cible.nouvelle_tentative", ou, {
              ...base,
              code: verification.code,
              note: `La fenêtre n'a pas pu faire l'envoi, rien n'est parti. Nouvel essai automatique dans ${REESSAI_FENETRE_MINUTES} minutes.`,
              message: verification.messageClair,
            });
          } else if (verification.statut === "ERREUR" || sansNouvelle) {
            const code = verification.statut === "ERREUR" ? verification.code : CODE_A_VERIFIER;
            const message =
              verification.statut === "ERREUR"
                ? verification.messageClair
                : `${fournisseur.nom} n'a toujours pas confirmé la mise en ligne, longtemps après l'heure prévue. Regarde ${RESEAUX[c.ctx.canal.reseau].sur} et dans ${fournisseur.nom} si la publication est partie : si oui, n'y touche plus ; sinon, relance l'envoi. Relancer sans vérifier pourrait la publier deux fois.`;
            await tx.cible.update({
              where: { id },
              data: { ...libere, statut: "ERREUR", erreur: message, erreurCode: code },
            });
            await journal(tx, "cible.erreur", ou, {
              ...base,
              code,
              message,
              ...(verification.statut === "ERREUR" && verification.detail
                ? { brut: verification.detail }
                : {}),
            });
            effet = "erreurs";
          } else {
            await tx.cible.update({
              where: { id },
              data: {
                verrouJusqua: null,
                ...(verification.statut === "EN_ATTENTE" && verification.codeNote ? { erreurCode: verification.codeNote } : {}),
                prochaineTentativeLe:
                  (verification.statut === "EN_ATTENTE" && verification.verifierApres) ||
                  new Date(instant.getTime() + INTERVALLE_SUIVI_SECONDES * 1000),
              },
            });
            return null;
          }
          await recalculerStatut(tx, c.publicationId);
          return effet;
        }, OPTIONS_TRANSACTION),
      );
      if (effet) p.compteurs[effet] += 1;
    } catch (erreur) {
      console.error("[moteur] suivi d'un envoi impossible", erreur);
      p.remarques.push("Le suivi d'un envoi n'a pas abouti : il sera refait au prochain passage.");
    }
  }
}

/** Délai avant la seconde tentative d'un envoi que la fenêtre n'a pas pu faire. */
const REESSAI_FENETRE_MINUTES = 5;

/** Vrai si cet envoi n'a encore connu aucun autre travail de fenêtre (ni relance de l'équipe, ni nouvel essai). */
async function premierEchecDeFenetre(tx: Tx, cibleId: string): Promise<boolean> {
  return (await tx.travailPoste.count({ where: { cibleId } })) === 1;
}

/**
 * Range les travaux de fenêtre terminés de cet envoi sous un rang négatif, comme une relance de l'équipe
 * (`relancerCible`) : le nouvel essai crée alors un travail neuf au lieu de retomber sur l'ancien.
 */
async function rangerTravauxTermines(tx: Tx, cibleId: string): Promise<void> {
  const anciens = await tx.travailPoste.findMany({ where: { cibleId }, select: { id: true, tentative: true }, orderBy: { createdAt: "asc" } });
  let rang = Math.min(0, ...anciens.map((t) => t.tentative)) - 1;
  for (const ancien of anciens) {
    if (ancien.tentative < 0) continue;
    await tx.travailPoste.update({ where: { id: ancien.id }, data: { tentative: rang } });
    rang -= 1;
  }
}

// ───────────────────────── Le passage ─────────────────────────

/** Exécute une étape sans jamais laisser son échec arrêter les suivantes. */
async function etape(p: Passage, nom: string, travail: () => Promise<void>): Promise<void> {
  try {
    await travail();
  } catch (erreur) {
    console.error(`[moteur] étape « ${nom} » en échec`, erreur);
    p.remarques.push(`L'étape « ${nom} » n'a pas abouti : elle sera refaite au prochain passage.`);
  }
}

/**
 * Un passage complet, avec des dépendances explicites. `executerPassage`
 * (lib/moteur/index.ts) l'appelle avec les vrais fournisseurs ; les tests y
 * glissent des doubles.
 */
export async function executerPassageAvec(
  options: OptionsPassage,
  deps: Dependances,
): Promise<ResumePassage> {
  const debutReel = Date.now();
  const depart = options.maintenant?.getTime() ?? debutReel;
  const source = options.source ?? "cron";
  const limite = Math.min(
    LIMITE_MAX,
    Math.max(1, Math.trunc(Number.isFinite(options.limite) ? Number(options.limite) : LIMITE_PAR_DEFAUT)),
  );
  const budgetMs = deps.budgetMs ?? BUDGET_MS;
  const instant = () => new Date(depart + (Date.now() - debutReel));

  const p: Passage = {
    deps,
    mode: deps.mode,
    marqueIds: options.marqueIds ? [...new Set(options.marqueIds)] : undefined,
    limite,
    maintenant: new Date(depart),
    instant,
    bail: () => new Date(instant().getTime() + BAIL_MINUTES * MINUTE),
    tempsEcoule: () => Date.now() - debutReel > budgetMs,
    compteurs: {
      ciblesPrises: 0,
      publiees: 0,
      envoyees: 0,
      aPublierManuellement: 0,
      erreurs: 0,
      reprises: 0,
      alertesRetard: 0,
      alertesEchec: 0,
    },
    remarques: [],
  };

  const ligne = await prisma.passageMoteur.create({ data: { source }, select: { id: true } });

  await etape(p, "validations en retard", async () => {
    p.compteurs.alertesRetard = await alerterValidationsEnRetard(
      p.maintenant,
      p.marqueIds,
      deps.destinataireAutorise,
    );
  });

  await etape(p, "envois interrompus", () => reprendreBauxExpires(p));

  let prises: Prise[] = [];
  await etape(p, "prise des publications dues", async () => {
    prises = await prendreCibles(p);
  });

  let rendues = 0;
  for (const prise of prises) {
    try {
      if (p.tempsEcoule()) {
        await rendreCible(p, prise);
        rendues += 1;
        continue;
      }
      p.compteurs.ciblesPrises += 1;
      await traiterCible(p, prise);
    } catch (erreur) {
      // L'échec d'une cible n'arrête jamais les autres. Son bail expirera et elle sera reprise avec prudence.
      console.error(`[moteur] cible ${prise.id} : traitement interrompu`, erreur);
      p.remarques.push("Un envoi n'a pas pu être enregistré : il sera vérifié au prochain passage.");
    }
  }
  if (rendues > 0) {
    p.remarques.push(
      rendues > 1
        ? `${rendues} envois sont reportés au prochain passage, faute de temps.`
        : "Un envoi est reporté au prochain passage, faute de temps.",
    );
  }

  await etape(p, "suivi des envois", () => suivreEnvois(p));

  // Publier tout seul (section 50) : un envoi de l'agent en échec le ramène aux propositions.
  await etape(p, "agent qui publie seul", async () => {
    const { surveillerAutonomie } = await import("@planner/lib/agent");
    await surveillerAutonomie(p.instant(), p.marqueIds);
  });

  // Une vidéo de l'agent parue sur Instagram : sa story suit (section 77).
  await etape(p, "stories de l'agent", async () => {
    const { publierStories } = await import("@planner/lib/agent");
    await publierStories(p.instant(), p.marqueIds);
  });

  await etape(p, "alertes d'échec", async () => {
    p.compteurs.alertesEchec = await alerterEchecs(p.instant(), p.marqueIds, deps.destinataireAutorise);
  });

  if (source !== "test") {
    await etape(p, "ménage du journal", async () => {
      // Une ligne par minute : on garde un mois. L'horloge réelle, jamais celle d'un essai.
      await prisma.passageMoteur.deleteMany({
        where: { demarreLe: { lt: new Date(Date.now() - JOURS_DE_JOURNAL * 24 * 60 * MINUTE) } },
      });
    });
  }

  const message = p.remarques.length > 0 ? [...new Set(p.remarques)].join(" ").slice(0, 900) : null;
  try {
    await prisma.passageMoteur.update({
      where: { id: ligne.id },
      data: {
        termineLe: new Date(),
        ciblesPrises: p.compteurs.ciblesPrises,
        publiees: p.compteurs.publiees,
        erreurs: p.compteurs.erreurs,
        message,
      },
    });
  } catch (erreur) {
    console.error("[moteur] le passage n'a pas pu être consigné", erreur);
  }

  return {
    passageId: ligne.id,
    source,
    mode: p.mode,
    ...p.compteurs,
    dureeMs: Date.now() - debutReel,
    message,
  };
}
