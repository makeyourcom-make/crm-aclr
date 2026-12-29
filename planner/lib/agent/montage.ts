/**
 * Vidéo montée sur le poste pour une proposition (contrat, section 47).
 *
 *   verifierMontage(...)      le plan de Claude tient-il : vidéos regardées, passages lisibles, auteurs tagués
 *   demanderMontage(...)      met le travail dans la file du poste
 *   autoriserDepot(...)       le poste demande où envoyer ses deux fichiers
 *   rangerMontage(...)        les deux fichiers entrent dans la médiathèque du client
 *
 * Travail SUIVRE_ACTIVITE de mode « monter », sans `canalId`, comme les regards
 * (section 46) : il passe après les publications et n'ouvre aucune page du réseau.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

import type { Reseau } from "@myc/planner-prisma";

import { planPourLePoste, SchemaBande } from "@planner/lib/agent/bande";
import { contraste, estEcartee, FORMAT_REPOS, FORMATS_CREES, FORMATS_LIBRES, FORMATS_MONTAGE, FORMATS_PRESENTATION, LISTE_FORMATS, PLANCHES, SchemaPresentation, SON_REPOS, type EtatMontage, type FormatMontage, type PropositionAgent } from "@planner/lib/agent/regles";
import { prisma } from "@planner/lib/db";
import { ErreurMetier } from "@planner/lib/erreurs";
import { enregistrerMedia } from "@planner/lib/medias";
import { confirmerEnvoiBlob } from "@planner/lib/medias/blob";
import { FORMATS } from "@planner/lib/medias/regles";
import type { Acteur, ActeurUtilisateur } from "@planner/lib/permissions";
import { modeStockage, stockage } from "@planner/lib/stockage";
import { etatTendances } from "@planner/lib/tendances";

const videoId = z.string().trim().min(1).max(80);
const instant = z.number().min(0).max(600);
// Lettres (accents, « », ’ compris), chiffres, ponctuation et espaces : jamais d'émoji, que les polices du poste n'ont pas.
const SANS_EMOJI = /^[\p{L}\p{M}\p{N}\p{P}\p{Zs}\p{Sc}+=<>|~^°\n]*$/u;
const titre = (max: number) =>
  z.string().trim().max(max, `Le titre de la couverture : ${max} caractères au plus.`).regex(SANS_EMOJI, "Le titre de la couverture s'écrit sans émoji.");
const phrase = z.string().trim().max(240, "Une phrase de planche : 240 caractères au plus.").regex(SANS_EMOJI, "Les phrases des planches s'écrivent sans émoji.");

/** Les comptes qu'un format créé peut viser (section 58). */
export const RESEAUX_DU_FORMAT: Partial<Record<FormatMontage, readonly Reseau[]>> = {
  bande_annonce: ["INSTAGRAM", "FACEBOOK", "TIKTOK", "YOUTUBE"],
  livre: ["INSTAGRAM", "FACEBOOK", "TIKTOK", "YOUTUBE"],
  lecture: ["INSTAGRAM", "FACEBOOK", "TIKTOK", "YOUTUBE"],
  carrousel: ["INSTAGRAM", "FACEBOOK"],
  visuel: ["INSTAGRAM", "FACEBOOK", "GBP"],
  story: ["INSTAGRAM", "FACEBOOK"],
};

export const SchemaMontage = z
  .object({
    format: z.enum(LISTE_FORMATS).default("rafale"),
    titre: titre(80).min(1, "Le titre de la couverture est à remplir."),
    sousTitre: titre(24).default(""),
    position: z.enum(["haut", "bas"]).default("bas"),
    voitures: z
      .array(z.object({ videoId, passages: z.array(instant).min(1).max(10), nom: titre(10).min(1).optional() }))
      .max(6)
      .default([])
      .refine((l) => new Set(l.map((v) => v.videoId)).size === l.length, "Une vidéo est indiquée deux fois."),
    question: titre(22).min(1).optional(),
    accroche: titre(32).min(1).optional(),
    zone: z
      .object({ haut: z.number().min(0).max(1), bas: z.number().min(0).max(1) })
      .refine((z) => z.bas - z.haut >= 0.2, "La zone du jeu : bas moins haut, 0,2 au moins.")
      .optional(),
    /** Formats créés : la couverture est la première planche. */
    couverture: z.object({ videoId, instant }).optional(),
    planches: z.array(z.object({ mediaId: videoId.nullable().default(null), texte: phrase.default(""), titre: titre(80).optional() })).max(9).optional(),
    bande: SchemaBande.optional(),
    presentation: SchemaPresentation.optional(),
    son: z.object({ videoId }).nullable().default(null),
  })
  .superRefine((m, ctx) => {
    if (m.format === "bande_annonce") {
      const autres = m.planches || m.presentation || m.voitures.length > 0 || m.son || m.question || m.accroche || m.zone;
      if (!m.bande || autres) ctx.addIssue({ code: "custom", path: ["bande"], message: "Format « bande_annonce » : le titre et `bande` (les plans, la fin), rien d'autre." });
      return;
    }
    if (m.bande) ctx.addIssue({ code: "custom", path: ["bande"], message: "`bande` va seulement avec le format « bande_annonce »." });
    if (m.presentation) {
      const { couleurs: c, ...mots } = m.presentation;
      const dire = (message: string) => ctx.addIssue({ code: "custom", path: ["presentation"], message });
      if (!FORMATS_PRESENTATION.includes(m.format)) dire(`Une présentation va seulement avec : ${FORMATS_PRESENTATION.join(", ")}.`);
      if (contraste(c.encre, c.fond) < 4.5) dire("Le texte (encre) ne se lit pas sur le fond : choisis des couleurs plus éloignées.");
      if (Object.values(mots).some((t) => !SANS_EMOJI.test(t))) dire("L'étiquette, le surtitre et la devise s'écrivent sans émoji.");
      if (m.planches?.slice(1).some((p) => !p.titre)) dire("Avec une présentation, chaque planche après la première a son titre (court), et sa phrase dans texte.");
    } else {
      if (m.titre.length > 40) ctx.addIssue({ code: "custom", path: ["titre"], message: "Le titre de la couverture : 40 caractères au plus." });
      if (m.planches?.some((p) => !p.texte)) ctx.addIssue({ code: "custom", path: ["planches"], message: "Chaque planche a sa phrase." });
      if (m.planches?.some((p) => p.titre)) ctx.addIssue({ code: "custom", path: ["planches"], message: "Le titre d'une planche demande une présentation." });
    }
    if (FORMATS_CREES.includes(m.format)) {
      const [min, max] = PLANCHES[m.format] ?? [1, 1];
      const n = m.planches?.length ?? 0;
      if (n < min || n > max) ctx.addIssue({ code: "custom", path: ["planches"], message: `Format « ${m.format} » : ${min === max ? `${min} planche` : `de ${min} à ${max} planches`}.` });
      else if (!m.planches?.[0]?.mediaId) ctx.addIssue({ code: "custom", path: ["planches"], message: `Format « ${m.format} » : la première planche montre une image de la médiathèque (mediaId).` });
      else if (m.format === "lecture" && m.planches.slice(1).some((p) => p.mediaId)) ctx.addIssue({ code: "custom", path: ["planches"], message: "Format « lecture » : seule la première planche a une image (la couverture) ; les suivantes sont les phrases de l'extrait." });
      if (m.voitures.length > 0 || m.son || m.question || m.accroche || m.zone) {
        ctx.addIssue({ code: "custom", path: ["format"], message: `Format « ${m.format} » : seulement le titre, le sous-titre et les planches (ni vidéo reprise, ni son, ni question, ni accroche, ni zone).` });
      }
      return;
    }
    if (m.titre.length > 16) ctx.addIssue({ code: "custom", path: ["titre"], message: "Le titre de la couverture : 16 caractères au plus." });
    if (m.planches) ctx.addIssue({ code: "custom", path: ["planches"], message: "Les planches servent seulement aux formats créés : livre, lecture, carrousel, visuel, story." });
    if (!m.couverture) ctx.addIssue({ code: "custom", path: ["couverture"], message: "Indique la couverture : une des vidéos, à l'instant choisi." });
    if ((m.question || m.voitures.some((v) => v.nom)) && m.format !== "duel" && m.format !== "trio") {
      ctx.addIssue({ code: "custom", path: ["question"], message: "Les noms à l'écran et la question servent seulement au duel et au trio." });
    }
    if (m.format === "clip") {
      const [debut, fin] = m.voitures[0]?.passages ?? [];
      if (!m.accroche) ctx.addIssue({ code: "custom", path: ["accroche"], message: "Format « clip » : écris l'accroche affichée en haut de l'écran." });
      if (m.son) ctx.addIssue({ code: "custom", path: ["son"], message: "Format « clip » : la vidéo garde son son d'origine, sans son repris." });
      if (debut !== undefined && fin !== undefined && !(fin - debut >= 5 && fin - debut <= 40)) {
        ctx.addIssue({ code: "custom", path: ["voitures"], message: "Format « clip » : passages = [début, fin], de 5 à 40 secondes d'un seul tenant." });
      }
    } else if (m.zone) ctx.addIssue({ code: "custom", path: ["zone"], message: "La zone du jeu sert seulement au format « clip »." });
    else if (m.accroche) ctx.addIssue({ code: "custom", path: ["accroche"], message: "L'accroche sert seulement au format « clip »." });
    const regle = FORMATS_MONTAGE[m.format];
    const [vMin, vMax] = regle.voitures;
    const [pMin, pMax] = regle.passages;
    const total = m.voitures.reduce((n, v) => n + v.passages.length, 0);
    const dire = (message: string) => ctx.addIssue({ code: "custom", path: ["voitures"], message: `Format « ${m.format} » : ${message}` });
    if (m.voitures.length < vMin) dire(`${vMin} vidéos au moins.`);
    else if (m.voitures.length > vMax) dire(`${vMax} vidéos au plus.`);
    else if (total < pMin || total > pMax) dire(pMin === pMax ? `il faut ${pMin} passages en tout.` : `de ${pMin} à ${pMax} passages en tout.`);
    else if ((m.format === "duel" || m.format === "trio") && new Set(m.voitures.map((v) => v.passages.length)).size > 1) dire("autant de passages pour chaque voiture.");
    else if (m.format === "rafale" && m.voitures.some((v) => v.passages.length < 2)) dire("2 passages au moins par vidéo.");
  });

type Montage = NonNullable<PropositionAgent["montage"]>;

export async function verifierMontage(
  acteur: Acteur,
  marqueId: string,
  plan: z.infer<typeof SchemaMontage>,
  texte: string,
  deja: readonly Pick<PropositionAgent, "statut" | "montage">[],
): Promise<Montage> {
  if (FORMATS_CREES.includes(plan.format)) return verifierCreation(marqueId, plan);
  const { videos } = await etatTendances(acteur, marqueId);
  const prises = new Set(deja.filter((p) => !estEcartee(p)).flatMap((p) => p.montage?.plan.voitures.map((v) => v.videoId) ?? []));
  const auteurs: string[] = [];
  for (const { videoId: v, passages } of plan.voitures) {
    const video = videos.find((x) => x.id === v);
    if (!video || video.reseau !== "TIKTOK" || video.ecartee || !video.releve) throw new ErreurMetier(`« ${v} » n'est pas une vidéo TikTok déjà regardée pour ce client.`);
    if (prises.has(v)) throw new ErreurMetier(`La vidéo de @${video.auteur} (${v}) est déjà dans une autre proposition : choisis-en une autre.`);
    // Duel et trio : le dernier passage de chaque voiture sert aussi à l'écran de choix, plus long.
    const fin = video.releve.vuSecondes - FORMATS_MONTAGE[plan.format].parcours - 0.1;
    if (passages.some((t) => t > fin)) throw new ErreurMetier(`Un passage de ${v} tombe trop près de la fin : ${Math.max(0, Math.floor(fin * 10) / 10)} s au plus.`);
    const ranges = [...passages].sort((a, b) => a - b);
    if (ranges.some((t, i) => i > 0 && t - ranges[i - 1] < 0.4)) throw new ErreurMetier(`Deux passages de ${v} montrent presque la même image : espace-les de 0,4 s au moins.`);
    if (!auteurs.includes(video.auteur)) auteurs.push(video.auteur);
  }
  const couverture = plan.couverture!;
  if (!plan.voitures.some((v) => v.videoId === couverture.videoId)) throw new ErreurMetier("La couverture vient d'une des vidéos du montage.");
  // Varier (section 54) : les montages les plus récents d'abord, ceux de ce dépôt compris.
  const recents = deja.filter((p) => !estEcartee(p) && p.montage).map((p) => p.montage!);
  const formats = recents.slice(0, FORMAT_REPOS).map((m) => m.plan.format ?? "rafale");
  if (!FORMATS_LIBRES.includes(plan.format) && formats.includes(plan.format)) {
    throw new ErreurMetier(`Le format « ${plan.format} » vient d'être utilisé : choisis-en un autre pour varier (${LISTE_FORMATS.filter((f) => !formats.includes(f)).join(", ")}).`);
  }
  const oublies = auteurs.filter((a) => !texte.toLowerCase().includes(`@${a}`));
  let sonRepris: string | null = null;
  if (plan.son) {
    const { videoId: v } = plan.son;
    const video = videos.find((x) => x.id === v);
    if (!video || video.reseau !== "TIKTOK" || video.ecartee || !video.releve?.son.titre) throw new ErreurMetier(`Le son de « ${v} » n'est pas connu : choisis celui d'une vidéo TikTok déjà regardée.`);
    sonRepris = [video.releve.son.titre, video.releve.son.artiste].filter(Boolean).join(", ");
    if (recents.slice(0, SON_REPOS).some((m) => m.sonRepris === sonRepris)) {
      throw new ErreurMetier(`Le son « ${sonRepris} » a servi dans un des ${SON_REPOS} derniers montages : choisis-en un autre, ou aucun (musique créée).`);
    }
  }
  if (oublies.length > 0) throw new ErreurMetier(`Tague chaque auteur dans le texte : il manque ${oublies.map((a) => `@${a}`).join(", ")}.`);
  return { plan: { ...plan, couverture, planches: undefined }, sonRepris, auteurs, travailId: null, couvertureId: null };
}

/** Formats créés (section 58) : les images viennent de la médiathèque du client, rien n'est repris d'ailleurs. */
async function verifierCreation(marqueId: string, plan: z.infer<typeof SchemaMontage>): Promise<Montage> {
  if (plan.bande) return verifierBande(marqueId, plan, plan.bande);
  const planches = plan.planches ?? [];
  const ids = [...new Set(planches.flatMap((p) => (p.mediaId ? [p.mediaId] : [])))];
  const images = await prisma.media.count({ where: { id: { in: ids }, marqueId, type: "IMAGE" } });
  if (images !== ids.length) throw new ErreurMetier("Une image des planches n'est pas une image de la médiathèque de ce client (lister_medias).");
  return {
    plan: { ...plan, voitures: [], planches, couverture: { videoId: planches[0].mediaId!, instant: 0 } },
    sonRepris: null,
    auteurs: [],
    travailId: null,
    couvertureId: null,
  };
}

/** Bande-annonce (section 99) : images et vidéos du client seulement ; l'objet de la fin est une image. */
async function verifierBande(marqueId: string, plan: z.infer<typeof SchemaMontage>, bande: NonNullable<z.infer<typeof SchemaMontage>["bande"]>): Promise<Montage> {
  const ids = [...new Set([bande.fin.mediaId, ...bande.plans.flatMap((p) => p.mediaId ?? [])])];
  const medias = new Map((await prisma.media.findMany({ where: { id: { in: ids }, marqueId, type: { in: ["IMAGE", "VIDEO"] } }, select: { id: true, type: true, dureeSecondes: true } })).map((m) => [m.id, m]));
  if (medias.size !== ids.length) throw new ErreurMetier("Un décor n'est ni une image ni une vidéo de la médiathèque de ce client (lister_medias).");
  if (medias.get(bande.fin.mediaId)?.type !== "IMAGE") throw new ErreurMetier("La fin montre l'objet en relief : donne une image (la couverture du livre, la photo du produit).");
  for (const p of bande.plans) {
    const m = p.mediaId ? medias.get(p.mediaId) : undefined;
    if (m?.type === "VIDEO" && m.dureeSecondes && (p.debut ?? 0) + p.duree > m.dureeSecondes + 0.2) throw new ErreurMetier(`Un plan commence trop tard dans sa vidéo, qui dure ${Math.round(m.dureeSecondes)} s : avance \`debut\`.`);
  }
  return { plan: { ...plan, voitures: [], planches: undefined, couverture: { videoId: bande.fin.mediaId, instant: 0 } }, sonRepris: null, auteurs: [], travailId: null, couvertureId: null };
}

/** Le format créé peut-il viser ces comptes ? Sinon, la raison. */
export function comptesDuFormat(format: FormatMontage, reseaux: readonly Reseau[]): string | null {
  const permis = RESEAUX_DU_FORMAT[format];
  if (!permis) return null;
  const hors = reseaux.filter((r) => !permis.includes(r));
  return hors.length === 0 ? null : `Le format « ${format} » ne se publie pas sur ${[...new Set(hors)].join(", ")} : vise seulement ${permis.join(", ")}.`;
}

/** Le travail attend si le poste est éteint : il se fera à son retour. */
export async function demanderMontage(membre: ActeurUtilisateur, marqueId: string, p: Pick<PropositionAgent, "id" | "montage">): Promise<string | null> {
  if (!p.montage) return null;
  const cree = FORMATS_CREES.includes(p.montage.plan.format);
  const [canal, { videos }, deja] = await Promise.all([
    // Le montage n'ouvre aucune page : un format créé passe par n'importe quelle fenêtre TikTok connectée du poste.
    prisma.canal.findFirst({
      where: { ...(cree ? {} : { marqueId }), reseau: "TIKTOK", actif: true, fournisseur: "NAVIGATEUR", statutConnexion: "CONNECTE", sessionId: { not: null } },
      orderBy: [{ id: "asc" }],
      select: { sessionId: true },
    }),
    etatTendances(membre, marqueId),
    // Une musique différente à chaque montage du client.
    prisma.travailPoste.count({ where: { type: "SUIVRE_ACTIVITE", AND: [{ charge: { path: ["mode"], equals: "monter" } }, { charge: { path: ["marqueId"], equals: marqueId } }] } }),
  ]);
  if (!canal?.sessionId) return null;
  const { plan } = p.montage;
  const source = (v: string) => {
    const video = videos.find((x) => x.id === v);
    return { id: v, url: video?.url ?? "", auteur: video?.auteur ?? "" };
  };
  // Choisi ici : le poste ne transmet aux parcours que la charge, qui doit donc porter le numéro du travail.
  const travailId = `montage-${randomUUID()}`;
  if (cree) return demanderCreation(membre, marqueId, p, canal.sessionId, travailId, deja);
  await prisma.travailPoste.create({
    data: {
      id: travailId,
      type: "SUIVRE_ACTIVITE",
      sessionId: canal.sessionId,
      aBlanc: true,
      charge: {
        mode: "monter",
        travailId,
        marqueId,
        propositionId: p.id,
        parId: membre.id,
        montage: {
          format: plan.format,
          titre: plan.titre.toUpperCase(),
          sousTitre: plan.sousTitre.toUpperCase(),
          position: plan.position,
          graine: deja,
          voitures: plan.voitures.map((v) => ({ ...source(v.videoId), passages: v.passages, ...(v.nom ? { nom: v.nom.toUpperCase() } : {}) })),
          ...(plan.question ? { question: plan.question.toUpperCase() } : {}),
          ...(plan.accroche ? { accroche: plan.accroche.toUpperCase() } : {}),
          ...(plan.zone ? { zone: plan.zone } : {}),
          couverture: { id: plan.couverture.videoId, instant: plan.couverture.instant },
          son: plan.son && source(plan.son.videoId),
        },
      },
    },
  });
  return travailId;
}

/** Formats créés : le poste reçoit le lien de chaque image de la médiathèque et la phrase de chaque planche. */
async function demanderCreation(membre: ActeurUtilisateur, marqueId: string, p: Pick<PropositionAgent, "id" | "montage">, sessionId: string, travailId: string, graine: number): Promise<string> {
  const { plan } = p.montage!;
  const planches = plan.planches ?? [];
  const [medias, marque] = await Promise.all([
    prisma.media.findMany({ where: { marqueId, id: { in: plan.bande ? [plan.bande.fin.mediaId, ...plan.bande.plans.flatMap((x) => x.mediaId ?? [])] : planches.flatMap((x) => x.mediaId ?? []) } }, select: { id: true, url: true, type: true } }),
    prisma.marque.findUniqueOrThrow({ where: { id: marqueId }, select: { nom: true } }),
  ]);
  const url = new Map(medias.map((m) => [m.id, m.url]));
  await prisma.travailPoste.create({
    data: {
      id: travailId,
      type: "SUIVRE_ACTIVITE",
      sessionId,
      aBlanc: true,
      charge: {
        mode: "monter",
        travailId,
        marqueId,
        propositionId: p.id,
        parId: membre.id,
        montage: {
          format: plan.format,
          titre: plan.titre,
          sousTitre: plan.sousTitre,
          position: plan.position,
          graine,
          signature: marque.nom,
          // Les titres passent par la présentation : c'est elle que le poste transmet telle quelle.
          ...(plan.presentation ? { presentation: { ...plan.presentation, titres: planches.map((x) => x.titre ?? "") } } : {}),
          ...(plan.bande
            ? planPourLePoste(plan.bande, new Map(medias.map((m) => [m.id, { url: m.url, video: m.type === "VIDEO" }])))
            : { planches: planches.map((x) => ({ url: x.mediaId ? (url.get(x.mediaId) ?? null) : null, texte: x.texte })) }),
        },
      },
    },
  });
  return travailId;
}

/** Le poste a fini, ses fichiers entrent dans la médiathèque : ce n'est un échec qu'au-delà. */
const RANGEMENT_MAX = 3 * 60_000;

/** Déduit du travail du poste : un poste coupé en plein montage se voit tout seul. */
export async function etatsMontage(propositions: readonly Pick<PropositionAgent, "id" | "montage" | "mediaIds">[]): Promise<Record<string, EtatMontage>> {
  const avec = propositions.filter((p) => p.montage);
  const travaux = new Map(
    (await prisma.travailPoste.findMany({
      where: { id: { in: avec.flatMap((p) => p.montage?.travailId ?? []) } },
      select: { id: true, statut: true, message: true, termineLe: true },
    })).map((t) => [t.id, t]),
  );
  return Object.fromEntries(
    avec.map((p): [string, EtatMontage] => {
      if (p.mediaIds.length > 0) return [p.id, { etat: "pret", message: null }];
      const t = p.montage?.travailId ? travaux.get(p.montage.travailId) : undefined;
      if (t?.statut === "EN_ATTENTE" || t?.statut === "EN_COURS") return [p.id, { etat: "en_cours", message: null }];
      if (t?.statut === "FAIT" && t.termineLe && Date.now() - t.termineLe.getTime() < RANGEMENT_MAX) return [p.id, { etat: "en_cours", message: null }];
      const message = !t
        ? "Aucune fenêtre TikTok connectée pour ce client : la vidéo n'a pas pu être montée. Reconnecte-la, puis relance."
        : ((t.statut === "ECHEC" ? t.message : null) ?? "La vidéo a été montée mais n'a pas pu être rangée. Relance le montage.");
      return [p.id, { etat: "rate", message }];
    }),
  );
}

export async function annulerMontage(travailId: string | null): Promise<void> {
  if (!travailId) return;
  await prisma.travailPoste.updateMany({ where: { id: travailId, statut: "EN_ATTENTE" }, data: { statut: "ANNULE", termineLe: new Date(), message: "Proposition refusée avant le montage." } });
}

// ───────────────────────── Fichiers rendus par le poste ─────────────────────────

const SchemaCharge = z.object({ mode: z.literal("monter"), marqueId: z.string(), propositionId: z.string(), parId: z.string() });
const FICHIERS = { video: FORMATS.mp4, couverture: FORMATS.jpeg, image: FORMATS.jpeg } as const;
const POIDS_MAX = { video: 120 * 1024 * 1024, couverture: 8 * 1024 * 1024, image: 8 * 1024 * 1024 } as const;
export const SchemaDepotPoste = z.object({ travailId: z.string().trim().min(1).max(80), fichier: z.enum(["video", "couverture", "image"]) });

async function chargeEnCours(travailId: string) {
  const travail = await prisma.travailPoste.findFirst({ where: { id: travailId, type: "SUIVRE_ACTIVITE", statut: "EN_COURS" }, select: { charge: true } });
  const charge = SchemaCharge.safeParse(travail?.charge);
  if (!charge.success) throw new ErreurMetier("Ce montage n'est plus en cours.");
  return charge.data;
}

/** En ligne : un jeton d'un quart d'heure, pour ce seul chemin. En local : le poste envoie le fichier ici même. */
export async function autoriserDepot(saisie: z.infer<typeof SchemaDepotPoste>) {
  const { marqueId } = await chargeEnCours(saisie.travailId);
  if (modeStockage() !== "blob") return { mode: "local" as const };
  const format = FICHIERS[saisie.fichier];
  const chemin = `${marqueId}/${randomBytes(18).toString("hex")}.${format.extension}`;
  const { generateClientTokenFromReadWriteToken } = await import("@vercel/blob/client");
  const jeton = await generateClientTokenFromReadWriteToken({
    token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN,
    pathname: chemin,
    allowedContentTypes: [format.mime],
    maximumSizeInBytes: POIDS_MAX[saisie.fichier],
    validUntil: Date.now() + 15 * 60_000,
    addRandomSuffix: false,
  });
  return { mode: "blob" as const, chemin, jeton, type: format.mime };
}

export async function recevoirDepotLocal(saisie: z.infer<typeof SchemaDepotPoste>, donnees: Uint8Array): Promise<{ url: string }> {
  const { marqueId } = await chargeEnCours(saisie.travailId);
  if (modeStockage() === "blob") throw new ErreurMetier("Les fichiers partent directement au stockage.");
  if (donnees.length === 0 || donnees.length > POIDS_MAX[saisie.fichier]) throw new ErreurMetier("Fichier vide ou trop lourd.");
  const { extension, mime } = FICHIERS[saisie.fichier];
  return stockage().enregistrer({ marqueId, extension, mime, source: { donnees } });
}

const fichier = z.object({ url: z.string().min(1).max(2000), octets: z.number().int().positive() });
const SchemaRendu = z.union([
  z.object({ mode: z.literal("monter"), dureeSecondes: z.number().positive().max(120), video: fichier, couverture: fichier }),
  // Formats créés en images (section 58) : carrousel, visuel, story.
  z.object({ mode: z.literal("monter"), images: z.array(fichier.extend({ largeur: z.number().int().positive(), hauteur: z.number().int().positive() })).min(1).max(10) }),
]);

export async function rangerMontage(travailId: string, attendu: (marqueId: string, propositionId: string) => Promise<boolean>) {
  const travail = await prisma.travailPoste.findUnique({ where: { id: travailId }, select: { type: true, issue: true, charge: true, resultat: true } });
  const charge = SchemaCharge.safeParse(travail?.charge);
  if (travail?.type !== "SUIVRE_ACTIVITE" || !charge.success || travail.issue !== "fait") return null;
  const { marqueId, propositionId, parId } = charge.data;
  const rendu = SchemaRendu.parse(travail.resultat);
  const auteur = await prisma.user.findUnique({ where: { id: parId }, select: { id: true, nom: true, role: true, toutesLesMarques: true, actif: true } });
  if (!auteur?.actif || !(await attendu(marqueId, propositionId))) return null;
  const membre: ActeurUtilisateur = { type: "utilisateur", id: auteur.id, nom: auteur.nom, role: auteur.role, toutesLesMarques: auteur.toutesLesMarques };

  const ranger = async (quoi: "video" | "couverture" | "image", { url, octets }: z.infer<typeof fichier>, nom: string, mesures: { largeur: number; hauteur: number; dureeSecondes?: number }) => {
    if (modeStockage() === "blob") return (await confirmerEnvoiBlob(membre, { marqueId, url, nom, ...mesures })).id;
    const cle = stockage().cleDepuisUrl(url);
    if (!cle?.startsWith(`${marqueId}/`)) throw new ErreurMetier("Ce fichier n'appartient pas à ce client.");
    return (await enregistrerMedia(membre, { marqueId, cle, url, nom, format: FICHIERS[quoi], tailleOctets: octets, mesures })).id;
  };
  const nom = `montage-${propositionId.slice(0, 8)}`;
  if ("images" in rendu) {
    const mediaIds: string[] = [];
    for (const [i, image] of rendu.images.entries()) mediaIds.push(await ranger("image", image, `${nom}-${i + 1}.jpg`, { largeur: image.largeur, hauteur: image.hauteur }));
    return { membre, marqueId, propositionId, mediaIds, couvertureId: null };
  }
  const vertical = { largeur: 1080, hauteur: 1920 };
  const videoId = await ranger("video", rendu.video, `${nom}.mp4`, { ...vertical, dureeSecondes: rendu.dureeSecondes });
  return { membre, marqueId, propositionId, mediaIds: [videoId], couvertureId: await ranger("couverture", rendu.couverture, `${nom}-couverture.jpg`, vertical) };
}
