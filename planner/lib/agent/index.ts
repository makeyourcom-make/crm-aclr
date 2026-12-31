/**
 * Agent d'un client (contrat, section 44).
 *
 *   activerAgent(acteur, marqueId, actif)     une personne : marche ou arrêt
 *   etatAgent(acteur, marqueId)               l'écran ; null : ce client n'a pas d'agent
 *   contexteAgent(acteur, marqueId)           Claude : comptes, vidéos libres, décisions passées
 *   proposerPublications(acteur, saisie)      Claude : dépose des propositions, rien d'autre
 *   accepterPropositionAgent(acteur, saisie)  une personne : crée un brouillon, et le programme si elle l'a demandé
 *   refuserPropositionAgent(acteur, saisie)   une personne : avec sa raison, que Claude relit ensuite
 *   relancerMontage(acteur, saisie)           une personne : refait monter une vidéo ratée
 *   integrerMontage(travailId)                le poste a fini : la vidéo entre dans la médiathèque et la proposition
 *   activerAutonomie(acteur, marqueId, actif) une personne : « Publier tout seul » (section 50)
 *   programmerSeul(marqueId, propositionId)   le Planner, quand la vidéo est prête : programme si toutes les règles sont remplies
 *   activerStories(acteur, marqueId, actif)   une personne : story Instagram après chaque vidéo (section 77)
 *   publierStories()                          le moteur : crée la story d'une vidéo de l'agent parue sur Instagram
 *   agentsEnMarche(acteur)                    les robots communs : quels clients prendre en charge (section 77)
 *   surveillerAutonomie()                     le moteur : coupe « Publier tout seul » après un échec ou un compte à reconnecter
 *
 * Rangé dans `Reglage`, clé `agent:<marqueId>`, sans changer le schéma Prisma.
 */
import { randomUUID } from "node:crypto";

import type { Prisma, Reseau } from "@myc/planner-prisma";
import { z } from "zod";

import {
  estEcartee,
  estPerimee,
  FORMATS_IMAGES,
  heureDuCompte,
  postDeDepart,
  texteDuCompte,
  titreYoutube,
  HORIZON_JOURS,
  PROPOSITIONS_GARDEES,
  joursDesPropositions,
  PROPOSITIONS_PAR_JOUR,
  RETOUCHE_MAX,
  robotEnPanne,
  sansMentions,
  SchemaAgent,
  SEUL_AVANCE_MINUTES,
  STORY_DELAI_MINUTES,
  STORY_FENETRE_HEURES,
  STORY_VIDEO_MAX_SECONDES,
  TEXTE_PROPOSE_MAX,
  TITRE_AGENT,
  TITRE_STORY,
  liensDe,
  type Agent,
  type EtatMontage,
  type PropositionAgent,
  SOURCE_DISPARUE,
} from "@planner/lib/agent/regles";
import { annulerMontage, comptesDuFormat, demanderMontage, etatsMontage, rangerMontage, SchemaMontage, verifierMontage } from "@planner/lib/agent/montage";
import { audit } from "@planner/lib/audit";
import { ajouterJoursLocal, estHeureLocaleValide, utcVersLocal } from "@planner/lib/dates";
import { motifSansPassage } from "@planner/lib/activites";
import { lireSuivi, RESEAUX_SUIVIS } from "@planner/lib/activites/regles";
import { prisma } from "@planner/lib/db";
import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { separerExemples } from "@planner/lib/exemples/regles";
import { lireFicheMarque } from "@planner/lib/fiche-marque";
import { calendrierMarketing } from "@planner/lib/calendrier-marketing";
import { consommerMatiere, exigerMatiereUtilisable, matierePourAgent } from "@planner/lib/matiere";
import { MATIERE_PAR_PROPOSITION } from "@planner/lib/matiere/regles";
import { estEquipe, exigerAccesMarque, type Acteur, type ActeurUtilisateur } from "@planner/lib/permissions";
import { mediaVersVue } from "@planner/lib/publications/requetes";
import { chargerResultats } from "@planner/lib/resultats/lecture";
import type { MediaVue } from "@planner/lib/publications/vues";
import { creerPublication, programmer, supprimerPublication } from "@planner/lib/publications/workflow";
import { SchemaCible } from "@planner/lib/publications/schemas";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import { CODE_A_VERIFIER } from "@planner/lib/fournisseurs/types";
import { longueurMotsCles, MOTS_CLES_YOUTUBE_MAX, SchemaOptionsYoutube, type OptionsCible } from "@planner/lib/reseaux";

export const cleAgent = (marqueId: string) => `agent:${marqueId}`;

const id = z.string().trim().min(1).max(80);
const texteCourt = (nom: string, max: number) => z.string().trim().min(1, `${nom} : à remplir.`).max(max, `${nom} : ${max} caractères au plus.`);
const heure = z.string().refine(estHeureLocaleValide, "L'heure s'écrit ainsi : 2026-12-18T12:00.");
const comptes = z.array(id).min(1, "Choisis au moins un compte.").max(10).refine((l) => new Set(l).size === l.length, "Un compte est indiqué deux fois.");
const texte = texteCourt("Le texte", TEXTE_PROPOSE_MAX);

const SchemaDepot = z.object({
  marqueId: id,
  propositions: z
    .array(
      z.object({
        idee: texteCourt("L'idée", 120),
        pourquoi: texteCourt("La raison", 400),
        video: texteCourt("La vidéo", 400),
        texte,
        heureLocale: heure,
        canalIds: comptes,
        mediaIds: z.array(id).max(1, "Une seule vidéo par proposition.").default([]),
        /** Un texte adapté par compte (section 60) ; `texte` reste le texte commun. */
        textes: z
          .array(z.object({ canalId: id, texte }))
          .max(10)
          .refine((l) => new Set(l.map((t) => t.canalId)).size === l.length, "Un compte a deux textes.")
          .default([]),
        /** Une heure par compte quand elle diffère de `heureLocale` : un post par réseau, à son heure (section 62). */
        heures: z
          .array(z.object({ canalId: id, heureLocale: heure }))
          .max(10)
          .refine((l) => new Set(l.map((t) => t.canalId)).size === l.length, "Un compte a deux heures.")
          .default([]),
        /** Nouvelle version d'une proposition dont l'équipe a demandé la modification (section 59). */
        remplace: id.optional(),
        /** Les faits réels de « Matière du jour » qui soutiennent l'idée (section 65). */
        matiereIds: z.array(id).max(MATIERE_PAR_PROPOSITION, `${MATIERE_PAR_PROPOSITION} lignes de matière au plus par proposition.`).default([]),
        montage: SchemaMontage.optional(),
        youtube: SchemaOptionsYoutube.pick({ categorie: true, motsCles: true })
          .refine((y) => longueurMotsCles(y.motsCles ?? []) <= MOTS_CLES_YOUTUBE_MAX, `Les mots-clés YouTube : ${MOTS_CLES_YOUTUBE_MAX} caractères au plus en tout.`)
          .optional(),
      }),
    )
    .min(1)
    .max(PROPOSITIONS_PAR_JOUR, `${PROPOSITIONS_PAR_JOUR} propositions au plus par jour.`),
});
/** Un post par compte coché (section 62) : son texte, son heure, son format et ses réglages. */
const SchemaPostAccepte = SchemaCible.extend({ texte, heureLocale: heure });
const SchemaAcceptation = z.object({
  marqueId: id,
  propositionId: id,
  posts: z
    .array(SchemaPostAccepte)
    .min(1, "Choisis au moins un compte.")
    .max(10)
    .refine((l) => new Set(l.map((x) => x.canalId)).size === l.length, "Un compte est indiqué deux fois."),
  programmer: z.boolean().default(false),
});
type PostAccepte = z.infer<typeof SchemaPostAccepte>;
const SchemaRelance = z.object({ marqueId: id, propositionId: id });
const SchemaDemandeRetouche = z.object({
  marqueId: id,
  propositionId: id,
  /** Les adresses des exemples joints (section 80) ne comptent pas dans la longueur du texte. */
  demande: texteCourt("Ce qui doit changer", RETOUCHE_MAX + 8_000).refine((d) => separerExemples(d).texte.length <= RETOUCHE_MAX, `Ce qui doit changer : ${RETOUCHE_MAX} caractères au plus.`),
  /** Le texte tel que la personne l'a laissé dans la carte : gardé s'il a changé. */
  texte: z.string().max(TEXTE_PROPOSE_MAX).optional(),
  /** Section 62 : la modification ne porte que sur le texte de ce compte ; null ou absent : sur tout. */
  canalId: id.nullable().default(null),
  /** Les textes que la personne a changés dans la carte, compte par compte : gardés. */
  textes: z.record(id, z.string().max(TEXTE_PROPOSE_MAX)).default({}),
});
const SchemaRefus = z.object({
  marqueId: id,
  propositionId: id,
  motif: z.string().trim().max(300, "La raison : 300 caractères au plus.").default(""),
});

function valider<T>(schema: z.ZodType<T>, saisie: unknown): T {
  const lu = schema.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier(lu.error.issues[0]?.message ?? "Les informations envoyées ne sont pas valides.");
  return lu.data;
}

async function exigerEquipeSur(acteur: Acteur, marqueId: string, niveau: "lecture" | "ecriture") {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "L'agent est réservé à l'équipe.");
  return { membre: acteur as ActeurUtilisateur, marque: await exigerAccesMarque(acteur, marqueId, niveau) };
}

/** Illisible : on s'arrête, plutôt que d'écraser les décisions. */
const lireValeur = (valeur: string | undefined): Agent | null => (valeur ? SchemaAgent.parse(JSON.parse(valeur)) : null);

async function lire(marqueId: string): Promise<Agent | null> {
  return lireValeur((await prisma.reglage.findUnique({ where: { cle: cleAgent(marqueId) }, select: { valeur: true } }))?.valeur);
}

/** Un geste à la fois par client : deux décisions simultanées ne s'écrasent pas. */
async function changer(membre: ActeurUtilisateur, marqueId: string, suite: (avant: Agent | null) => Agent): Promise<void> {
  const cle = cleAgent(marqueId);
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${cle}))`;
    const agent = suite(lireValeur((await tx.reglage.findUnique({ where: { cle }, select: { valeur: true } }))?.valeur));
    const valeur = JSON.stringify({ ...agent, propositions: agent.propositions.slice(0, PROPOSITIONS_GARDEES) });
    await tx.reglage.upsert({ where: { cle }, create: { cle, valeur, majParId: membre.id }, update: { valeur, majParId: membre.id } });
  });
}

export async function activerAgent(acteur: Acteur, marqueId: string, actif: boolean, maintenant: Date = new Date()): Promise<void> {
  const { membre } = await exigerEquipeSur(acteur, marqueId, "ecriture");
  await changer(membre, marqueId, (avant) => ({
    propositions: avant?.propositions ?? [],
    autonome: avant?.autonome ?? null,
    stories: avant?.stories ?? null,
    robots: avant?.robots ?? null,
    actif,
    changeLe: maintenant.toISOString(),
    changePar: membre.nom,
  }));
  await audit(actif ? "agent.demarre" : "agent.arrete", { userId: membre.id, entite: "Marque", entiteId: marqueId });
  if (actif) await allumerSuivis(marqueId);
}

/**
 * Un agent en marche répond aux commentaires : le suivi des activités est allumé d'office sur
 * chaque compte du client qui peut être relevé (fenêtre connectée, ou Meta). Les autres réglages
 * du compte (gestes automatiques, réponses programmées) ne changent pas.
 */
export async function allumerSuivis(marqueId: string): Promise<number> {
  const canaux = await prisma.canal.findMany({
    where: { marqueId, actif: true, reseau: { in: [...RESEAUX_SUIVIS] } },
    include: { session: { select: { statut: true } } },
  });
  let allumes = 0;
  for (const canal of canaux) {
    const suivi = lireSuivi(canal.suiviActivite);
    if (suivi.actif || motifSansPassage(canal)) continue;
    await prisma.canal.update({ where: { id: canal.id }, data: { suiviActivite: { ...suivi, actif: true } as Prisma.InputJsonValue } });
    allumes += 1;
  }
  return allumes;
}

export interface EtatAgent {
  agent: Agent;
  comptes: { id: string; reseau: Reseau; libelle: string; aReconnecter: boolean }[];
  medias: Record<string, MediaVue>;
  /** Par proposition : où en est la vidéo montée sur le poste. */
  montages: Record<string, EtatMontage>;
  /** Fuseau du client (dates des réglages par réseau). */
  fuseau: string;
  /** Heure du client, pour reconnaître ce qui est périmé. */
  maintenantLocal: string;
  /** Sans fiche de marque relue, aucune proposition n'est acceptée. */
  ficheRelue: boolean;
}

export async function etatAgent(acteur: Acteur, marqueId: string, maintenant: Date = new Date()): Promise<EtatAgent | null> {
  const { marque } = await exigerEquipeSur(acteur, marqueId, "lecture");
  const agent = await lire(marqueId);
  if (!agent) return null;
  const [canaux, medias, montages, fiche] = await Promise.all([
    prisma.canal.findMany({ where: { marqueId, actif: true }, select: { id: true, reseau: true, libelle: true, statutConnexion: true }, orderBy: { reseau: "asc" } }),
    prisma.media.findMany({ where: { marqueId, id: { in: agent.propositions.flatMap((p) => [...p.mediaIds, ...(p.montage?.couvertureId ? [p.montage.couvertureId] : [])]) } } }),
    etatsMontage(agent.propositions),
    lireFicheMarque(acteur, marqueId),
  ]);
  return {
    agent,
    comptes: canaux.map(({ statutConnexion, ...c }) => ({ ...c, aReconnecter: statutConnexion === "A_RECONNECTER" })),
    medias: Object.fromEntries(medias.map((m) => [m.id, mediaVersVue(m)])),
    montages,
    maintenantLocal: utcVersLocal(maintenant, marque.fuseau),
    fuseau: marque.fuseau,
    ficheRelue: fiche?.relue ?? false,
  };
}

/** Pour les robots communs (section 77) : les agents en marche, et ceux qui n'ont pas de robots à eux. */
export async function agentsEnMarche(acteur: Acteur, maintenant: Date = new Date()) {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "L'agent est réservé à l'équipe.");
  const reglages = await prisma.reglage.findMany({ where: { cle: { startsWith: "agent:" } }, select: { cle: true, valeur: true }, orderBy: { cle: "asc" } });
  const sortie = [];
  for (const r of reglages) {
    const agent = lireValeur(r.valeur);
    const marqueId = r.cle.slice("agent:".length);
    const marque = agent?.actif ? await exigerAccesMarque(acteur, marqueId, "lecture").catch(() => null) : null;
    if (!agent || !marque || marque.archive) continue;
    sortie.push({
      marqueId,
      client: marque.nom,
      robotsDedies: agent.robots,
      aPrendreEnCharge: agent.robots === null,
      secours: robotEnPanne(agent, utcVersLocal(maintenant, marque.fuseau).slice(0, 10)),
      ficheRelue: (await lireFicheMarque(acteur, marqueId))?.relue ?? false,
      publieToutSeul: agent.autonome?.actif ?? false,
      enMarcheDepuis: agent.changeLe,
    });
  }
  return sortie;
}

const exigerAgent = (agent: Agent | null): Agent => {
  if (!agent) throw new ErreurMetier("Ce client n'a pas d'agent.");
  return agent;
};

/**
 * Les propositions qui comptent dans les trois du jour : une proposition refusée, ou dont
 * la publication a été annulée, ne sortira pas et libère sa place.
 */
async function quiComptent(propositions: readonly PropositionAgent[], jour: string): Promise<PropositionAgent[]> {
  const encore = propositions.filter((p) => (p.jour >= jour || p.heureLocale.slice(0, 10) >= jour) && !estEcartee(p));
  // La vidéo d'origine a disparu de TikTok : ce montage ne se fera jamais, sa place se rend (23.12).
  const etats = await etatsMontage(encore.filter((p) => p.statut === "a_decider"));
  const duJour = encore.filter((p) => !(etats[p.id]?.etat === "rate" && etats[p.id].message?.includes(SOURCE_DISPARUE)));
  const ids = duJour.flatMap((p) => (p.publicationId ? [p.publicationId] : []));
  const annulees = new Set(
    ids.length === 0
      ? []
      : (await prisma.publication.findMany({ where: { id: { in: ids }, statut: "ANNULE" }, select: { id: true } })).map((p) => p.id),
  );
  return duJour.filter((p) => !(p.publicationId && annulees.has(p.publicationId)));
}

export async function contexteAgent(acteur: Acteur, marqueId: string, maintenant: Date = new Date()) {
  const etat = await etatAgent(acteur, marqueId, maintenant);
  if (!etat) throw new ErreurMetier("Ce client n'a pas d'agent.");
  const aujourdhui = etat.maintenantLocal.slice(0, 10);
  const libres = await prisma.media.findMany({
    where: { marqueId, type: "VIDEO", publications: { none: {} } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, nom: true, dureeSecondes: true, largeur: true, hauteur: true },
  });
  const deja = (await quiComptent(etat.agent.propositions, aujourdhui)).filter((p) => p.jour === aujourdhui).length;
  // La boucle (section 50) : ce que chaque vidéo de l'agent a donné, avec ce qui l'a faite.
  const lignes = (await chargerResultats(acteur, marqueId, 60, maintenant))?.lignes ?? [];
  const mesVideos = etat.agent.propositions
    .filter((p) => p.publicationId)
    .slice(0, 30)
    .map((p) => ({
      idee: p.idee,
      heureLocale: p.heureLocale,
      programmeeSeule: p.decidePar?.startsWith("l'agent") ?? false,
      texteCorrige: p.texteCorrige !== null || p.textesCorriges !== null,
      montage: p.montage && { format: p.montage.plan.format ?? "rafale", titre: p.montage.plan.titre, videosSources: p.montage.plan.voitures.map((v) => v.videoId), son: p.montage.sonRepris ?? "musique créée" },
      resultats: lignes
        .filter((l) => l.publicationId === p.publicationId)
        .map((l) => ({ reseau: l.reseau, vues: l.vues, jaime: l.jaime, commentaires: l.commentaires, partages: l.partages, enregistrements: l.enregistrements, rapport: l.rapport, tropTot: l.tropTot })),
    }));
  return {
    mesVideos,
    enMarche: etat.agent.actif,
    maintenantLocal: etat.maintenantLocal,
    resteAProposerAujourdhui: etat.agent.actif ? Math.max(0, PROPOSITIONS_PAR_JOUR - deja) : 0,
    comptes: etat.comptes,
    videosJamaisUtilisees: libres.map(({ id: mediaId, ...m }) => ({ mediaId, ...m })),
    /** Section 65 : les faits réels validés par l'équipe, à raconter (`matiereIds` dans proposer_publications). */
    matiere: await matierePourAgent(acteur, marqueId, maintenant),
    /** Section 66 : les dates du calendrier marketing des jours où l'agent peut proposer (pays du client). */
    calendrier: (await calendrierMarketing(acteur, { marqueId, jours: HORIZON_JOURS + 7 }, maintenant)).dates.map((d) => ({
      date: d.date,
      nom: d.nom,
      type: d.type,
      ...(d.lieu ? { lieu: d.lieu } : {}),
      ...(d.note ? { note: d.note } : {}),
    })),
    /** Section 79 : la mise en page de sa dernière proposition qui en a une, à reprendre telle quelle pour rester dans le même style. */
    presentationHabituelle: etat.agent.propositions.find((p) => p.statut !== "refusee" && p.montage?.plan.presentation)?.montage?.plan.presentation ?? null,
    /** À refaire en premier : `proposer_publications` avec `remplace`, en suivant `demande`. */
    retouchesDemandees: etat.agent.propositions
      .filter((p) => p.statut === "a_retoucher")
      .map((p) => ({
        propositionId: p.id,
        idee: p.idee,
        demande: p.retouche?.demande ?? "",
        /** Section 79 : à ouvrir avec voir_reference avant de refaire. */
        liens: liensDe(p.retouche?.demande ?? ""),
        // Section 62 : un compte donné, seul son texte change ; null, tout.
        seulementLeTexteDe: p.retouche?.canalId ? { canalId: p.retouche.canalId, texteActuel: texteDuCompte(p, p.retouche.canalId) } : null,
        par: p.retouche?.parNom ?? null,
        version: p.version,
      })),
    propositions: etat.agent.propositions.slice(0, 30).map((p) => ({ ...p, statut: estPerimee(p, etat.maintenantLocal) ? "perimee" : p.statut, etatMontage: etat.montages[p.id] ?? null })),
  };
}

async function verifierComptes(marqueId: string, canalIds: string[]) {
  const canaux = await prisma.canal.findMany({ where: { id: { in: canalIds }, marqueId, actif: true }, select: { id: true, reseau: true } });
  if (canaux.length !== canalIds.length) throw new ErreurMetier("Un des comptes choisis n'est pas un compte actif de ce client.");
  return canaux;
}

function verifierHeure(heureLocale: string, maintenantLocal: string) {
  if (heureLocale <= maintenantLocal) throw new ErreurMetier("Cette heure est déjà passée. Choisis une heure à venir.");
}

/** Dépose des propositions, toutes ou aucune. Ne crée ni ne programme aucune publication. */
export async function proposerPublications(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<{ deposees: number; montagesDemandes: number }> {
  const valide = valider(SchemaDepot, saisie);
  const { membre, marque } = await exigerEquipeSur(acteur, valide.marqueId, "ecriture");
  if (marque.archive) throw new ErreurMetier("Ce client est archivé.");
  // Section 62 : une modification qui ne touche qu'un texte se range sur la proposition même (le visuel monté reste).
  const avantDepot = (await lire(valide.marqueId))?.propositions ?? [];
  const surUnTexte = (x: (typeof valide.propositions)[number]) =>
    Boolean(x.remplace && avantDepot.find((a) => a.id === x.remplace && a.statut === "a_retoucher")?.retouche?.canalId);
  const textesSeuls = valide.propositions.filter(surUnTexte);
  if (textesSeuls.length > 0) await rangerTextesRetouches(membre, valide.marqueId, textesSeuls);
  const s = { ...valide, propositions: valide.propositions.filter((x) => !surUnTexte(x)) };
  if (s.propositions.length === 0) return { deposees: textesSeuls.length, montagesDemandes: 0 };
  if (!(await lireFicheMarque(acteur, s.marqueId))?.relue) throw new ErreurMetier("La fiche de marque de ce client n'est pas encore validée par l'équipe.");

  const maintenantLocal = utcVersLocal(maintenant, marque.fuseau);
  const limite = ajouterJoursLocal(maintenantLocal, HORIZON_JOURS);
  const montages: PropositionAgent["montage"][] = [];
  const dejaPropose = (await lire(s.marqueId))?.propositions ?? [];
  const remplaces = new Set(s.propositions.flatMap((p) => (p.remplace ? [p.remplace] : [])));
  if (remplaces.size !== s.propositions.filter((p) => p.remplace).length) throw new ErreurMetier("Une proposition ne se refait qu'une fois par dépôt.");
  const anciennes = new Map<string, PropositionAgent>();
  for (const idAncienne of remplaces) {
    const ancienne = dejaPropose.find((x) => x.id === idAncienne && x.statut === "a_retoucher");
    if (!ancienne) throw new ErreurMetier("Cette proposition n'attend pas de modification : vois `retouchesDemandees` dans lire_agent.");
    anciennes.set(idAncienne, ancienne);
  }
  // La version remplacée ne retient ni ses vidéos ni son format : la nouvelle peut les reprendre.
  const autres = dejaPropose.filter((x) => !remplaces.has(x.id));
  // Une ligne de matière ne sert qu'à une proposition à la fois ; une nouvelle version reprend celles de l'ancienne.
  const enCours = autres.map((x) => ({ ...x, statut: estPerimee(x, maintenantLocal) ? "perimee" : x.statut }));
  const matiereDejaPrise = new Set<string>();
  for (const p of s.propositions) {
    const ancienne = p.remplace ? anciennes.get(p.remplace) : undefined;
    if (p.matiereIds.length === 0 && ancienne) p.matiereIds = ancienne.matiereIds;
    if (p.matiereIds.some((m) => matiereDejaPrise.has(m))) throw new ErreurMetier("Une ligne de matière sert à deux propositions de ce dépôt.");
    p.matiereIds.forEach((m) => matiereDejaPrise.add(m));
    await exigerMatiereUtilisable(s.marqueId, p.matiereIds, enCours);
  }
  for (const p of s.propositions) {
    verifierHeure(p.heureLocale, maintenantLocal);
    if (p.heureLocale > limite) throw new ErreurMetier(`Propose pour les ${HORIZON_JOURS} prochains jours au plus.`);
    const canaux = await verifierComptes(s.marqueId, p.canalIds);
    if (p.textes.length > 0) await verifierComptes(s.marqueId, p.textes.map((t) => t.canalId));
    if (p.heures.length > 0) await verifierComptes(s.marqueId, p.heures.map((t) => t.canalId));
    for (const h of p.heures) {
      verifierHeure(h.heureLocale, maintenantLocal);
      if (h.heureLocale > limite) throw new ErreurMetier(`Propose pour les ${HORIZON_JOURS} prochains jours au plus.`);
    }
    const horsFormat = p.montage ? comptesDuFormat(p.montage.format, canaux.map((c) => c.reseau)) : null;
    if (horsFormat) throw new ErreurMetier(horsFormat);
    if (p.mediaIds.length > 0 && (await prisma.media.count({ where: { id: { in: p.mediaIds }, marqueId: s.marqueId, type: "VIDEO" } })) !== p.mediaIds.length) {
      throw new ErreurMetier("Cette vidéo n'est pas dans la médiathèque de ce client.");
    }
    if (p.montage && p.mediaIds.length > 0) throw new ErreurMetier("Donne une vidéo de la médiathèque ou un montage, pas les deux.");
    montages.push(p.montage ? await verifierMontage(acteur, s.marqueId, p.montage, p.texte, [...[...montages].reverse().map((montage) => ({ statut: "a_decider" as const, montage })), ...autres]) : null);
  }
  const jour = maintenantLocal.slice(0, 10);
  // Refusées ou annulées : elles ne sortiront pas et ne prennent plus de place dans les trois du jour.
  const comptent = new Set((await quiComptent(dejaPropose, jour)).map((p) => p.id));
  const connues = new Set(dejaPropose.map((p) => p.id));
  const nouvelles: PropositionAgent[] = s.propositions.map(({ remplace, textes, heures, ...p }, i) => {
    const ancienne = remplace ? anciennes.get(remplace)! : null;
    return {
    ...p,
    textes: Object.fromEntries(textes.map((t) => [t.canalId, t.texte])),
    heures: Object.fromEntries(heures.filter((h) => h.heureLocale !== p.heureLocale).map((h) => [h.canalId, h.heureLocale])),
    publicationIds: [],
    textesCorriges: null,
    youtube: p.youtube ?? null,
    montage: montages[i],
    seul: null,
    story: null,
    id: randomUUID(),
    creeLe: maintenant.toISOString(),
    jour,
    statut: "a_decider",
    decideLe: null,
    decidePar: null,
    texteCorrige: null,
    motif: null,
    publicationId: null,
    retouche: null,
    versionDe: null,
    version: 1,
    remplaceePar: null,
    // Une nouvelle version garde le jour de la première : elle ne prend pas de nouvelle place.
    ...(ancienne ? { jour: ancienne.jour, retouche: ancienne.retouche, versionDe: ancienne.id, version: ancienne.version + 1 } : {}),
    } satisfies PropositionAgent;
  });
  let neuves = nouvelles.filter((p) => !p.versionDe);
  await changer(membre, s.marqueId, (avant) => {
    const agent = exigerAgent(avant);
    if (!agent.actif && neuves.length > 0) throw new ErreurMetier("L'agent de ce client est à l'arrêt : ne propose rien.");
    // Relu au moment d'écrire : une proposition arrivée entre-temps compte aussi. Section 105 : jours suivants d'avance.
    const jours = joursDesPropositions(agent.propositions.filter((p) => comptent.has(p.id) || !connues.has(p.id)), neuves.map((p) => p.heureLocale), jour);
    if (jours.includes(null)) {
      throw new ErreurMetier(`${PROPOSITIONS_PAR_JOUR} propositions au plus par jour : les places d'aujourd'hui et de la date choisie sont prises pour ${jours.filter((j) => j === null).length} d'entre elles.`);
    }
    neuves = neuves.map((p, i) => ({ ...p, jour: jours[i]! }));
    const jourDe = new Map(neuves.map((p) => [p.id, p.jour]));
    const aRanger = nouvelles.map((p) => ({ ...p, jour: jourDe.get(p.id) ?? p.jour }));
    const par = new Map(nouvelles.flatMap((n) => (n.versionDe ? [[n.versionDe, n.id] as const] : [])));
    if ([...par.keys()].some((ancienne) => !agent.propositions.some((x) => x.id === ancienne && x.statut === "a_retoucher"))) {
      throw new ErreurMetier("Cette proposition a déjà été refaite. Relis lire_agent.");
    }
    const anciennesMaj = agent.propositions.map((x) => (par.has(x.id) ? { ...x, statut: "retouchee" as const, remplaceePar: par.get(x.id)! } : x));
    return { ...agent, propositions: [...aRanger, ...anciennesMaj] };
  });
  await audit("agent.propositions", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
  for (const p of nouvelles) if (p.montage) await lancerMontage(membre, s.marqueId, p);
  return { deposees: nouvelles.length + textesSeuls.length, montagesDemandes: nouvelles.filter((p) => p.montage).length };
}

/** Le texte d'un seul réseau refait par l'agent : la proposition revient à décider, version suivante, le reste intact. */
async function rangerTextesRetouches(
  membre: ActeurUtilisateur,
  marqueId: string,
  depots: { remplace?: string; texte: string; textes: { canalId: string; texte: string }[] }[],
): Promise<void> {
  await changer(membre, marqueId, (avant) => {
    const agent = exigerAgent(avant);
    return {
      ...agent,
      propositions: agent.propositions.map((x) => {
        const d = depots.find((y) => y.remplace === x.id);
        const canalId = x.retouche?.canalId;
        if (!d || !canalId) return x;
        if (x.statut !== "a_retoucher") throw new ErreurMetier("Cette proposition a déjà été refaite. Relis lire_agent.");
        const nouveau = d.textes.find((t) => t.canalId === canalId)?.texte ?? d.texte;
        return { ...x, statut: "a_decider" as const, decideLe: null, decidePar: null, textes: { ...x.textes, [canalId]: nouveau }, version: x.version + 1, versionDe: x.versionDe ?? x.id };
      }),
    };
  });
  await audit("agent.propositions", { userId: membre.id, entite: "Marque", entiteId: marqueId });
}

/** Met le montage dans la file du poste, puis note quel travail le porte. */
async function lancerMontage(membre: ActeurUtilisateur, marqueId: string, p: PropositionAgent): Promise<void> {
  const travailId = await demanderMontage(membre, marqueId, p);
  await decider(membre, marqueId, p.id, (avant) => ({ ...avant, montage: avant.montage && { ...avant.montage, travailId } }));
}

export async function relancerMontage(acteur: Acteur, saisie: unknown): Promise<void> {
  const s = valider(SchemaRelance, saisie);
  const { membre } = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  const p = exigerAgent(await lire(s.marqueId)).propositions.find((x) => x.id === s.propositionId && x.statut === "a_decider");
  if (!p?.montage) throw new ErreurMetier("Cette proposition n'a pas de vidéo à monter. Recharge la page.");
  if ((await etatsMontage([p]))[p.id]?.etat !== "rate") throw new ErreurMetier("Cette vidéo est déjà prête ou en cours de montage. Recharge la page.");
  await lancerMontage(membre, s.marqueId, p);
  await audit("agent.montage_relance", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
}

/** Le poste a rendu une vidéo : sans effet pour un autre travail, ou si la proposition a été traitée entre-temps. */
export async function integrerMontage(travailId: string): Promise<void> {
  const rendu = await rangerMontage(travailId, async (marqueId, propositionId) =>
    (await lire(marqueId))?.propositions.some((p) => p.id === propositionId && p.statut === "a_decider" && p.montage?.travailId === travailId) ?? false);
  if (!rendu) return;
  await decider(rendu.membre, rendu.marqueId, rendu.propositionId, (avant) => ({
    ...avant,
    mediaIds: rendu.mediaIds,
    montage: avant.montage && { ...avant.montage, couvertureId: rendu.couvertureId },
  }));
  // Publier tout seul : une panne ici laisse la proposition à l'équipe, jamais le montage perdu.
  await programmerSeul(rendu.marqueId, rendu.propositionId).catch((erreur: unknown) => console.error("[agent] programmation seule", erreur));
}

/** Change une proposition encore à décider ; refuse si quelqu'un l'a déjà traitée. */
async function decider(
  membre: ActeurUtilisateur,
  marqueId: string,
  propositionId: string,
  suite: (p: PropositionAgent) => PropositionAgent,
  attendu: PropositionAgent["statut"] = "a_decider",
): Promise<PropositionAgent> {
  let trouvee: PropositionAgent | null = null;
  await changer(membre, marqueId, (avant) => {
    const agent = exigerAgent(avant);
    trouvee = agent.propositions.find((p) => p.id === propositionId && p.statut === attendu) ?? null;
    if (!trouvee) throw new ErreurMetier("Cette proposition a déjà été traitée. Recharge la page.");
    return { ...agent, propositions: agent.propositions.map((p) => (p.id === propositionId ? suite(p) : p)) };
  });
  return trouvee!;
}

/** Le montage est rendu : une vidéo avec sa couverture, ou les images d'un format créé (section 58). */
const montagePret = (p: PropositionAgent) =>
  p.mediaIds.length > 0 && Boolean(p.montage?.couvertureId || (p.montage && FORMATS_IMAGES.includes(p.montage.plan.format)));

function texteCorrigeCommun(p: PropositionAgent, s: z.infer<typeof SchemaAcceptation>) {
  const textes = [...new Set(s.posts.map((x) => x.texte))];
  if (Object.keys(p.textes).length === 0 && textes.length === 1) return { texteCorrige: textes[0] === p.texte ? null : textes[0], textesCorriges: null };
  return { texteCorrige: null, textesCorriges: corrigesParCompte(p, s) };
}

/** Les textes par compte que la personne a changés ; null si aucun. */
function corrigesParCompte(p: PropositionAgent, s: z.infer<typeof SchemaAcceptation>): Record<string, string> | null {
  const changes = s.posts.map((x) => [x.canalId, x.texte] as const).filter(([canalId, t]) => t !== texteDuCompte(p, canalId));
  return changes.length > 0 ? Object.fromEntries(changes) : null;
}

/**
 * Crée le brouillon, avec le texte, l'heure et les comptes retenus par la personne. Il n'est programmé que si elle
 * l'a demandé, devant une vidéo prête ; si un contrôle bloque, il reste un brouillon et `blocage` dit pourquoi.
 */
export async function accepterPropositionAgent(
  acteur: Acteur,
  saisie: unknown,
  maintenant: Date = new Date(),
  /** Programmée par l'agent (section 50) : jamais depuis un écran. */
  parAgent = false,
): Promise<{ publicationId: string; publicationIds: string[]; blocage: string | null }> {
  const s = valider(SchemaAcceptation, saisie);
  const { membre, marque } = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  const maintenantLocal = utcVersLocal(maintenant, marque.fuseau);
  for (const x of s.posts) verifierHeure(x.heureLocale, maintenantLocal);
  const canaux = await verifierComptes(s.marqueId, s.posts.map((x) => x.canalId));

  const avantDecision = (await lire(s.marqueId))?.propositions.find((x) => x.id === s.propositionId);
  if (avantDecision && (await etatsMontage([avantDecision]))[avantDecision.id]?.etat === "en_cours") {
    throw new ErreurMetier("La vidéo est encore en montage. Attends qu'elle soit prête, puis regarde-la avant d'accepter.");
  }
  if (s.programmer && avantDecision && avantDecision.mediaIds.length === 0) throw new ErreurMetier("Cette proposition n'a pas encore de vidéo : accepte-la d'abord en brouillon.");

  // Réservée d'abord : deux clics ou deux personnes ne créent pas deux brouillons.
  const p = await decider(membre, s.marqueId, s.propositionId, (avant) => ({
    ...avant,
    statut: "acceptee",
    decideLe: maintenant.toISOString(),
    decidePar: parAgent ? `l'agent, au nom de ${membre.nom}` : membre.nom,
    // Sans texte par compte chez l'agent, un même texte corrigé partout se lit comme avant (un seul texte).
    ...texteCorrigeCommun(avant, s),
    seul: null,
  }));

  // Un post par réseau ; ceux qui sortent à la même heure partagent une publication.
  const parHeure = new Map<string, PostAccepte[]>();
  for (const x of s.posts) parHeure.set(x.heureLocale, [...(parHeure.get(x.heureLocale) ?? []), x]);
  const groupes = [...parHeure.entries()].sort(([a], [b]) => a.localeCompare(b));
  const reseauDe = new Map(canaux.map((c) => [c.id, c.reseau]));
  const publicationIds: string[] = [];
  try {
    for (const [heureLocale, posts] of groupes) {
      const commun = posts[0].texte;
      const nomReseaux = groupes.length > 1 ? ` · ${posts.map((x) => LIBELLES_RESEAU[reseauDe.get(x.canalId)!]).join(", ")}` : "";
      const { id: publicationId } = await creerPublication(acteur, {
        marqueId: s.marqueId,
        titre: `${parAgent ? TITRE_AGENT : ""}${p.idee}${nomReseaux}`.slice(0, 200),
        texte: commun,
        heureLocale,
        mediaIds: p.mediaIds,
        cibles: posts.map((x) => {
          const reseau = reseauDe.get(x.canalId)!;
          let options = (x.options ?? null) as OptionsCible | null;
          // TikTok demande à qui montrer la vidéo : le bouton « Accepter et programmer » dit « visible par tout le monde ».
          if (s.programmer && options?.tiktok) options = { ...options, tiktok: { ...options.tiktok, confidentialite: "TOUT_LE_MONDE" } };
          const propre = reseau === "TIKTOK" ? x.texte : sansMentions(x.texte, p.montage?.auteurs ?? []);
          return {
            canalId: x.canalId,
            format: x.format,
            ...(propre === commun ? {} : { texte: propre }),
            ...(x.titre ? { titre: x.titre } : reseau === "YOUTUBE" ? { titre: titreYoutube(propre) } : {}),
            options,
          };
        }),
      });
      publicationIds.push(publicationId);
    }
  } catch (erreur) {
    for (const idCree of publicationIds) await supprimerPublication(membre, idCree).catch(() => undefined);
    await decider(membre, s.marqueId, s.propositionId, () => p, "acceptee");
    throw erreur;
  }
  const publicationId = publicationIds[0];
  await decider(membre, s.marqueId, s.propositionId, (avant) => ({ ...avant, publicationId, publicationIds }), "acceptee");
  for (const idCree of publicationIds) {
    await audit(parAgent ? "agent.programmee_seule" : "agent.proposition_acceptee", { userId: membre.id, entite: "Publication", entiteId: idCree });
  }
  if (!s.programmer) {
    await consommerMatiere(membre, s.marqueId, p.matiereIds);
    return { publicationId, publicationIds, blocage: null };
  }
  const blocages: string[] = [];
  for (const idCree of publicationIds) {
    try {
      await programmer(acteur, idCree);
    } catch (erreur) {
      if (!(erreur instanceof ErreurMetier)) throw erreur;
      blocages.push(erreur.message);
    }
  }
  const blocage = blocages.length ? [...new Set(blocages)].join(" ") : null;
  // Section 65 : les faits racontés quittent la « Matière du jour » (sauf si « Publier tout seul » rend la proposition à l'équipe).
  if (!parAgent || !blocage) await consommerMatiere(membre, s.marqueId, p.matiereIds);
  return { publicationId, publicationIds, blocage };
}

/** Les posts de départ d'une proposition, tels que l'agent les a voulus (section 62). */
export function postsDeLaProposition(p: PropositionAgent, canaux: readonly { id: string; reseau: Reseau }[]) {
  return p.canalIds.flatMap((canalId) => {
    const compte = canaux.find((c) => c.id === canalId);
    if (!compte) return [];
    const depart = postDeDepart(p, compte);
    return [{ canalId, texte: texteDuCompte(p, canalId), heureLocale: heureDuCompte(p, canalId), format: depart.format, titre: depart.titre || null, options: depart.options }];
  });
}

/**
 * « Demander une modification » (section 59) : la proposition sort de « À décider » et attend
 * sa nouvelle version, que l'agent dépose avec `remplace`. La demande reste lue pour les suivantes.
 */
export async function demanderRetouche(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<void> {
  const s = valider(SchemaDemandeRetouche, saisie);
  const { membre } = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  if (s.canalId) await verifierComptes(s.marqueId, [s.canalId]);
  const changes = Object.entries(s.textes).filter(([, t]) => t.trim());
  const demandee = await decider(membre, s.marqueId, s.propositionId, (avant) => {
    if (s.canalId && !avant.canalIds.includes(s.canalId)) throw new ErreurMetier("Ce réseau n'est pas dans la proposition.");
    const corriges = changes.filter(([canalId, t]) => t !== texteDuCompte(avant, canalId));
    return {
      ...avant,
      statut: "a_retoucher",
      decideLe: maintenant.toISOString(),
      decidePar: membre.nom,
      texteCorrige: s.texte?.trim() && s.texte.trim() !== avant.texte.trim() ? s.texte.trim() : avant.texteCorrige,
      textesCorriges: corriges.length > 0 ? { ...(avant.textesCorriges ?? {}), ...Object.fromEntries(corriges) } : avant.textesCorriges,
      retouche: { demande: s.demande, parNom: membre.nom, le: maintenant.toISOString(), canalId: s.canalId, blocage: null },
    };
  });
  // Un seul texte à reprendre : le visuel déjà monté reste.
  if (!s.canalId) await annulerMontage(demandee.montage?.travailId ?? null);
  await audit("agent.retouche_demandee", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
}

/** La personne annule sa demande : la version d'avant redevient « à décider » (section 79). */
export async function annulerRetouche(acteur: Acteur, saisie: unknown): Promise<void> {
  const s = valider(SchemaRelance, saisie);
  const { membre } = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  await decider(membre, s.marqueId, s.propositionId, (avant) => ({ ...avant, statut: "a_decider", decideLe: null, decidePar: null, retouche: null }), "a_retoucher");
  await audit("agent.retouche_annulee", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
}

/** Pour le robot des modifications : toutes les demandes en attente, chez les clients de la personne. */
export async function listerRetouches(acteur: Acteur): Promise<
  { marqueId: string; client: string; propositionId: string; idee: string; demande: string; liens: string[]; blocage: string | null; porteeSur: string; par: string | null; le: string | null }[]
> {
  if (!estEquipe(acteur)) throw new ErreurAcces("interdit", "L'agent est réservé à l'équipe.");
  const reglages = await prisma.reglage.findMany({ where: { cle: { startsWith: "agent:" }, valeur: { contains: "a_retoucher" } }, select: { cle: true, valeur: true } });
  const sortie = [];
  for (const r of reglages) {
    const marqueId = r.cle.slice("agent:".length);
    const marque = await exigerAccesMarque(acteur, marqueId, "lecture").catch(() => null);
    if (!marque) continue;
    const propositions = lireValeur(r.valeur)?.propositions ?? [];
    const cibles = propositions.flatMap((p) => (p.statut === "a_retoucher" && p.retouche?.canalId ? [p.retouche.canalId] : []));
    const reseaux = new Map((await prisma.canal.findMany({ where: { id: { in: cibles } }, select: { id: true, reseau: true } })).map((c) => [c.id, c.reseau]));
    for (const p of propositions) {
      if (p.statut !== "a_retoucher") continue;
      const canalId = p.retouche?.canalId ?? null;
      const porteeSur = canalId
        ? `Seulement le texte du compte ${canalId} (${reseaux.get(canalId) ?? "réseau"}) : refais cette proposition à l'identique (même montage, mêmes vidéos, mêmes heures, mêmes autres textes) et ne change que ce texte.`
        : "Tout : l'idée, le visuel, les textes et les heures de tous les réseaux, selon la demande.";
      sortie.push({ marqueId, client: marque.nom, propositionId: p.id, idee: p.idee, demande: p.retouche?.demande ?? "", liens: liensDe(p.retouche?.demande ?? ""), blocage: p.retouche?.blocage ?? null, porteeSur, par: p.retouche?.parNom ?? null, le: p.retouche?.le ?? null });
    }
  }
  return sortie;
}

const SchemaBlocage = z.object({ marqueId: id, propositionId: id, raison: texteCourt("La raison", 300) });
/** Section 79 : le robot n'a pas pu refaire (lien illisible, visuel introuvable) ; la carte le dit au lieu d'attendre en silence. */
export async function signalerRetoucheBloquee(acteur: Acteur, saisie: unknown): Promise<void> {
  const s = valider(SchemaBlocage, saisie);
  const { membre } = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  await decider(membre, s.marqueId, s.propositionId, (avant) => ({ ...avant, retouche: avant.retouche && { ...avant.retouche, blocage: s.raison } }), "a_retoucher");
}

export async function refuserPropositionAgent(acteur: Acteur, saisie: unknown, maintenant: Date = new Date()): Promise<void> {
  const s = valider(SchemaRefus, saisie);
  const { membre } = await exigerEquipeSur(acteur, s.marqueId, "ecriture");
  const refusee = await decider(membre, s.marqueId, s.propositionId, (avant) => ({
    ...avant,
    statut: "refusee",
    decideLe: maintenant.toISOString(),
    decidePar: membre.nom,
    motif: s.motif || null,
  }));
  await annulerMontage(refusee.montage?.travailId ?? null);
  await audit("agent.proposition_refusee", { userId: membre.id, entite: "Marque", entiteId: s.marqueId });
}

// ───────────────────────── Publier tout seul (contrat, section 50) ─────────────────────────

/** Allumer ou éteindre « Publier tout seul ». Allumé, les propositions déjà prêtes sont aussitôt examinées. */
export async function activerAutonomie(acteur: Acteur, marqueId: string, actif: boolean, maintenant: Date = new Date()): Promise<void> {
  const { membre } = await exigerEquipeSur(acteur, marqueId, "ecriture");
  await changer(membre, marqueId, (avant) => {
    const agent = exigerAgent(avant);
    if (actif && !agent.actif) throw new ErreurMetier("Remets d'abord l'agent en marche.");
    return { ...agent, autonome: { actif, parId: membre.id, parNom: membre.nom, changeLe: maintenant.toISOString(), arret: null } };
  });
  await audit(actif ? "agent.autonomie_allumee" : "agent.autonomie_eteinte", { userId: membre.id, entite: "Marque", entiteId: marqueId });
  if (!actif) return;
  for (const p of (await lire(marqueId))?.propositions ?? []) {
    if (p.statut === "a_decider" && montagePret(p)) await programmerSeul(marqueId, p.id, maintenant);
  }
}

/** La personne au nom de laquelle l'agent agit : celle qui a allumé, si elle est encore de l'équipe. */
async function membreAutonome(parId: string): Promise<ActeurUtilisateur | null> {
  const u = await prisma.user.findUnique({ where: { id: parId }, select: { id: true, nom: true, role: true, toutesLesMarques: true, actif: true } });
  if (!u?.actif || (u.role !== "ADMIN" && u.role !== "COLLABORATEUR")) return null;
  return { type: "utilisateur", id: u.id, nom: u.nom, role: u.role, toutesLesMarques: u.toutesLesMarques };
}

/** Coupe « Publier tout seul » : l'agent revient aux propositions, et l'accueil le montre. */
async function couper(marqueId: string, agent: Agent, raison: string, maintenant: Date): Promise<void> {
  const auto = agent.autonome;
  if (!auto?.actif) return;
  const membre = (await membreAutonome(auto.parId)) ?? { type: "utilisateur" as const, id: auto.parId, nom: auto.parNom, role: "ADMIN" as const, toutesLesMarques: true };
  await changer(membre, marqueId, (avant) => {
    const a = exigerAgent(avant);
    return a.autonome?.actif ? { ...a, autonome: { ...a.autonome, actif: false, changeLe: maintenant.toISOString(), arret: raison } } : a;
  });
  await audit("agent.autonomie_coupee", { entite: "Marque", entiteId: marqueId, metadata: { raison } });
}

/** Une raison de couper, ou null : un envoi de l'agent en échec depuis qu'il publie seul, ou un compte à reconnecter. */
async function raisonDArret(marqueId: string, depuis: Date, canalIds: readonly string[]): Promise<string | null> {
  const [echec, aReconnecter] = await Promise.all([
    prisma.cible.findFirst({
      // Seul un vrai échec survenu depuis l'allumage coupe : ni une modification de la publication, ni un envoi « à vérifier »
      // (le réseau a peut-être publié), ni un échec d'avant l'allumage.
      where: { statut: "ERREUR", OR: [{ erreurCode: null }, { erreurCode: { not: CODE_A_VERIFIER } }], updatedAt: { gte: depuis }, publication: { marqueId, titre: { startsWith: TITRE_AGENT } } },
      select: { canal: { select: { libelle: true } }, publication: { select: { titre: true } } },
    }),
    prisma.canal.findFirst({ where: { marqueId, actif: true, statutConnexion: "A_RECONNECTER", id: { in: [...canalIds] } }, select: { libelle: true } }),
  ]);
  if (echec) return `Un envoi de l'agent a échoué (${echec.canal.libelle}, « ${(echec.publication.titre ?? "").replace(TITRE_AGENT, "")} »).`;
  if (aReconnecter) return `Le compte ${aReconnecter.libelle} est à reconnecter.`;
  return null;
}

/** Ce qui empêche de programmer cette proposition seul ; null : rien. L'heure et le rythme sont choisis par l'agent. */
async function raisonDAttendre(p: PropositionAgent, fuseau: string, maintenant: Date): Promise<string | null> {
  if (p.heureLocale < utcVersLocal(new Date(maintenant.getTime() + SEUL_AVANCE_MINUTES * 60_000), fuseau)) return "Son heure est passée ou trop proche.";
  const canaux = await prisma.canal.findMany({ where: { id: { in: p.canalIds }, actif: true }, select: { libelle: true, statutConnexion: true } });
  if (canaux.length !== p.canalIds.length) return "Un des comptes visés n'est plus actif.";
  const horsLigne = canaux.find((c) => c.statutConnexion !== "CONNECTE");
  return horsLigne ? `Le compte ${horsLigne.libelle} n'est pas connecté.` : null;
}

/**
 * La vidéo d'une proposition est prête : si « Publier tout seul » est allumé et que tout est rempli, la publication est
 * créée et programmée au nom de la personne qui a allumé. Sinon la proposition reste à l'équipe, avec la raison.
 * Claude n'a aucun moyen d'appeler cette fonction : seul le Planner le fait.
 */
export async function programmerSeul(marqueId: string, propositionId: string, maintenant: Date = new Date()): Promise<void> {
  const agent = await lire(marqueId);
  const auto = agent?.autonome;
  if (!agent?.actif || !auto?.actif) return;
  const p = agent.propositions.find((x) => x.id === propositionId && x.statut === "a_decider");
  if (!p || !montagePret(p)) return;

  const arret = await raisonDArret(marqueId, new Date(auto.changeLe), p.canalIds);
  if (arret) return couper(marqueId, agent, arret, maintenant);
  const membre = await membreAutonome(auto.parId);
  if (!membre) return couper(marqueId, agent, `${auto.parNom} n'a plus accès au Planner : rallume « Publier tout seul » à ton nom.`, maintenant);
  const marque = await prisma.marque.findUniqueOrThrow({ where: { id: marqueId }, select: { fuseau: true } });

  const raison = await raisonDAttendre(p, marque.fuseau, maintenant);
  if (raison) {
    await decider(membre, marqueId, propositionId, (avant) => ({ ...avant, seul: raison })).catch(() => undefined);
    return;
  }
  const canaux = await prisma.canal.findMany({ where: { id: { in: p.canalIds }, marqueId }, select: { id: true, reseau: true } });
  const { publicationIds, blocage } = await accepterPropositionAgent(membre, { marqueId, propositionId, posts: postsDeLaProposition(p, canaux), programmer: true }, maintenant, true);
  if (!blocage) return;
  // Un contrôle bloque : pas de brouillon laissé derrière, la proposition revient à l'équipe avec la raison.
  for (const idCree of publicationIds) await supprimerPublication(membre, idCree);
  await decider(membre, marqueId, propositionId, (avant) => ({ ...avant, statut: "a_decider", decideLe: null, decidePar: null, publicationId: null, publicationIds: [], seul: blocage }), "acceptee");
}

// ───────────────────────── Story après chaque vidéo (contrat, section 77) ─────────────────────────

export async function activerStories(acteur: Acteur, marqueId: string, actif: boolean, maintenant: Date = new Date()): Promise<void> {
  const { membre } = await exigerEquipeSur(acteur, marqueId, "ecriture");
  await changer(membre, marqueId, (avant) => ({ ...exigerAgent(avant), stories: { actif, parId: membre.id, parNom: membre.nom, changeLe: maintenant.toISOString() } }));
  await audit(actif ? "agent.stories_allumees" : "agent.stories_eteintes", { userId: membre.id, entite: "Marque", entiteId: marqueId });
}

/**
 * Appelé par le moteur : une vidéo de l'agent vient de paraître sur Instagram, sa story suit quelques minutes après.
 * Créée après la parution, elle n'annonce jamais une vidéo annulée ou en échec. Par la connexion officielle, la story
 * est la vidéo ; par une fenêtre, Instagram ne prend qu'une image : c'est la couverture. Un seul essai par vidéo.
 */
export async function publierStories(maintenant: Date = new Date(), marqueIds?: readonly string[]): Promise<number> {
  const lignes = await prisma.reglage.findMany({
    where: { cle: marqueIds ? { in: marqueIds.map(cleAgent) } : { startsWith: "agent:" }, valeur: { contains: '"stories":{"actif":true' } },
    select: { cle: true, valeur: true },
  });
  let creees = 0;
  for (const l of lignes) {
    const marqueId = l.cle.slice("agent:".length);
    const agent = lireValeur(l.valeur);
    if (!agent?.actif || !agent.stories?.actif) continue;
    const attendues = agent.propositions.filter((p) => p.statut === "acceptee" && !p.story && p.montage && !FORMATS_IMAGES.includes(p.montage.plan.format));
    if (attendues.length === 0) continue;
    const depuis = new Date(Math.max(maintenant.getTime() - STORY_FENETRE_HEURES * 3_600_000, new Date(agent.stories.changeLe).getTime()));
    const parues = await prisma.cible.findMany({
      where: { publicationId: { in: attendues.flatMap((p) => p.publicationIds) }, statut: "PUBLIE", publieLe: { gte: depuis }, canal: { reseau: "INSTAGRAM", actif: true } },
      select: {
        publicationId: true,
        options: true,
        canal: { select: { id: true, fournisseur: true } },
        publication: { select: { fuseau: true, medias: { orderBy: { position: "asc" }, take: 1, select: { media: { select: { id: true, type: true, dureeSecondes: true } } } } } },
      },
    });
    if (parues.length === 0) continue;
    const membre = await membreAutonome(agent.stories.parId);
    if (!membre) continue;
    for (const c of parues) {
      const p = attendues.find((x) => x.publicationIds.includes(c.publicationId))!;
      const video = c.publication.medias[0]?.media;
      const enVideo = c.canal.fournisseur === "META" && video?.type === "VIDEO" && (video.dureeSecondes ?? Infinity) <= STORY_VIDEO_MAX_SECONDES;
      const mediaId = enVideo ? video.id : ((c.options as OptionsCible | null)?.instagram?.couverture?.mediaId ?? p.montage?.couvertureId ?? null);
      const noter = (story: NonNullable<PropositionAgent["story"]>, attendue: boolean) =>
        decider(membre, marqueId, p.id, (avant) => {
          if (attendue && avant.story) throw new ErreurMetier("Cette vidéo a déjà sa story.");
          return { ...avant, story };
        }, "acceptee");
      // Réservée d'abord : jamais deux stories pour une vidéo, même si la suite s'interrompt.
      try {
        await noter({ publicationId: null, raison: mediaId ? "Création interrompue." : "Pas d'image de couverture." }, true);
      } catch (erreur) {
        if (erreur instanceof ErreurMetier) continue;
        throw erreur;
      }
      if (!mediaId) continue;
      let publicationId: string | null = null;
      try {
        ({ id: publicationId } = await creerPublication(membre, {
          marqueId,
          titre: `${TITRE_STORY}${p.idee}`.slice(0, 200),
          texte: "",
          heureLocale: utcVersLocal(new Date(maintenant.getTime() + STORY_DELAI_MINUTES * 60_000), c.publication.fuseau),
          mediaIds: [mediaId],
          cibles: [{ canalId: c.canal.id, format: "STORY" }],
        }));
        await programmer(membre, publicationId);
        await noter({ publicationId, raison: null }, false);
        creees += 1;
      } catch (erreur) {
        if (publicationId) await supprimerPublication(membre, publicationId).catch(() => undefined);
        await noter({ publicationId: null, raison: erreur instanceof ErreurMetier ? erreur.message : "La story n'a pas pu être créée." }, false);
        if (!(erreur instanceof ErreurMetier)) console.error("[agent] story", erreur);
      }
    }
  }
  return creees;
}

/** Appelé par le moteur : coupe « Publier tout seul » dès qu'un envoi de l'agent échoue ou qu'un compte visé est à reconnecter. */
export async function surveillerAutonomie(maintenant: Date = new Date(), marqueIds?: readonly string[]): Promise<number> {
  const lignes = await prisma.reglage.findMany({
    where: { cle: marqueIds ? { in: marqueIds.map(cleAgent) } : { startsWith: "agent:" }, valeur: { contains: '"autonome":{"actif":true' } },
    select: { cle: true, valeur: true },
  });
  let coupes = 0;
  for (const l of lignes) {
    const marqueId = l.cle.slice("agent:".length);
    const agent = lireValeur(l.valeur);
    if (!agent?.autonome?.actif) continue;
    const prevues = await prisma.cible.findMany({
      where: { statut: { not: "ANNULE" }, publication: { marqueId, titre: { startsWith: TITRE_AGENT }, dateProgrammee: { gte: maintenant } } },
      select: { canalId: true },
    });
    const raison = await raisonDArret(marqueId, new Date(agent.autonome.changeLe), [...new Set(prevues.map((c) => c.canalId))]);
    if (raison) {
      await couper(marqueId, agent, raison, maintenant);
      coupes += 1;
    }
  }
  return coupes;
}
