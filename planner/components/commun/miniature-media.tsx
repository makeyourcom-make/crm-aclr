/**
 * Miniature d'un média : image, affiche d'une vidéo (avec sa durée) ou tuile
 * de document. Elle remplit son conteneur : donne-lui une taille et un rayon
 * par `className` (ex. `size-16 rounded-[12px]`, `aspect-square w-full`).
 *
 *   <MiniatureMedia media={media} className="size-14 rounded-[10px]" />
 *   <MiniatureMedia media={media} alt={media.nom} tailles="(min-width: 768px) 320px, 100vw"
 *                   className="aspect-[4/3] w-full rounded-[14px]" />
 *
 * Les fichiers du site et de Vercel Blob passent par le service d'images de
 * Next ; toute autre adresse (`blob:` d'un aperçu avant envoi, hôte externe)
 * est affichée telle quelle (voir lib/images.ts). Utilisable côté serveur.
 */
import { FileText, Film, Play } from "lucide-react";
import Image from "next/image";

import { formatDuree } from "@planner/lib/format";
import { sansOptimisation } from "@planner/lib/images";
import type { MediaVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

export type MediaMiniature = Pick<MediaVue, "url" | "type" | "nom"> &
  Partial<Pick<MediaVue, "vignetteUrl" | "dureeSecondes">>;

export interface MiniatureMediaProps {
  media: MediaMiniature;
  /** Texte de remplacement ; vide par défaut (miniature décorative). */
  alt?: string;
  /** Attribut `sizes` de l'image (largeur réellement affichée). */
  tailles?: string;
  /** Affiche la durée d'une vidéo dans le coin. */
  avecDuree?: boolean;
  className?: string;
}

export function MiniatureMedia({
  media,
  alt = "",
  tailles = "96px",
  avecDuree = true,
  className,
}: MiniatureMediaProps) {
  const cadre = cn("relative block shrink-0 overflow-hidden bg-navy-100", className);

  if (media.type === "DOCUMENT") {
    return (
      <span
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
        className={cn(cadre, "flex flex-col items-center justify-center gap-0.5 text-navy-500")}
      >
        <FileText aria-hidden="true" className="size-[38%] max-h-8 min-h-3.5" strokeWidth={1.75} />
        <span className="text-[9px] leading-none font-extrabold tracking-wide">PDF</span>
      </span>
    );
  }

  const source = media.type === "IMAGE" ? (media.vignetteUrl ?? media.url) : media.vignetteUrl;

  return (
    <span className={cadre}>
      {source ? (
        <Image
          src={source}
          alt={alt}
          fill
          sizes={tailles}
          unoptimized={sansOptimisation(source)}
          className="object-cover"
        />
      ) : (
        <span
          role={alt ? "img" : undefined}
          aria-label={alt || undefined}
          aria-hidden={alt ? undefined : true}
          className="absolute inset-0 flex items-center justify-center bg-gradient-navy text-navy-300"
        >
          <Film aria-hidden="true" className="size-[34%] max-h-9 min-h-3.5" strokeWidth={1.5} />
        </span>
      )}

      {media.type === "VIDEO" && (
        <>
          <span
            aria-hidden="true"
            className="absolute inset-0 flex items-center justify-center"
          >
            <span className="flex size-[32%] max-h-11 min-h-4 max-w-11 min-w-4 items-center justify-center rounded-full bg-navy-700/70 text-white">
              <Play className="size-1/2 translate-x-[6%] fill-current" strokeWidth={0} />
            </span>
          </span>
          {avecDuree && typeof media.dureeSecondes === "number" && (
            <span className="absolute right-1 bottom-1 rounded-[6px] bg-navy-700/85 px-1 py-0.5 text-[10px] leading-none font-bold text-white tabular-nums">
              {formatDuree(media.dureeSecondes)}
            </span>
          )}
        </>
      )}
    </span>
  );
}
