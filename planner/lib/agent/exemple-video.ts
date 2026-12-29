/**
 * Regarder vraiment la vidéo donnée en exemple (contrat, section 99).
 *
 *   regarderExemple(marqueId, adresse)   l'ordinateur de l'agence la lit : 24 images datées, coupes, noirs, sons
 *
 * L'application en ligne ne sait pas lire une vidéo : le travail part au poste (mode « exemple »), qui répond en
 * quelques secondes et efface le fichier. Il sert à comprendre la construction ; rien n'est gardé ni republié.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { prisma } from "@planner/lib/db";
import { ErreurMetier } from "@planner/lib/erreurs";
import { etatPoste } from "@planner/lib/poste";

/** Là où les réseaux et notre stockage rangent les vidéos : le poste n'ouvre aucune autre adresse. */
const HEBERGEURS = /(^|\.)(cdninstagram\.com|fbcdn\.net|tiktokcdn(-[a-z]+)?\.com|public\.blob\.vercel-storage\.com)$/;
const ATTENTE_MAX_MS = 100_000;
const PAS_MS = 2_000;

const SchemaReleve = z.object({
  mode: z.literal("exemple"),
  dureeSecondes: z.number(),
  coupes: z.array(z.number()),
  noirs: z.array(z.tuple([z.number(), z.number()])),
  coupsDeSon: z.array(z.number()),
  silences: z.array(z.tuple([z.number(), z.number()])),
  aDuSon: z.boolean(),
});
export type ReleveExemple = Omit<z.infer<typeof SchemaReleve>, "mode">;

export function adresseVideo(adresse: string): string {
  const url = URL.canParse(adresse) ? new URL(adresse) : null;
  if (url?.protocol !== "https:" || url.username || url.port || !HEBERGEURS.test(url.hostname)) {
    throw new ErreurMetier("`video` attend l'adresse du fichier de la vidéo (Instagram : `video_url`, donnée par Firecrawl), pas celle de la publication.");
  }
  return url.toString();
}

export interface ReglagesExemple {
  attendre?: (ms: number) => Promise<void>;
  attenteMaxMs?: number;
}

export async function regarderExemple(marqueId: string, adresse: string, { attendre = (ms) => new Promise((r) => setTimeout(r, ms)), attenteMaxMs = ATTENTE_MAX_MS }: ReglagesExemple = {}): Promise<{ releve: ReleveExemple; planche: string }> {
  const url = adresseVideo(adresse);
  if (!(await etatPoste()).enLigne) throw new ErreurMetier("L'ordinateur de l'agence dort : la vidéo ne peut pas être regardée maintenant. Travaille avec son image de couverture et son texte, et dis-le à la personne.");
  const canal = await prisma.canal.findFirst({
    where: { reseau: "TIKTOK", actif: true, fournisseur: "NAVIGATEUR", statutConnexion: "CONNECTE", sessionId: { not: null } },
    orderBy: { id: "asc" },
    select: { sessionId: true },
  });
  if (!canal?.sessionId) throw new ErreurMetier("L'ordinateur de l'agence n'a aucune fenêtre prête : la vidéo ne peut pas être regardée.");
  const { id } = await prisma.travailPoste.create({
    data: { id: `exemple-${randomUUID()}`, type: "SUIVRE_ACTIVITE", sessionId: canal.sessionId, aBlanc: true, charge: { mode: "exemple", marqueId, url } },
    select: { id: true },
  });
  for (let passe = 0; passe < attenteMaxMs; passe += PAS_MS) {
    await attendre(PAS_MS);
    const t = await prisma.travailPoste.findUniqueOrThrow({ where: { id }, select: { statut: true, message: true } });
    if (t.statut === "FAIT") {
      const { preuve, resultat } = await prisma.travailPoste.findUniqueOrThrow({ where: { id }, select: { preuve: true, resultat: true } });
      const lu = SchemaReleve.safeParse(resultat);
      if (!lu.success || !preuve) break;
      return { releve: lu.data, planche: Buffer.from(preuve).toString("base64") };
    }
    if (t.statut === "ECHEC" || t.statut === "ANNULE") throw new ErreurMetier(t.message ?? "La vidéo n'a pas pu être regardée.");
  }
  await prisma.travailPoste.updateMany({ where: { id, statut: "EN_ATTENTE" }, data: { statut: "ANNULE", termineLe: new Date(), message: "Plus attendu." } });
  throw new ErreurMetier("L'ordinateur de l'agence est occupé : la vidéo n'a pas été regardée à temps. Rappelle voir_reference une fois ; si cela recommence, travaille avec l'image de couverture et dis-le.");
}
