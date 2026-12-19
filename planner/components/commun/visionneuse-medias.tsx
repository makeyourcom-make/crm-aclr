"use client";

/**
 * Les médias d'une publication en grand, comme ils défileront une fois
 * publiés : un clic sur une image ou une vidéo de l'aperçu l'ouvre, les
 * flèches (boutons, clavier, glissé du doigt) passent à la suivante.
 *
 *   const [ouvert, setOuvert] = useState<number | null>(null);
 *   <VisionneuseMedias medias={medias} ouvert={ouvert} onOuvert={setOuvert} />
 */
import { ChevronLeft, ChevronRight } from "lucide-react";
import Image from "next/image";
import { useRef } from "react";

import type { MediaMiniature } from "@planner/components/commun/miniature-media";
import { Button } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@planner/components/ui/dialog";
import { sansOptimisation } from "@planner/lib/images";
import { cn } from "@planner/lib/utils";

export interface VisionneuseMediasProps {
  medias: readonly MediaMiniature[];
  /** Position du média ouvert ; null : fermé. */
  ouvert: number | null;
  onOuvert(position: number | null): void;
  /** Format vertical (story, Reel) : la vue garde ses proportions. */
  vertical?: boolean;
}

export function VisionneuseMedias({ medias, ouvert, onOuvert, vertical = false }: VisionneuseMediasProps) {
  const depart = useRef<number | null>(null);
  const nb = medias.length;
  const courant = ouvert !== null ? (medias[ouvert] ?? null) : null;
  const aller = (pas: number) => {
    if (ouvert === null || nb < 2) return;
    onOuvert((ouvert + pas + nb) % nb);
  };

  return (
    <Dialog open={courant !== null} onOpenChange={(etat) => !etat && onOuvert(null)}>
      <DialogContent
        className="gap-3 p-3 sm:max-w-3xl"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") aller(1);
          if (e.key === "ArrowLeft") aller(-1);
        }}
      >
        <DialogTitle className="pr-10 text-sm font-extrabold break-words">
          {nb > 1 && ouvert !== null ? `${ouvert + 1} sur ${nb}` : (courant?.nom ?? "Visuel")}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Média de la publication, en grand. Les flèches passent au suivant.
        </DialogDescription>
        {courant && (
          <div
            className={cn(
              "relative mx-auto w-full overflow-hidden rounded-[12px] bg-navy-700",
              vertical ? "aspect-[9/16] max-h-[72dvh] w-auto" : "h-[min(72dvh,680px)]",
            )}
            onTouchStart={(e) => {
              depart.current = e.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const x = e.changedTouches[0]?.clientX;
              if (depart.current !== null && x !== undefined && Math.abs(x - depart.current) > 40)
                aller(x < depart.current ? 1 : -1);
              depart.current = null;
            }}
          >
            {courant.type === "VIDEO" ? (
              <video
                key={courant.url}
                controls
                autoPlay
                playsInline
                src={courant.url}
                poster={courant.vignetteUrl ?? undefined}
                aria-label={`Vidéo ${courant.nom}`}
                className="size-full object-contain"
              />
            ) : (
              <Image
                key={courant.url}
                src={courant.url}
                alt={courant.nom}
                fill
                sizes="(min-width: 768px) 740px, 100vw"
                unoptimized={sansOptimisation(courant.url)}
                className="object-contain"
              />
            )}
            {nb > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => aller(-1)}
                  aria-label="Média précédent"
                  className="absolute top-1/2 left-2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-navy-700 shadow outline-none hover:bg-white focus-visible:ring-4 focus-visible:ring-navy-100"
                >
                  <ChevronLeft aria-hidden="true" className="size-6" />
                </button>
                <button
                  type="button"
                  onClick={() => aller(1)}
                  aria-label="Média suivant"
                  className="absolute top-1/2 right-2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-navy-700 shadow outline-none hover:bg-white focus-visible:ring-4 focus-visible:ring-navy-100"
                >
                  <ChevronRight aria-hidden="true" className="size-6" />
                </button>
              </>
            )}
          </div>
        )}
        {nb > 1 && ouvert !== null && (
          <div className="flex items-center justify-center gap-1.5" aria-hidden="true">
            {medias.map((m, i) => (
              <span
                key={`${m.url}-${i}`}
                className={cn("size-2 rounded-full", i === ouvert ? "bg-navy-700" : "bg-navy-200")}
              />
            ))}
          </div>
        )}
        {nb > 1 && (
          <div className="flex justify-between gap-2 sm:hidden">
            <Button type="button" variant="outline" size="lg" onClick={() => aller(-1)}>
              <ChevronLeft aria-hidden="true" />
              Précédent
            </Button>
            <Button type="button" variant="outline" size="lg" onClick={() => aller(1)}>
              Suivant
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
