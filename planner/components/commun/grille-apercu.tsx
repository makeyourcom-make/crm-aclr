"use client";

/**
 * Médias de l'aperçu d'une publication : une vidéo seule se lit sur place,
 * une image ou une grille s'ouvre en grand au clic et défile comme une fois
 * publiée (carrousel, plusieurs photos).
 */
import { FileText } from "lucide-react";
import { useState } from "react";

import { MiniatureMedia, type MediaMiniature } from "@planner/components/commun/miniature-media";
import { VideoLisible } from "@planner/components/commun/video-lisible";
import { VisionneuseMedias } from "@planner/components/commun/visionneuse-medias";
import { cn } from "@planner/lib/utils";

const BOUTON =
  "relative overflow-hidden rounded-[12px] outline-none transition-[box-shadow,opacity] hover:opacity-90 focus-visible:ring-4 focus-visible:ring-navy-100 cursor-zoom-in";

export function GrilleMedias({
  medias,
  vertical,
  large,
  affiche,
  instant,
}: {
  medias: readonly (MediaMiniature & { id?: string })[];
  vertical: boolean;
  large: boolean;
  /** Image de couverture choisie pour la vidéo de ce réseau. */
  affiche: string | null;
  /** Instant de la vidéo choisi comme couverture, en secondes. */
  instant: number | null;
}) {
  const [ouvert, setOuvert] = useState<number | null>(null);
  if (medias.length === 0) return null;
  const visionneuse = (
    <VisionneuseMedias medias={medias} ouvert={ouvert} onOuvert={setOuvert} vertical={vertical} />
  );

  if (medias.every((m) => m.type === "DOCUMENT")) {
    return (
      <ul className="space-y-1.5">
        {medias.map((media, index) => (
          <li
            key={media.id ?? `${media.url}-${index}`}
            className="flex min-w-0 items-center gap-2.5 rounded-[12px] border border-border bg-navy-50 px-3 py-2.5"
          >
            <FileText
              aria-hidden="true"
              className="size-5 shrink-0 text-navy-500"
              strokeWidth={1.75}
            />
            <span className="min-w-0 truncate text-[13px] font-bold text-foreground">
              {media.nom}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  if (medias.length === 1) {
    const [media] = medias;
    if (media.type === "IMAGE")
      return (
        <>
          <button
            type="button"
            onClick={() => setOuvert(0)}
            aria-label={`Agrandir l'image ${media.nom}`}
            className={cn(BOUTON, vertical ? "mx-auto block w-full max-w-[200px]" : "block w-full")}
          >
            <MiniatureMedia
              media={media}
              alt={media.nom}
              tailles={vertical ? "200px" : "(min-width: 640px) 420px, 100vw"}
              className={cn("w-full", vertical ? "aspect-[9/16]" : large ? "aspect-video" : "aspect-[4/3]")}
            />
          </button>
          {visionneuse}
        </>
      );
    return vertical ? (
      <div className="flex justify-center rounded-[14px] bg-navy-50 p-3">
        <VideoLisible
          media={media}
          alt={media.nom}
          tailles="200px"
          affiche={affiche}
          instant={instant}
          className="aspect-[9/16] w-full max-w-[200px] rounded-[12px]"
        />
      </div>
    ) : (
      <VideoLisible
        media={media}
        alt={media.nom}
        tailles="(min-width: 640px) 420px, 100vw"
        affiche={affiche}
        instant={instant}
        className={cn(
          "w-full rounded-[14px]",
          large ? "aspect-video" : "aspect-[4/3]",
        )}
      />
    );
  }

  const montres = medias.slice(0, 4);
  const reste = medias.length - montres.length;
  return (
    <>
    <ul
      className={cn(
        "grid gap-1.5",
        montres.length === 3 ? "grid-cols-3" : "grid-cols-2",
      )}
      aria-label={`${medias.length} médias`}
    >
      {montres.map((media, index) => (
        <li
          key={media.id ?? `${media.url}-${index}`}
          className="relative min-w-0"
        >
          <button
            type="button"
            onClick={() => setOuvert(index)}
            aria-label={media.type === "VIDEO" ? `Lire la vidéo ${media.nom}` : `Agrandir l'image ${media.nom}`}
            className={cn(BOUTON, "block w-full")}
          >
            <MiniatureMedia
              media={media}
              alt={media.nom}
              tailles="(min-width: 640px) 210px, 50vw"
              avecDuree
              className="aspect-square w-full"
            />
          </button>
          {reste > 0 && index === montres.length - 1 && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-[12px] bg-navy-700/70 text-lg font-extrabold text-white">
              <span aria-hidden="true">+{reste}</span>
              <span className="sr-only">et {reste} de plus</span>
            </span>
          )}
        </li>
      ))}
    </ul>
    {visionneuse}
    </>
  );
}
