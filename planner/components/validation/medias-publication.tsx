"use client";

/**
 * Médias d'une publication, côté client : les images s'agrandissent au clic,
 * les vidéos se lisent sur place, les documents s'ouvrent dans un nouvel
 * onglet.
 *
 *   <MediasPublication medias={publication.medias} />               // carte de validation
 *   <MediasPublication medias={publication.medias} taille="petite" /> // listes en lecture
 */
import { ChevronLeft, ChevronRight, FileText, Play, ZoomIn } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

import { MiniatureMedia } from "@planner/components/commun/miniature-media";
import { Button } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@planner/components/ui/dialog";
import { pluriel } from "@planner/lib/format";
import { sansOptimisation } from "@planner/lib/images";
import type { MediaVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

type MediaAffiche = Pick<
  MediaVue,
  "id" | "url" | "nom" | "type" | "mime" | "largeur" | "hauteur" | "dureeSecondes" | "vignetteUrl"
>;

interface MediasPublicationProps {
  medias: readonly MediaAffiche[];
  taille?: "grande" | "petite";
  className?: string;
}

/** Proportions d'un visuel, bornées pour qu'il ne prenne pas tout l'écran. */
function proportions(media: MediaAffiche): number {
  if (!media.largeur || !media.hauteur) return media.type === "VIDEO" ? 16 / 9 : 4 / 3;
  const plusHaut = media.type === "VIDEO" ? 9 / 16 : 4 / 5;
  return Math.min(16 / 9, Math.max(plusHaut, media.largeur / media.hauteur));
}

/** Largeur d'un visuel montré seul : un visuel en hauteur reste étroit. */
function largeurSeul(media: MediaAffiche): string {
  const p = proportions(media);
  if (p < 0.7) return "max-w-[15rem]";
  if (p < 1.1) return "max-w-[22rem]";
  return "max-w-md";
}

/** Colonnes de la grille selon le nombre de visuels (jamais une case orpheline pour 3). */
function colonnes(nb: number): string {
  if (nb === 2 || nb === 4) return "grid-cols-2";
  if (nb === 3) return "grid-cols-3";
  return "grid-cols-2 sm:grid-cols-3";
}

export function MediasPublication({ medias, taille = "grande", className }: MediasPublicationProps) {
  // Média ouvert en grand (image ou vidéo des listes compactes).
  const [ouvert, setOuvert] = useState<number | null>(null);
  if (medias.length === 0) return null;

  const visuels = medias.filter((m) => m.type !== "DOCUMENT");
  const documents = medias.filter((m) => m.type === "DOCUMENT");
  const agrandissables = taille === "petite" ? visuels : visuels.filter((m) => m.type === "IMAGE");
  const courant = ouvert !== null ? (agrandissables[ouvert] ?? null) : null;

  const ouvrir = (media: MediaAffiche) => setOuvert(agrandissables.findIndex((m) => m.id === media.id));
  const aller = (pas: number) =>
    setOuvert((i) => (i === null ? i : (i + pas + agrandissables.length) % agrandissables.length));

  const bouton =
    "group relative block overflow-hidden rounded-[14px] border border-border bg-navy-50 outline-none transition-[border-color,box-shadow] hover:border-border-strong focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100";

  return (
    <div className={cn("flex min-w-0 flex-col gap-2.5", className)}>
      {visuels.length > 0 && taille === "petite" && (
        <ul className="flex flex-wrap gap-2" aria-label={pluriel(visuels.length, "visuel")}>
          {visuels.map((media) => (
            <li key={media.id}>
              <button
                type="button"
                onClick={() => ouvrir(media)}
                aria-label={
                  media.type === "VIDEO" ? `Lire la vidéo ${media.nom}` : `Agrandir l'image ${media.nom}`
                }
                className={cn(bouton, "size-[72px] rounded-[12px]")}
              >
                <MiniatureMedia media={media} tailles="72px" className="size-full" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {visuels.length === 1 && taille === "grande" && (
        <Visuel media={visuels[0]} seul onAgrandir={() => ouvrir(visuels[0])} classeBouton={bouton} />
      )}

      {visuels.length > 1 && taille === "grande" && (
        <ul
          className={cn("grid gap-2", colonnes(visuels.length))}
          aria-label={pluriel(visuels.length, "visuel")}
        >
          {visuels.map((media) => (
            <li key={media.id} className="min-w-0">
              <Visuel media={media} onAgrandir={() => ouvrir(media)} classeBouton={bouton} />
            </li>
          ))}
        </ul>
      )}

      {documents.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {documents.map((media) => (
            <li key={media.id}>
              <a
                href={media.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-[12px] border border-border bg-navy-50 px-3 py-2 text-[13px] font-bold text-foreground outline-none transition-colors hover:bg-navy-100 focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100"
              >
                <FileText aria-hidden="true" className="size-5 shrink-0 text-navy-500" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 truncate">{media.nom}</span>
                <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                  Ouvrir le document
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={courant !== null} onOpenChange={(etat) => !etat && setOuvert(null)}>
        <DialogContent className="gap-3 p-3 sm:max-w-3xl">
          <DialogTitle className="pr-10 text-sm font-extrabold break-words">
            {courant?.nom ?? "Visuel"}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {courant?.type === "VIDEO" ? "Vidéo de la publication" : "Image de la publication, en grand"}
          </DialogDescription>
          {courant &&
            (courant.type === "VIDEO" ? (
              <Video media={courant} className="max-h-[70dvh]" lectureAuto />
            ) : (
              <div className="relative h-[min(70dvh,640px)] w-full overflow-hidden rounded-[12px] bg-navy-50">
                <Image
                  src={courant.url}
                  alt={courant.nom}
                  fill
                  sizes="(min-width: 768px) 740px, 100vw"
                  unoptimized={sansOptimisation(courant.url)}
                  className="object-contain"
                />
              </div>
            ))}
          {agrandissables.length > 1 && ouvert !== null && (
            <div className="flex items-center justify-between gap-2">
              <Button type="button" variant="outline" size="lg" onClick={() => aller(-1)}>
                <ChevronLeft aria-hidden="true" />
                Précédent
              </Button>
              <p className="text-xs font-bold text-muted-foreground tabular-nums" aria-live="polite">
                {ouvert + 1} sur {agrandissables.length}
              </p>
              <Button type="button" variant="outline" size="lg" onClick={() => aller(1)}>
                Suivant
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Visuel({
  media,
  seul = false,
  onAgrandir,
  classeBouton,
}: {
  media: MediaAffiche;
  seul?: boolean;
  onAgrandir(): void;
  classeBouton: string;
}) {
  if (media.type === "VIDEO") {
    return seul ? (
      <Video media={media} className={largeurSeul(media)} proportions={proportions(media)} />
    ) : (
      <Video media={media} className="aspect-square" />
    );
  }
  return (
    <button
      type="button"
      onClick={onAgrandir}
      aria-label={`Agrandir l'image ${media.nom}`}
      className={cn(classeBouton, "w-full", seul ? largeurSeul(media) : "aspect-square")}
      style={seul ? { aspectRatio: proportions(media) } : undefined}
    >
      <Image
        src={media.vignetteUrl ?? media.url}
        alt={media.nom}
        fill
        sizes={seul ? "(min-width: 640px) 448px, 90vw" : "(min-width: 640px) 220px, 50vw"}
        unoptimized={sansOptimisation(media.vignetteUrl ?? media.url)}
        className="object-cover"
      />
      <span
        aria-hidden="true"
        className="absolute right-2 bottom-2 flex size-8 items-center justify-center rounded-full bg-navy-700/75 text-white transition-transform group-hover:scale-105"
      >
        <ZoomIn className="size-4" />
      </span>
    </button>
  );
}

function Video({
  media,
  className,
  lectureAuto = false,
  proportions: rapport,
}: {
  media: MediaAffiche;
  className?: string;
  lectureAuto?: boolean;
  /** Largeur / hauteur du cadre ; sans elle, le cadre suit la vidéo. */
  proportions?: number;
}) {
  return (
    <div
      className={cn("relative w-full overflow-hidden rounded-[14px] bg-navy-700", className)}
      style={rapport ? { aspectRatio: rapport } : undefined}
    >
      <video
        controls
        playsInline
        autoPlay={lectureAuto}
        preload="metadata"
        poster={media.vignetteUrl ?? undefined}
        aria-label={`Vidéo ${media.nom}`}
        className="size-full max-h-[inherit] object-contain"
      >
        <source src={media.url} type={media.mime === "video/quicktime" ? "video/mp4" : media.mime} />
        <a href={media.url} className="inline-flex items-center gap-1.5 p-3 text-sm font-bold text-white underline">
          <Play aria-hidden="true" className="size-4" />
          Ouvrir la vidéo
        </a>
      </video>
    </div>
  );
}
