/**
 * Joindre une image ou une vidéo d'exemple à une demande (contrat, section 80).
 *
 *   preparerExemple(acteur, { marqueId | publicationId, type, taille })  → chemin et jeton d'envoi
 *
 * Le navigateur envoie ensuite le fichier directement au stockage, sous `exemples/<marqueId>/`,
 * jamais dans la médiathèque : un exemple ne se publie pas tout seul. Le jeton ne vaut que pour
 * ce chemin, ce type et ce poids, pendant une heure. Fichier serveur uniquement.
 */
import { randomBytes } from "node:crypto";

import { z } from "zod";

import { ErreurAcces, ErreurMetier } from "@planner/lib/erreurs";
import { EXEMPLE_PLANCHE_MAX, FORMATS_EXEMPLE, poidsMaxExemple } from "@planner/lib/exemples/regles";
import { estEquipe, exigerAccesMarque, exigerAccesPublication, type Acteur } from "@planner/lib/permissions";
import { modeStockage } from "@planner/lib/stockage";

const id = z.string().trim().min(1).max(80);
const Saisie = z.object({
  marqueId: id.optional(),
  publicationId: id.optional(),
  type: z.string().refine((t) => Object.hasOwn(FORMATS_EXEMPLE, t)),
  taille: z.number().int().positive(),
});

export interface EnvoiExemple {
  chemin: string;
  jeton: string;
  /** Vidéo : où déposer la planche d'images tirée par le navigateur. */
  planche: { chemin: string; jeton: string } | null;
}

async function jetonDeStockage(chemin: string, type: string, poids: number): Promise<string> {
  const { generateClientTokenFromReadWriteToken } = await import("@vercel/blob/client");
  return generateClientTokenFromReadWriteToken({
    token: process.env.PLANNER_BLOB_READ_WRITE_TOKEN,
    pathname: chemin,
    allowedContentTypes: [type],
    maximumSizeInBytes: poids,
    addRandomSuffix: false,
    validUntil: Date.now() + 3_600_000,
  });
}

export async function preparerExemple(acteur: Acteur, saisie: unknown, signer: typeof jetonDeStockage | null = null): Promise<EnvoiExemple> {
  const lu = Saisie.safeParse(saisie);
  if (!lu.success) throw new ErreurMetier("Format non pris en charge : une image (JPEG, PNG, WebP, GIF) ou une vidéo (MP4, MOV, WebM).");
  const s = lu.data;
  let marqueId: string;
  if (s.publicationId) {
    // Qui peut commenter une publication peut y joindre un exemple.
    marqueId = (await exigerAccesPublication(acteur, s.publicationId, "lecture")).marqueId;
  } else {
    if (!estEquipe(acteur) || !s.marqueId) throw new ErreurAcces("interdit", "Réservé à l'équipe.");
    marqueId = (await exigerAccesMarque(acteur, s.marqueId, "ecriture")).id;
  }
  const max = poidsMaxExemple(s.type);
  if (s.taille > max) throw new ErreurMetier(`Fichier trop lourd : ${max / 1024 / 1024} Mo au plus.`);
  if (!signer && modeStockage() !== "blob") throw new ErreurMetier("L'envoi d'un fichier n'est pas activé sur ce serveur.");
  const jeton = signer ?? jetonDeStockage;

  const chemin = `exemples/${marqueId}/${randomBytes(16).toString("hex")}.${FORMATS_EXEMPLE[s.type]}`;
  const planche = `${chemin}.planche.jpg`;
  return {
    chemin,
    jeton: await jeton(chemin, s.type, max),
    planche: s.type.startsWith("video/") ? { chemin: planche, jeton: await jeton(planche, "image/jpeg", EXEMPLE_PLANCHE_MAX) } : null,
  };
}
