/**
 * Invitation des pages collaboratrices sur un Reel de page Facebook parti par une
 * fenêtre connectée (contrat, section 73).
 *
 * La fenêtre pose la musique mais n'invite personne ; la connexion officielle Meta
 * invite, mais ne pose pas de musique. Pour une page restée sur Meta avec une fenêtre
 * en complément, les deux se suivent : la fenêtre publie le Reel, puis Meta invite les
 * pages, dès que le Reel est retrouvé parmi ceux de la page.
 *
 * Rien ici ne met en échec une publication déjà en ligne : ce qui n'a pas pu être fait
 * est rendu en note. L'invitation n'est demandée qu'une fois (trace dans
 * `TravailPoste.resultat`, écrite avant l'appel).
 */
import { Prisma } from "@myc/planner-prisma";

import { prisma } from "@planner/lib/db";
import type { ContexteCible, ResultatVerification } from "@planner/lib/fournisseurs/types";
import { ErreurMeta, inviterSurLeReel, reelsDeLaPage, type ReelDeLaPage, type Requeteur } from "@planner/lib/meta/api";
import { ErreurConnexionMeta, jetonPageDuCanal } from "@planner/lib/meta/connexion";

const MINUTE = 60_000;
/** Le temps laissé à Meta pour montrer le Reel que la fenêtre vient de publier. */
export const PATIENCE_REEL_MINUTES = 15;
/** Au-delà, le moteur croirait l'envoi sans nouvelle (DELAI_CONFIRMATION_MINUTES, 60) : on conclut avant. */
const LIMITE_SUIVI_MINUTES = 45;

export interface TravailPublie {
  id: string;
  urlPublique: string | null;
  prisLe: Date | null;
  termineLe: Date | null;
  createdAt: Date;
  resultat: Prisma.JsonValue;
}

/** Les pages à inviter après coup ; vide : rien à faire. */
export function pagesAInviter(ctx: ContexteCible): string[] {
  const { canal, cible } = ctx;
  if (canal.reseau !== "FACEBOOK" || canal.sousType === "PROFIL" || canal.fournisseur !== "META" || cible.format !== "REEL") return [];
  return cible.options.facebook?.collaborateurs ?? [];
}

/** Lettres et chiffres seulement : Facebook peut changer les espaces, les retours à la ligne ou la ponctuation. */
const empreinte = (texte: string) => (texte.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join("");

/** Les Reels qui peuvent être celui que la fenêtre a publié : parus depuis qu'elle a pris le travail, même texte. */
export function reelsCorrespondants(reels: readonly ReelDeLaPage[], texte: string, depuis: Date): ReelDeLaPage[] {
  const attendu = empreinte(texte);
  return reels.filter((reel) => reel.creeLe.getTime() >= depuis.getTime() && empreinte(reel.description) === attendu);
}

const adresseDuReel = (id: string) => `https://www.facebook.com/reel/${id}/`;

const aLaMain = (pages: readonly string[], pourquoi: string) =>
  `Le Reel est en ligne avec ses réglages, mais ${pourquoi} : invite à la main, depuis le Reel sur Facebook, ${pages.map((page) => `la page n° ${page}`).join(", ")}.`;

const estReprise = (valeur: Prisma.JsonValue): valeur is { invitation: { note?: string; url?: string } } =>
  typeof valeur === "object" && valeur !== null && !Array.isArray(valeur) && typeof valeur.invitation === "object" && valeur.invitation !== null;

/** Suite d'un Reel que la fenêtre a publié : le retrouve, invite les pages, et rend « publié » (ou « patiente »). */
export async function inviterApresLaFenetre(
  ctx: ContexteCible,
  travail: TravailPublie,
  pages: readonly string[],
  requeteur: Requeteur = fetch,
): Promise<ResultatVerification> {
  const publie = (note?: string, url: string | null = travail.urlPublique): ResultatVerification => ({
    statut: "PUBLIE",
    urlPublique: url,
    ...(note ? { note } : {}),
  });
  // Déjà demandée à un passage précédent, dont la suite n'a pas été enregistrée : jamais deux fois.
  if (estReprise(travail.resultat)) {
    const { note, url } = travail.resultat.invitation;
    return publie(note, url ?? travail.urlPublique);
  }

  const maintenant = ctx.maintenant.getTime();
  const fini = (travail.termineLe ?? ctx.maintenant).getTime();
  const reference = Math.max(ctx.publication.dateProgrammee.getTime(), travail.createdAt.getTime());
  const patiente = maintenant < Math.min(fini + PATIENCE_REEL_MINUTES * MINUTE, reference + LIMITE_SUIVI_MINUTES * MINUTE);

  let jeton: string;
  let candidats: ReelDeLaPage[];
  try {
    const connexion = await jetonPageDuCanal(ctx.canal.id);
    jeton = connexion.jeton;
    const depuis = new Date((travail.prisLe ?? travail.createdAt).getTime() - 2 * MINUTE);
    candidats = reelsCorrespondants(await reelsDeLaPage(connexion.pageId, jeton, requeteur), ctx.textePublie ? ctx.texte : "", depuis);
  } catch (erreur) {
    if (erreur instanceof ErreurConnexionMeta) return publie(aLaMain(pages, "la connexion Meta de la page n'est plus valable"));
    if (!(erreur instanceof ErreurMeta)) throw erreur;
    console.error("[invitation Reel] liste des Reels refusée par Meta", erreur.code, erreur.codeMeta, erreur.motif);
    if (patiente) return { statut: "EN_ATTENTE" };
    return publie(aLaMain(pages, "Meta n'a pas donné la liste des Reels de la page"));
  }
  if (candidats.length === 0) {
    return patiente ? { statut: "EN_ATTENTE" } : publie(aLaMain(pages, "le Planner ne l'a pas retrouvé sur la page"));
  }
  if (candidats.length > 1) return publie(aLaMain(pages, "plusieurs Reels récents portent le même texte"));

  const [reel] = candidats;
  const url = travail.urlPublique ?? adresseDuReel(reel.id);
  const ranger = (note?: string) =>
    ({ invitation: { reel: reel.id, url, ...(note ? { note } : {}) } }) as Prisma.InputJsonValue;
  const reserve = await prisma.travailPoste.updateMany({
    where: { id: travail.id, resultat: { equals: Prisma.DbNull } },
    data: { resultat: ranger(aLaMain(pages, "l'invitation n'est pas confirmée")) },
  });
  // Un autre passage s'en occupe : il a la réponse, on la lira au prochain.
  if (reserve.count === 0) return { statut: "EN_ATTENTE" };

  const refusees: string[] = [];
  for (const page of pages) {
    try {
      await inviterSurLeReel(reel.id, jeton, page, requeteur);
    } catch (erreur) {
      if (!(erreur instanceof ErreurMeta)) throw erreur;
      console.error("[invitation Reel] invitation refusée par Meta", erreur.code, erreur.codeMeta, erreur.motif);
      refusees.push(page);
    }
  }
  const note = refusees.length > 0 ? aLaMain(refusees, "l'invitation n'est pas confirmée par Meta") : undefined;
  await prisma.travailPoste.update({ where: { id: travail.id }, data: { resultat: ranger(note) } });
  return publie(note, url);
}
