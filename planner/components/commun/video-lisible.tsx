"use client";

/**
 * Miniature d'un média qui se lit sur place : pour une vidéo, on voit tout de
 * suite son image de couverture, et un clic la remplace par le lecteur
 * (lecture, pause, son, plein écran), sans quitter l'écran. Une image ou un
 * document garde la miniature simple.
 *
 *   <VideoLisible media={media} alt={media.nom} tailles="200px"
 *                 affiche="/api/planner/medias/<id>/image" instant={3}
 *                 className="aspect-[9/16] w-full max-w-[200px] rounded-[12px]" />
 *
 * Image montrée avant la lecture, dans l'ordre : la couverture choisie
 * (`affiche`), l'instant choisi dans la vidéo (`instant`), l'affiche créée à
 * l'envoi du fichier, sinon la première image de la vidéo.
 *
 * `className` donne la taille et le rayon, comme pour `MiniatureMedia`.
 */
import { Play } from "lucide-react";
import { useState } from "react";

import {
  MiniatureMedia,
  type MediaMiniature,
} from "@planner/components/commun/miniature-media";
import { formatDuree } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

export interface VideoLisibleProps {
  media: MediaMiniature;
  alt?: string;
  tailles?: string;
  /** Adresse de l'image de couverture choisie pour ce réseau, s'il y en a une. */
  affiche?: string | null;
  /** Instant de la vidéo choisi comme couverture, en secondes. */
  instant?: number | null;
  className?: string;
}

export function VideoLisible({ media, alt = "", tailles, affiche, instant, className }: VideoLisibleProps) {
  const [lecture, setLecture] = useState(false);
  const [afficheIllisible, setAfficheIllisible] = useState<string | null>(null);

  if (media.type !== "VIDEO") {
    return <MiniatureMedia media={media} alt={alt} tailles={tailles} className={className} />;
  }

  const couverture = affiche && affiche !== afficheIllisible ? affiche : null;
  const instantChoisi = typeof instant === "number" && instant > 0 ? instant : null;

  if (lecture) {
    return (
      <span className={cn("relative block shrink-0 overflow-hidden bg-navy-700", className)}>
        <video
          controls
          autoPlay
          playsInline
          src={media.url}
          poster={couverture ?? media.vignetteUrl ?? undefined}
          aria-label={`Vidéo ${media.nom}`}
          className="absolute inset-0 size-full object-contain"
        />
      </span>
    );
  }

  // L'affiche créée à l'envoi suffit quand rien d'autre n'a été choisi.
  const avecAfficheDuFichier = !couverture && instantChoisi === null && Boolean(media.vignetteUrl);

  return (
    <button
      type="button"
      onClick={() => setLecture(true)}
      aria-label={`Lire la vidéo ${media.nom}`}
      title="Lire la vidéo"
      className={cn(
        "group relative block shrink-0 cursor-pointer overflow-hidden bg-navy-100 transition-transform outline-none hover:scale-[1.01] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.99]",
        className,
      )}
    >
      {avecAfficheDuFichier ? (
        <MiniatureMedia media={media} alt={alt} tailles={tailles} className="size-full" />
      ) : (
        <>
          {couverture ? (
            // eslint-disable-next-line @next/next/no-img-element -- adresse interne qui redirige vers le fichier du client
            <img
              src={couverture}
              alt={alt}
              onError={() => setAfficheIllisible(couverture)}
              className="absolute inset-0 size-full object-cover"
            />
          ) : (
            <video
              muted
              playsInline
              preload="metadata"
              tabIndex={-1}
              aria-hidden="true"
              src={`${media.url}#t=${instantChoisi ?? 0.1}`}
              className="pointer-events-none absolute inset-0 size-full bg-gradient-navy object-cover"
            />
          )}
          <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-[32%] max-h-11 min-h-4 max-w-11 min-w-4 items-center justify-center rounded-full bg-navy-700/70 text-white">
              <Play className="size-1/2 translate-x-[6%] fill-current" strokeWidth={0} />
            </span>
          </span>
          {typeof media.dureeSecondes === "number" && (
            <span className="absolute right-1 bottom-1 rounded-[6px] bg-navy-700/85 px-1 py-0.5 text-[10px] leading-none font-bold text-white tabular-nums">
              {formatDuree(media.dureeSecondes)}
            </span>
          )}
        </>
      )}
    </button>
  );
}
