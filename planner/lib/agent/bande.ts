/**
 * Bande-annonce montée plan par plan (contrat, section 99). Sans base : utilisable partout.
 *
 * Quand la personne donne un Reel en exemple, sa construction est refaite avec la matière du client :
 * mêmes durées, mêmes coupes, même genre de texte, même fin. Le décor d'un plan est une image ou une
 * vidéo de la médiathèque du client, ou une matière dessinée par l'ordinateur ; jamais les images de l'exemple.
 */
import { z } from "zod";

export const MATIERES = { noir: "noir complet", fete: "fête : lumières floues et silhouettes qui dansent", flammes: "flammes", fumee: "fumée", pluie: "pluie de nuit" } as const;
export const TEINTES = ["naturel", "froid", "bleu", "rouge", "chaud", "vert", "gris"] as const;
export const MOUVEMENTS = ["avant", "arriere", "gauche", "droite", "descendre", "fixe"] as const;
export const AMBIANCES = ["angoisse", "mystere", "epique", "douceur"] as const;
export const EFFETS = ["braises", "vacille", "chaleur", "secousse", "flou", "fumee", "musique"] as const;
export const PLANS_BANDE = [3, 14] as const;
export const DUREE_BANDE = [10, 45] as const;
/** Une lettre tapée à la machine (même valeur que `CADENCE`, poste/montage/bande.py). */
const LETTRE = 0.085;

const SANS_EMOJI = /^[\p{L}\p{M}\p{N}\p{P}\p{Zs}\p{Sc}+=<>|~^°\n]*$/u;
const mots = (max: number, quoi: string) =>
  z.string().trim().max(max, `${quoi} : ${max} caractères au plus.`).regex(SANS_EMOJI, `${quoi} : sans émoji.`).refine((t) => !/[—–]/.test(t), `${quoi} : jamais de grand tiret.`);
const mediaId = z.string().trim().min(1).max(80);
const cadre = z
  .tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0.12).max(1)])
  .refine(([x, , l]) => x + l <= 1.001, "Le cadre sort de l'image : gauche plus largeur, 1 au plus.");

const SchemaPlan = z
  .object({
    mediaId: mediaId.nullable().default(null),
    matiere: z.enum(Object.keys(MATIERES) as [keyof typeof MATIERES, ...(keyof typeof MATIERES)[]]).optional(),
    debut: z.number().min(0).max(3600).optional(),
    cadre: cadre.optional(),
    cadreFin: cadre.optional(),
    mouvement: z.enum(MOUVEMENTS).default("avant"),
    teinte: z.enum(TEINTES).default("naturel"),
    lumiere: z.number().min(0.2).max(1.3).default(1),
    effets: z.array(z.enum(EFFETS)).max(EFFETS.length).default([]),
    entree: z.enum(["coupe", "eclairs", "noir"]).default("coupe"),
    texte: mots(90, "La phrase d'un plan").default(""),
    style: z.enum(["impact", "machine"]).default("impact"),
    place: z.enum(["haut", "centre", "bas"]).default("centre"),
    suite: z.boolean().default(false),
    duree: z.number().min(0.4, "Un plan dure 0,4 s au moins.").max(6, "Un plan dure 6 s au plus."),
  })
  .refine((p) => Boolean(p.mediaId) !== Boolean(p.matiere), "Chaque plan a un décor, et un seul : `mediaId` (image ou vidéo du client) ou `matiere`.")
  .refine((p) => !p.cadreFin || Boolean(p.cadre && p.mediaId), "`cadreFin` demande un `cadre` de départ, sur une image ou une vidéo.")
  .refine((p) => !(p.suite && p.texte), "`suite` garde la phrase du plan d'avant : pas de nouvelle phrase sur ce plan.");

export const SchemaBande = z
  .object({
    couleur: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Une couleur s'écrit #RRVVBB."),
    ambiance: z.enum(AMBIANCES),
    plans: z.array(SchemaPlan).min(PLANS_BANDE[0], `${PLANS_BANDE[0]} plans au moins.`).max(PLANS_BANDE[1], `${PLANS_BANDE[1]} plans au plus.`),
    fin: z.object({
      mediaId,
      haut: mots(20, "Le mot du haut").default(""),
      bas: mots(26, "Le mot du bas").default(""),
      cadre: cadre.optional(),
      teinte: z.enum(TEINTES).default("naturel"),
      braises: z.boolean().default(false),
      duree: z.number().min(3, "La fin dure 3 s au moins.").max(9, "La fin dure 9 s au plus."),
    }),
  })
  .superRefine((b, ctx) => {
    const dire = (message: string) => ctx.addIssue({ code: "custom", message });
    const total = dureeBande(b);
    if (total < DUREE_BANDE[0] || total > DUREE_BANDE[1]) dire(`La bande-annonce dure ${Math.round(total)} s : de ${DUREE_BANDE[0]} à ${DUREE_BANDE[1]} s.`);
    const [r, v, bl] = [1, 3, 5].map((i) => parseInt(b.couleur.slice(i, i + 2), 16) / 255);
    if (0.21 * r + 0.72 * v + 0.07 * bl < 0.4) dire("La couleur des phrases est trop foncée pour se lire sur des images sombres.");
    if (b.plans[0].suite) dire("Le premier plan n'a pas de phrase d'avant : `suite` faux.");
    if (!b.plans.some((p) => p.texte)) dire("Aucune phrase : écris au moins celle de l'accroche.");
    for (const [i, p] of b.plans.entries()) {
      if (!p.texte) continue;
      // Le temps de lire : la phrase reste aussi pendant les plans « suite » qui la prolongent.
      let temps = p.duree;
      for (let j = i + 1; b.plans[j]?.suite; j++) temps += b.plans[j].duree;
      const besoin = p.style === "machine" ? 0.5 + p.texte.length * LETTRE : 0.4 + 0.2 * p.texte.split(/\s+/).length;
      if (temps < besoin - 0.01) dire(`« ${p.texte} » reste ${temps.toFixed(1)} s à l'écran : il en faut ${besoin.toFixed(1)} pour la lire.`);
    }
  });
export type Bande = z.infer<typeof SchemaBande>;

export const dureeBande = (b: { plans: readonly { duree: number }[]; fin: { duree: number } }): number => b.plans.reduce((s, p) => s + p.duree, 0) + b.fin.duree;

export interface FichierBande {
  url: string;
  video: boolean;
}
/** Ce que reçoit poste/montage/bande.py : `planches` (décors et phrases, l'objet en dernier) et `bande` (le reste). */
export function planPourLePoste(b: Bande, fichiers: ReadonlyMap<string, FichierBande>) {
  const { mediaId: objet, ...fin } = b.fin;
  const decor = (id: string | null) => {
    const f = id ? fichiers.get(id) : undefined;
    return { url: f?.url ?? null, ...(f?.video ? { video: true } : {}) };
  };
  return {
    planches: [...b.plans.map((p) => ({ ...decor(p.mediaId), texte: p.texte })), { ...decor(objet), texte: "" }],
    bande: {
      couleur: b.couleur,
      ambiance: b.ambiance,
      plans: b.plans.map(({ mediaId: id, effets, ...p }) => ({ ...p, video: Boolean(id && fichiers.get(id)?.video), ...Object.fromEntries(effets.map((e) => [e, true])) })),
      fin,
    },
  };
}
