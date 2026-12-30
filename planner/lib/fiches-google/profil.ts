/**
 * Fiche Google « parfaite et à jour » (contrat, section 67).
 *
 * L'extension Chrome lit chaque fiche reliée une fois par mois (page « Informations
 * sur l'établissement » et page des services). L'agent compare ce qu'elle a lu au
 * référencement et à la fiche de marque du client, puis propose des modifications.
 * Une personne valide ; l'extension applique alors la modification dans Google,
 * après avoir demandé l'accord du Planner juste avant « Enregistrer », et relit la
 * fiche pour vérifier. Une modification faite s'inscrit dans « Ce qui a été fait ».
 *
 * Rangé dans `Reglage`, une ligne par fiche : `fiches_google:profil:<canalId>`.
 * Le schéma Prisma ne change pas.
 */
import { randomBytes } from "node:crypto";

import type { Prisma } from "@myc/planner-prisma";
import { z } from "zod";

import { audit } from "@planner/lib/audit";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { noterActionAuto } from "@planner/lib/fait";
import {
  enCours,
  ETAT_VIDE,
  joursExceptionnels,
  libelleChangement,
  memeChangement,
  MODIFS_MAX,
  parExtension,
  phraseFait,
  RELECTURE_JOURS,
  resumeProfil,
  REVUE_JOURS,
  SchemaChangement,
  sansPerimees,
  SchemaEtatFiche,
  SchemaProfilLu,
  type Changement,
  type EtatFiche,
  type Modif,
  type ProfilLu,
} from "@planner/lib/fiches-google/profil-regles";
import { estEquipe, exigerAccesMarque, whereMarques, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import { agentAutonome, agentsPresents } from "@planner/lib/referencement";
import { modePublicationActif } from "@planner/lib/reglages";

const PREFIXE = "fiches_google:profil:";
export const cleProfil = (canalId: string) => PREFIXE + canalId;
const MINUTE = 60_000;
const JOUR = 24 * 60 * MINUTE;
/** Une lecture demandée et restée sans résultat est redemandée après ce temps. */
const NOUVEL_ESSAI = 3 * 60 * MINUTE;
/** Temps laissé à l'extension pour une modification. */
const BAIL = 10 * MINUTE;
const PRISES_MAX = 3;
/** Un raté de la page, pas un refus de Google : ce qui est validé se retente tout seul (section 93). */
const RATE_DE_PAGE = /forme attendue|répondu autrement|fermée ou rechargée/;
/** Une fiche qui a une modification « à vérifier » est relue plus souvent. */
const RELECTURE_A_VERIFIER = 6 * 60 * MINUTE;

export const ESSAI_A_BLANC_FICHE = "Essai à blanc : la modification a été écrite chez Google puis annulée, rien n'a été enregistré.";
const PAS_ENCORE_VUE = "Enregistrée chez Google, mais pas encore visible sur la fiche : Google vérifie parfois une modification avant de la montrer. Les prochaines lectures le diront.";
const PEUT_ETRE_FAITE = "« Enregistrer » a peut-être été cliqué : regarde la fiche Google avant de relancer. La prochaine lecture de la fiche le dira aussi.";

const ficheReliee = {
  reseau: "GBP",
  fournisseur: "NAVIGATEUR",
  actif: true,
  identifiantExterne: { not: null },
  marque: { archive: false },
} as const;

const AUTO = "réglage automatique";
/** Une description posée reste en place : l'agent n'y revient pas avant six mois. */
const DESCRIPTION_REPRISE_JOURS = 180;
/** Un horaire de jour férié dépend du client : il attend toujours une personne. */
const partSeulSurLaFiche = (c: Changement) => c.type === "description" || c.type === "service";

const nouvelId = () => randomBytes(6).toString("hex");

function lireValeur(valeur: string | null | undefined): EtatFiche {
  if (!valeur) return structuredClone(ETAT_VIDE);
  try {
    const lu = SchemaEtatFiche.safeParse(JSON.parse(valeur));
    return lu.success ? { ...lu.data, modifs: sansPerimees(lu.data.modifs, new Date()) } : structuredClone(ETAT_VIDE);
  } catch {
    return structuredClone(ETAT_VIDE);
  }
}

async function lire(canalId: string): Promise<EtatFiche> {
  return lireValeur((await prisma.reglage.findUnique({ where: { cle: cleProfil(canalId) }, select: { valeur: true } }))?.valeur);
}

/** Change l'état d'une fiche sous verrou. `suite` rend null : rien n'est écrit. */
async function changer<T>(canalId: string, suite: (avant: EtatFiche) => { etat: EtatFiche; rendu: T } | null, majParId: string | null = null): Promise<T | null> {
  const cle = cleProfil(canalId);
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const avant = lireValeur((await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } }))?.valeur);
    const r = suite(avant);
    if (!r) return null;
    // Les plus anciennes modifications closes partent les premières.
    const modifs = r.etat.modifs;
    while (modifs.length > MODIFS_MAX) {
      const i = modifs.findIndex((m) => !enCours(m));
      modifs.splice(i < 0 ? 0 : i, 1);
    }
    const valeur = JSON.stringify(SchemaEtatFiche.parse(r.etat));
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId }, update: { valeur, majParId } });
    return r.rendu;
  });
}

function valider<T>(schema: z.ZodType<T>, saisie: unknown): T {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  return lu.data;
}

async function canalDeLEquipe(acteur: Acteur, canalId: string, niveau: "lecture" | "ecriture") {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  const canal = await prisma.canal.findFirst({
    where: { id: canalId, reseau: "GBP" },
    select: { id: true, marqueId: true, libelle: true, identifiantExterne: true, fournisseur: true, actif: true, marque: { select: { nom: true, archive: true } } },
  });
  if (!canal) throw new ErreurMetier("Cette fiche Google est introuvable.");
  await exigerAccesMarque(acteur, canal.marqueId, niveau);
  return { membre: acteur as ActeurUtilisateur, canal, reliee: canal.fournisseur === "NAVIGATEUR" && canal.actif && Boolean(canal.identifiantExterne) };
}

// ───────────────────────── Écran ─────────────────────────

export interface ModifVue extends Modif {
  libelle: string;
}

export interface FicheGoogleVue {
  canalId: string;
  libelle: string;
  /** Reliée à une fiche par l'extension : sinon, rien ne peut être lu ni appliqué. */
  reliee: boolean;
  luLe: string | null;
  /** Dernière revue par l'agent (propositions ou « rien à changer »). */
  revueLe: string | null;
  demandeLe: string | null;
  erreur: string | null;
  resume: ReturnType<typeof resumeProfil>;
  modifs: ModifVue[];
}

const vueModif = (m: Modif): ModifVue => ({ ...m, libelle: libelleChangement(m.changement) });

/** Les fiches Google du client, ce qui en a été lu et les modifications. Équipe seulement. */
export async function fichesGoogleDuClient(acteur: Acteur, marqueId: string): Promise<FicheGoogleVue[]> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  await exigerAccesMarque(acteur, marqueId, "lecture");
  const canaux = await prisma.canal.findMany({
    where: { marqueId, reseau: "GBP" },
    select: { id: true, libelle: true, identifiantExterne: true, fournisseur: true, actif: true },
    orderBy: [{ ordre: "asc" }, { createdAt: "asc" }],
  });
  const etats = new Map(
    (await prisma.reglage.findMany({ where: { cle: { in: canaux.map((c) => cleProfil(c.id)) } }, select: { cle: true, valeur: true } })).map((r) => [
      r.cle.slice(PREFIXE.length),
      lireValeur(r.valeur),
    ]),
  );
  return canaux.map((c) => {
    const e = etats.get(c.id) ?? ETAT_VIDE;
    return {
      canalId: c.id,
      libelle: c.libelle,
      reliee: c.fournisseur === "NAVIGATEUR" && c.actif && Boolean(c.identifiantExterne),
      luLe: e.luLe,
      revueLe: e.revueLe,
      demandeLe: e.demandeLe,
      erreur: e.erreur,
      resume: resumeProfil(e.profil),
      modifs: [...e.modifs].reverse().slice(0, 40).map(vueModif),
    };
  });
}

/** « Relire la fiche » : l'extension la lit à son prochain passage. */
export async function demanderLectureFiche(acteur: Acteur, canalId: string, maintenant: Date = new Date()): Promise<void> {
  const { membre, reliee } = await canalDeLEquipe(acteur, canalId, "ecriture");
  if (!reliee) throw new ErreurMetier("Relie d'abord cette fiche dans l'onglet « Canaux » : sans elle, Chrome ne sait pas quelle fiche lire.");
  await changer(canalId, (e) => ({ etat: { ...e, demandeLe: maintenant.toISOString(), essaiLe: null }, rendu: true }), membre.id);
}

const SchemaProposition = z.object({ changement: SchemaChangement, pourquoi: z.string().trim().max(400).nullish() });
const SchemaPropositions = z.array(SchemaProposition).max(15, "Quinze modifications au plus à la fois.");

/** Refuse ce qui ne peut pas être proposé maintenant. */
function exigerProposable(c: Changement, e: EtatFiche, aujourdhui: string): void {
  if (e.modifs.some((m) => enCours(m) && memeChangement(m.changement, c))) {
    throw new ErreurMetier(c.type === "description" ? "Une nouvelle description attend déjà sur cette fiche." : `« ${libelleChangement(c)} » est déjà proposé.`);
  }
  if (c.type === "service" && e.profil?.services?.some((s) => memeChangement({ type: "service", nom: s }, c))) {
    throw new ErreurMetier(`Le service « ${c.nom} » est déjà sur la fiche.`);
  }
  if (c.type === "horaire_exceptionnel") {
    if (c.jour <= aujourdhui) throw new ErreurMetier("Un horaire exceptionnel se propose pour un jour à venir.");
    if (joursExceptionnels(e.profil).includes(c.jour)) throw new ErreurMetier(`Le ${c.jour} a déjà un horaire exceptionnel sur la fiche.`);
  }
}

/**
 * Propose des modifications. Celles de l'agent attendent une personne ; celles
 * d'une personne sont validées d'office. L'agent peut envoyer une liste vide :
 * la fiche est alors notée comme revue, sans rien à changer.
 */
export async function proposerModifications(
  acteur: Acteur,
  canalId: string,
  saisie: unknown,
  options: { parAgent?: boolean; maintenant?: Date } = {},
): Promise<ModifVue[]> {
  const maintenant = options.maintenant ?? new Date();
  const parAgent = options.parAgent ?? false;
  const { membre, canal, reliee } = await canalDeLEquipe(acteur, canalId, "ecriture");
  if (canal.marque.archive) throw new ErreurMetier("Ce client est archivé.");
  const propositions = valider(SchemaPropositions, saisie);
  if (parAgent && !reliee) throw new ErreurMetier("Cette fiche n'est pas reliée : rien ne peut y être appliqué.");
  const aujourdhui = maintenant.toISOString().slice(0, 10);
  const quand = maintenant.toISOString();
  // L'agent de référencement allumé en autonomie : ce qui ne dépend que du texte part seul (section 88).
  const autonome = parAgent && (await agentAutonome(canal.marqueId));
  const ajoutees = await changer(
    canalId,
    (e) => {
      const nouvelles: Modif[] = [];
      for (const p of propositions) {
        const decidee = !parAgent || (autonome && partSeulSurLaFiche(p.changement));
        exigerProposable(p.changement, { ...e, modifs: [...e.modifs, ...nouvelles] }, aujourdhui);
        if (!parAgent && !reliee && parExtension(p.changement)) throw new ErreurMetier("Cette fiche n'est pas reliée : Chrome ne peut rien y appliquer.");
        if (parAgent && p.changement.type === "description" && e.modifs.some((m) => m.changement.type === "description" && ["appliquee", "faite_main", "a_verifier"].includes(m.statut) && maintenant.getTime() - Date.parse(m.appliqueLe ?? m.decideLe ?? m.creeLe) < DESCRIPTION_REPRISE_JOURS * JOUR)) {
          throw new ErreurMetier("La description a été changée il y a moins de six mois : laisse-la en place.");
        }
        nouvelles.push({
          id: nouvelId(),
          changement: p.changement,
          pourquoi: p.pourquoi?.trim() || null,
          auteur: parAgent ? "l'agent" : membre.nom,
          parAgent,
          statut: decidee ? "validee" : "a_valider",
          creeLe: quand,
          decideLe: decidee ? quand : null,
          decidePar: decidee ? (parAgent ? AUTO : membre.nom) : null,
          appliqueLe: null,
          message: null,
          prisLe: null,
          accordLe: null,
          prises: 0,
        });
      }
      return { etat: { ...e, modifs: [...e.modifs, ...nouvelles], revueLe: parAgent ? quand : e.revueLe }, rendu: nouvelles };
    },
    membre.id,
  );
  if (ajoutees?.length) await audit("fiche_google.proposee", { userId: membre.id, entite: "Canal", entiteId: canalId, metadata: { nombre: ajoutees.length, parAgent } });
  return (ajoutees ?? []).map(vueModif);
}

function trouverModif(e: EtatFiche, id: string): Modif {
  const m = e.modifs.find((x) => x.id === id);
  if (!m) throw new ErreurMetier("Cette modification n'existe plus.");
  return m;
}

/** Valider (éventuellement après correction) ou refuser une modification proposée. */
export async function deciderModification(
  acteur: Acteur,
  canalId: string,
  id: string,
  decision: "valider" | "refuser",
  correction?: unknown,
  maintenant: Date = new Date(),
): Promise<ModifVue> {
  const { membre, reliee } = await canalDeLEquipe(acteur, canalId, "ecriture");
  const corrige = correction === undefined ? null : valider(SchemaChangement, correction);
  const rendu = await changer(
    canalId,
    (e) => {
      const m = trouverModif(e, id);
      const libre = m.statut === "a_valider" || (m.statut === "validee" && (!m.prisLe || maintenant.getTime() - Date.parse(m.prisLe) >= BAIL) && !m.accordLe);
      if (!libre) throw new ErreurMetier("Cette modification ne se décide plus : elle est faite ou en cours dans Chrome.");
      if (corrige && corrige.type !== m.changement.type) throw new ErreurMetier("Une correction garde la même sorte de modification.");
      if (decision === "valider" && !reliee && parExtension(corrige ?? m.changement)) throw new ErreurMetier("Cette fiche n'est plus reliée : Chrome ne peut rien y appliquer.");
      const apres: Modif = {
        ...m,
        changement: corrige ?? m.changement,
        statut: decision === "valider" ? "validee" : "refusee",
        decideLe: maintenant.toISOString(),
        decidePar: membre.nom,
        message: null,
        prisLe: null,
        accordLe: null,
        prises: 0,
      };
      return { etat: { ...e, modifs: e.modifs.map((x) => (x.id === id ? apres : x)) }, rendu: apres };
    },
    membre.id,
  );
  await audit(decision === "valider" ? "fiche_google.validee" : "fiche_google.refusee", { userId: membre.id, entite: "Canal", entiteId: canalId });
  return vueModif(rendu!);
}

/** L'agent en autonomie tranche une proposition en attente (section 88). */
export async function trancherParAgent(acteur: Acteur, canalId: string, id: string, decision: "valider" | "refuser", maintenant: Date = new Date()): Promise<void> {
  const { membre, canal, reliee } = await canalDeLEquipe(acteur, canalId, "ecriture");
  if (!reliee || !(await agentAutonome(canal.marqueId))) throw new ErreurMetier("L'agent ne décide pas seul pour ce client.");
  await changer(
    canalId,
    (e) => {
      const m = trouverModif(e, id);
      if (m.statut !== "a_valider" || !m.parAgent) throw new ErreurMetier("Cette modification n'attend pas l'agent.");
      if (!partSeulSurLaFiche(m.changement)) throw new ErreurMetier("Cette modification attend une personne.");
      const apres: Modif = { ...m, statut: decision === "valider" ? "validee" : "refusee", decideLe: maintenant.toISOString(), decidePar: AUTO };
      return { etat: { ...e, modifs: e.modifs.map((x) => (x.id === id ? apres : x)) }, rendu: null };
    },
    membre.id,
  );
  await audit(decision === "valider" ? "fiche_google.validee" : "fiche_google.refusee", { userId: membre.id, entite: "Canal", entiteId: canalId, metadata: { parAgent: true } });
}

/** Une modification à faire à la main (ou restée « à vérifier ») est faite : elle entre dans « Ce qui a été fait ». */
export async function marquerFaiteALaMain(acteur: Acteur, canalId: string, id: string, maintenant: Date = new Date()): Promise<ModifVue> {
  const { membre, canal } = await canalDeLEquipe(acteur, canalId, "ecriture");
  const rendu = await changer(
    canalId,
    (e) => {
      const m = trouverModif(e, id);
      const possible = (m.changement.type === "a_la_main" && ["validee", "a_valider"].includes(m.statut)) || ["a_verifier", "echec"].includes(m.statut);
      if (!possible) throw new ErreurMetier("Cette modification ne se marque pas comme faite.");
      const apres: Modif = { ...m, statut: "faite_main", appliqueLe: maintenant.toISOString(), decidePar: m.decidePar ?? membre.nom, decideLe: m.decideLe ?? maintenant.toISOString(), message: null };
      return { etat: { ...e, modifs: e.modifs.map((x) => (x.id === id ? apres : x)) }, rendu: apres };
    },
    membre.id,
  );
  await noterActionAuto(canal.marqueId, "fiches", phraseFait(rendu!.changement), maintenant);
  await audit("fiche_google.faite_main", { userId: membre.id, entite: "Canal", entiteId: canalId });
  return vueModif(rendu!);
}

/** Après un essai à blanc ou un échec : la modification repart vers Chrome. */
export async function relancerModification(acteur: Acteur, canalId: string, id: string): Promise<ModifVue> {
  const { membre, reliee } = await canalDeLEquipe(acteur, canalId, "ecriture");
  if (!reliee) throw new ErreurMetier("Cette fiche n'est plus reliée : Chrome ne peut rien y appliquer.");
  const rendu = await changer(
    canalId,
    (e) => {
      const m = trouverModif(e, id);
      if (!["a_blanc", "echec", "a_verifier"].includes(m.statut) || !parExtension(m.changement)) throw new ErreurMetier("Cette modification ne se relance pas.");
      const apres: Modif = { ...m, statut: "validee", message: null, prisLe: null, accordLe: null, prises: 0 };
      return { etat: { ...e, modifs: e.modifs.map((x) => (x.id === id ? apres : x)) }, rendu: apres };
    },
    membre.id,
  );
  return vueModif(rendu!);
}

// ───────────────────────── Agent ─────────────────────────

/** Les fiches lues récemment que l'agent n'a pas revues depuis un mois, les plus anciennes d'abord. */
export async function fichesARevoir(acteur: Acteur, limite = 10, maintenant: Date = new Date(), marqueId?: string) {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
  const reliees = await prisma.canal.findMany({
    where: { ...ficheReliee, ...(marqueId ? { marqueId } : {}), marque: { AND: [whereMarques(acteur, maintenant), { archive: false }] } },
    select: { id: true, libelle: true, marqueId: true, marque: { select: { nom: true } } },
  });
  // Un client suivi par son propre agent ne passe pas deux fois.
  const suivis = marqueId ? new Set<string>() : await agentsPresents(reliees.map((c) => c.marqueId), maintenant);
  const canaux = reliees.filter((c) => !suivis.has(c.marqueId));
  const etats = new Map(
    (await prisma.reglage.findMany({ where: { cle: { in: canaux.map((c) => cleProfil(c.id)) } }, select: { cle: true, valeur: true } })).map((r) => [
      r.cle.slice(PREFIXE.length),
      lireValeur(r.valeur),
    ]),
  );
  const t = maintenant.getTime();
  const lues = canaux
    .map((c) => ({ c, e: etats.get(c.id) ?? ETAT_VIDE }))
    .filter(({ e }) => e.luLe && t - Date.parse(e.luLe) < (RELECTURE_JOURS + 10) * JOUR);
  const dues = lues
    .filter(({ e }) => !e.revueLe || t - Date.parse(e.revueLe) >= REVUE_JOURS * JOUR)
    .sort((a, b) => (a.e.revueLe ?? "").localeCompare(b.e.revueLe ?? ""));
  return {
    fiches: dues.slice(0, Math.min(Math.max(limite, 1), 20)).map(({ c, e }) => ({
      canalId: c.id,
      marqueId: c.marqueId,
      client: c.marque.nom,
      fiche: c.libelle,
      luLe: e.luLe,
      revueLe: e.revueLe,
      aValider: e.modifs.filter((m) => m.statut === "a_valider").length,
    })),
    restantes: Math.max(0, dues.length - limite),
    pasEncoreLues: canaux.length - lues.length,
  };
}

/** Ce que l'agent lit d'une fiche avant de proposer. */
export async function ficheGooglePourAgent(acteur: Acteur, canalId: string) {
  const { canal, reliee } = await canalDeLEquipe(acteur, canalId, "lecture");
  const e = await lire(canalId);
  return {
    canalId,
    marqueId: canal.marqueId,
    client: canal.marque.nom,
    fiche: canal.libelle,
    reliee,
    luLe: e.luLe,
    revueLe: e.revueLe,
    rubriques: e.profil?.sections ?? null,
    services: e.profil?.services ?? null,
    joursExceptionnels: joursExceptionnels(e.profil),
    modifications: [...e.modifs]
      .reverse()
      .slice(0, 30)
      .map((m) => ({ id: m.id, statut: m.statut, quoi: libelleChangement(m.changement), changement: m.changement, pourquoi: m.pourquoi, creeLe: m.creeLe, message: m.message })),
  };
}

// ───────────────────────── Extension ─────────────────────────

export type TravailProfil =
  | { type: "LIRE_PROFIL"; canalId: string; ficheId: string }
  | { type: "MODIFIER_PROFIL"; canalId: string; id: string; ficheId: string; changement: Exclude<Changement, { type: "a_la_main" }>; aBlanc: boolean };

/** Le prochain travail de fiche pour l'extension : une modification validée d'abord, puis une lecture due. */
export async function prochainTravailProfil(maintenant: Date = new Date()): Promise<TravailProfil | null> {
  const t = maintenant.getTime();
  const canaux = await prisma.canal.findMany({ where: ficheReliee, select: { id: true, identifiantExterne: true, aBlanc: true }, orderBy: { createdAt: "asc" } });
  if (!canaux.length) return null;
  const lignes = await prisma.reglage.findMany({ where: { cle: { in: canaux.map((c) => cleProfil(c.id)) } }, select: { cle: true, valeur: true } });
  const etats = new Map(lignes.map((r) => [r.cle.slice(PREFIXE.length), lireValeur(r.valeur)]));

  // Une seule modification à la fois dans Chrome.
  const prises = [...etats.values()].flatMap((e) => e.modifs).filter((m) => m.statut === "validee" && m.prisLe && t - Date.parse(m.prisLe) < BAIL);
  if (prises.length) return null;

  const mode = await modePublicationActif();
  for (const c of canaux) {
    const e = etats.get(c.id);
    const m = e?.modifs.find((x) => x.statut === "validee" && parExtension(x.changement));
    if (!m) continue;
    const rendu = await changer(c.id, (avant) => {
      const x = avant.modifs.find((y) => y.id === m.id);
      if (!x || x.statut !== "validee") return null;
      let apres: Modif;
      if (x.accordLe) apres = { ...x, statut: "a_verifier", message: PEUT_ETRE_FAITE, prisLe: null };
      else if (x.prises >= PRISES_MAX) apres = { ...x, statut: "echec", message: "Chrome s'est interrompu trois fois pendant la modification. Rien n'a été enregistré.", prisLe: null };
      else apres = { ...x, prisLe: maintenant.toISOString(), accordLe: null, prises: x.prises + 1 };
      return { etat: { ...avant, modifs: avant.modifs.map((y) => (y.id === x.id ? apres : y)) }, rendu: apres };
    });
    if (!rendu || rendu.statut !== "validee" || rendu.changement.type === "a_la_main") continue;
    return {
      type: "MODIFIER_PROFIL",
      canalId: c.id,
      id: rendu.id,
      ficheId: c.identifiantExterne as string,
      changement: rendu.changement,
      aBlanc: mode !== "reel" || c.aBlanc,
    };
  }

  const dues = canaux
    .map((c) => ({ c, e: etats.get(c.id) ?? ETAT_VIDE }))
    .filter(({ e }) => {
      // Une semaine au plus : ensuite, la relecture reprend son rythme et une personne regarde.
      const aVerifier = e.modifs.some((m) => m.statut === "a_verifier" && m.decideLe && t - Date.parse(m.decideLe) < 7 * JOUR);
      const due = e.demandeLe || !e.luLe || t - Date.parse(e.luLe) >= (aVerifier ? RELECTURE_A_VERIFIER : RELECTURE_JOURS * JOUR);
      return due && (!e.essaiLe || t - Date.parse(e.essaiLe) >= NOUVEL_ESSAI);
    })
    .sort((a, b) => (a.e.demandeLe ? 0 : 1) - (b.e.demandeLe ? 0 : 1) || (a.e.luLe ?? "").localeCompare(b.e.luLe ?? ""));
  const premier = dues[0];
  if (!premier) return null;
  await changer(premier.c.id, (e) => ({ etat: { ...e, essaiLe: maintenant.toISOString() }, rendu: true }));
  return { type: "LIRE_PROFIL", canalId: premier.c.id, ficheId: premier.c.identifiantExterne as string };
}

const net = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** La fiche lue montre-t-elle ce changement ? */
export function confirmeParLaFiche(c: Changement, p: ProfilLu): boolean {
  switch (c.type) {
    case "description": {
      const lue = p.sections.find((s) => s.titre === "Description")?.texte;
      return Boolean(lue && net(lue).startsWith(net(c.texte).slice(0, 80)));
    }
    case "service":
      return Boolean(p.services?.some((s) => net(s) === net(c.nom)));
    case "horaire_exceptionnel":
      return joursExceptionnels(p).includes(c.jour);
    case "a_la_main":
      return false;
  }
}

export const SchemaProfilRendu = z.object({
  canalId: z.string().min(3).max(60),
  profil: SchemaProfilLu.nullish(),
  erreur: z.string().trim().max(600).nullish(),
});

/** Range la fiche lue par l'extension. Une modification « à vérifier » que la fiche montre devient faite. */
export async function rangerProfil(saisie: z.infer<typeof SchemaProfilRendu>, maintenant: Date = new Date()): Promise<boolean> {
  const canal = await prisma.canal.findFirst({ where: { id: saisie.canalId, ...ficheReliee }, select: { id: true, marqueId: true } });
  if (!canal) return false;
  const confirmees: Modif[] = [];
  await changer(canal.id, (e) => {
    if (!saisie.profil) return { etat: { ...e, essaiLe: maintenant.toISOString(), erreur: saisie.erreur?.trim() || "La fiche n'a pas pu être lue." }, rendu: true };
    const profil = saisie.profil;
    const modifs = e.modifs.map((m) => {
      if (m.statut !== "a_verifier" || !confirmeParLaFiche(m.changement, profil)) return m;
      const apres: Modif = { ...m, statut: "appliquee", appliqueLe: maintenant.toISOString(), message: null };
      confirmees.push(apres);
      return apres;
    });
    return { etat: { ...e, profil, modifs, luLe: maintenant.toISOString(), essaiLe: null, demandeLe: null, erreur: null }, rendu: true };
  });
  for (const m of confirmees) await noterActionAuto(canal.marqueId, "fiches", phraseFait(m.changement), maintenant);
  return true;
}

export const SchemaAccordProfil = z.object({ canalId: z.string().min(3).max(60), id: z.string().min(3).max(40) });

/** Dernière question avant « Enregistrer ». Faux : l'extension annule et ferme. */
export async function accorderModification(saisie: z.infer<typeof SchemaAccordProfil>, maintenant: Date = new Date()): Promise<boolean> {
  const canal = await prisma.canal.findFirst({ where: { id: saisie.canalId, ...ficheReliee }, select: { aBlanc: true } });
  if (!canal || canal.aBlanc || (await modePublicationActif()) !== "reel") return false;
  const ok = await changer(saisie.canalId, (e) => {
    const m = e.modifs.find((x) => x.id === saisie.id);
    if (!m || m.statut !== "validee" || !m.prisLe || m.accordLe || maintenant.getTime() - Date.parse(m.prisLe) >= BAIL) return null;
    return { etat: { ...e, modifs: e.modifs.map((x) => (x.id === m.id ? { ...m, accordLe: maintenant.toISOString() } : x)) }, rendu: true };
  });
  return ok === true;
}

export const SchemaModifRendue = z.object({
  canalId: z.string().min(3).max(60),
  id: z.string().min(3).max(40),
  issue: z.enum(["appliquee", "a_blanc", "echec", "a_verifier"]),
  message: z.string().trim().max(600).nullish(),
  /** La fiche relue après « Enregistrer ». */
  profil: SchemaProfilLu.nullish(),
});

/** Range l'issue d'une modification. Faux si elle n'était plus attendue. */
export async function rendreModification(saisie: z.infer<typeof SchemaModifRendue>, maintenant: Date = new Date()): Promise<boolean> {
  const canal = await prisma.canal.findFirst({ where: { id: saisie.canalId, reseau: "GBP" }, select: { marqueId: true } });
  if (!canal) return false;
  const message = saisie.message?.trim() || null;
  const rendu = await changer(saisie.canalId, (e) => {
    const m = e.modifs.find((x) => x.id === saisie.id);
    if (!m || m.statut !== "validee" || !m.prisLe) return null;
    if (saisie.issue === "appliquee" && !m.accordLe) return null;
    let apres: Modif;
    switch (saisie.issue) {
      case "appliquee":
        // « Enregistrer » est passé ; la fiche relue dit si Google montre déjà la modification.
        apres =
          saisie.profil && confirmeParLaFiche(m.changement, saisie.profil)
            ? { ...m, statut: "appliquee", appliqueLe: maintenant.toISOString(), message: null, prisLe: null }
            : { ...m, statut: "a_verifier", message: `${message ? `${message} ` : ""}${PAS_ENCORE_VUE}`.slice(0, 600), prisLe: null };
        break;
      case "a_blanc":
        apres = { ...m, statut: "a_blanc", message: ESSAI_A_BLANC_FICHE, prisLe: null };
        break;
      case "a_verifier":
        apres = { ...m, statut: "a_verifier", message: `${message ? `${message} ` : ""}${PEUT_ETRE_FAITE}`.slice(0, 600), prisLe: null };
        break;
      case "echec":
        // Après l'accord, rien ne permet d'affirmer que rien n'a été enregistré.
        apres = m.accordLe
          ? { ...m, statut: "a_verifier", message: `${message ? `${message} ` : ""}${PEUT_ETRE_FAITE}`.slice(0, 600), prisLe: null }
          : m.prises < PRISES_MAX && RATE_DE_PAGE.test(message ?? "")
            ? { ...m, statut: "validee", message: `Nouvel essai automatique. Le dernier : ${message}`.slice(0, 600), prisLe: null }
          : { ...m, statut: "echec", message: `${message ?? "La modification n'a pas pu être écrite chez Google."} Rien n'a été enregistré.`.slice(0, 600), prisLe: null };
        break;
    }
    const profil = saisie.profil ?? null;
    return {
      etat: {
        ...e,
        modifs: e.modifs.map((x) => (x.id === m.id ? apres : x)),
        ...(profil ? { profil, luLe: maintenant.toISOString(), erreur: null } : apres.statut === "appliquee" ? { demandeLe: maintenant.toISOString() } : {}),
      },
      rendu: apres,
    };
  });
  if (!rendu) return false;
  if (rendu.statut === "appliquee") {
    await noterActionAuto(canal.marqueId, "fiches", phraseFait(rendu.changement), maintenant);
    await audit("fiche_google.appliquee", { entite: "Canal", entiteId: saisie.canalId });
  }
  return true;
}
