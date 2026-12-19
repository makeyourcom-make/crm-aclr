/**
 * Image de la médiathèque choisie dans les réglages d'une cible (couverture
 * d'une vidéo Facebook, miniature YouTube) : elle ne fait pas partie des médias
 * publiés, elle est donc relue en base, toujours chez le même client.
 */
import { prisma } from "@planner/lib/db";
import { ErreurFournisseur, type MediaCible } from "@planner/lib/fournisseurs/types";
import { adresseComplete } from "@planner/lib/moteur/contexte";

/** L'image choisie, ou une erreur claire. `nom` : « la miniature », « la couverture »… */
export async function imageChoisie(
  marqueId: string,
  mediaId: string,
  nom: string,
): Promise<MediaCible> {
  const media = await prisma.media.findFirst({
    where: { id: mediaId, marqueId },
    select: {
      id: true,
      nom: true,
      type: true,
      mime: true,
      url: true,
      largeur: true,
      hauteur: true,
      dureeSecondes: true,
    },
  });
  if (!media || media.type !== "IMAGE") {
    throw new ErreurFournisseur({
      code: "IMAGE_INTROUVABLE",
      definitive: true,
      messageClair: `L'image choisie pour ${nom} n'est plus dans la médiathèque de ce client. Rien n'est parti. Choisis-en une autre, puis relance l'envoi.`,
    });
  }
  if (!["image/jpeg", "image/png"].includes(media.mime.toLowerCase())) {
    throw new ErreurFournisseur({
      code: "IMAGE_NON_PRISE",
      definitive: true,
      messageClair: `L'image « ${media.nom} », choisie pour ${nom}, n'est ni un JPEG ni un PNG. Rien n'est parti. Remplace-la, puis relance l'envoi.`,
    });
  }
  return { ...media, url: adresseComplete(media.url) };
}
