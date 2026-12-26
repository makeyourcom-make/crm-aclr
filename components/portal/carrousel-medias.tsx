"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { PublicationEspace } from "@/lib/planner-espace";
import { sansOptimisation } from "@planner/lib/images";

type Media = PublicationEspace["medias"][number];

/** Au-delà, les points deviennent illisibles : le compteur suffit. */
const POINTS_MAX = 12;
const FLECHE =
  "absolute top-1/2 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-[#0e1936] shadow outline-none hover:bg-white focus-visible:ring-4 focus-visible:ring-[#2350c9]/50 disabled:invisible [@media(hover:hover)]:flex";

/** Le cadre prend les proportions du premier visuel, comme sur Instagram, sans devenir trop haut ni trop plat. */
function proportions(m: Media): number {
  if (!m.largeur || !m.hauteur) return 4 / 5;
  return Math.min(1.91, Math.max(9 / 16, m.largeur / m.hauteur));
}

/**
 * Les visuels d'une publication, comme ils défileront une fois en ligne : on
 * passe de l'un à l'autre en glissant le doigt (flèches à la souris), et un
 * appui sur une photo l'ouvre en plein écran, où le défilement continue.
 */
export function CarrouselMedias({ medias }: { medias: readonly Media[] }) {
  const [position, setPosition] = useState(0);
  const [plein, setPlein] = useState(false);
  if (medias.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <Bande medias={medias} position={position} onPosition={setPosition} onOuvrir={() => setPlein(true)} />
      {medias.length > 1 && medias.length <= POINTS_MAX && (
        <div aria-hidden="true" className="flex justify-center gap-1.5">
          {medias.map((m, i) => (
            <span
              key={`${m.url}-${i}`}
              className={`size-1.5 rounded-full transition-colors ${i === position ? "bg-[#2350c9]" : "bg-foreground/20"}`}
            />
          ))}
        </div>
      )}
      {plein && <PleinEcran medias={medias} position={position} onPosition={setPosition} onFermer={() => setPlein(false)} />}
    </div>
  );
}

function PleinEcran({ onFermer, ...bande }: Omit<BandeProps, "onOuvrir"> & { onFermer(): void }) {
  const cadre = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = cadre.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={cadre}
      onClose={onFermer}
      aria-label="Visuels en plein écran"
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-black p-0"
    >
      <Bande {...bande} />
      <button
        type="button"
        aria-label="Fermer"
        onClick={() => cadre.current?.close()}
        className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] flex size-11 items-center justify-center rounded-full bg-black/60 text-white outline-none focus-visible:ring-4 focus-visible:ring-white/60"
      >
        <X aria-hidden="true" className="size-6" />
      </button>
    </dialog>
  );
}

interface BandeProps {
  medias: readonly Media[];
  position: number;
  onPosition(i: number): void;
  /** Absent : la bande occupe déjà tout l'écran. */
  onOuvrir?(): void;
}

function Bande({ medias, position, onPosition, onOuvrir }: BandeProps) {
  const bande = useRef<HTMLDivElement>(null);
  const plein = !onOuvrir;
  // Dès le premier geste, toutes les photos se chargent : un glissé rapide ne tombe pas sur du vide.
  const [touche, setTouche] = useState(plein);
  const nb = medias.length;

  // La carte et le plein écran montrent toujours le même visuel ; un glissé en cours n'est jamais interrompu.
  useLayoutEffect(() => {
    const b = bande.current;
    if (b && Math.round(b.scrollLeft / Math.max(1, b.clientWidth)) !== position) {
      b.scrollTo({ left: position * b.clientWidth, behavior: "instant" });
    }
    // Une vidéo qu'on vient de quitter ne continue pas à jouer hors de l'écran.
    b?.querySelectorAll("video").forEach((v) => {
      if (v.dataset.position !== String(position)) v.pause();
    });
  }, [position]);

  // Téléphone tourné : la bande se recale sur le visuel affiché.
  const actuelle = useRef(position);
  useEffect(() => {
    actuelle.current = position;
  }, [position]);
  useEffect(() => {
    const recaler = () => {
      const b = bande.current;
      b?.scrollTo({ left: actuelle.current * b.clientWidth, behavior: "instant" });
    };
    window.addEventListener("resize", recaler);
    return () => window.removeEventListener("resize", recaler);
  }, []);

  const aller = (i: number) => {
    setTouche(true);
    onPosition(Math.min(nb - 1, Math.max(0, i)));
  };

  return (
    <div className={plein ? "relative size-full" : "relative overflow-hidden rounded-[10px] bg-muted"}>
      <div
        ref={bande}
        onPointerEnter={() => setTouche(true)}
        onScroll={(e) => {
          setTouche(true);
          const i = Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth));
          if (i !== position) onPosition(i);
        }}
        onKeyDown={(e) => {
          if (nb < 2 || (e.key !== "ArrowRight" && e.key !== "ArrowLeft") || e.target instanceof HTMLVideoElement) return;
          e.preventDefault();
          aller(position + (e.key === "ArrowRight" ? 1 : -1));
        }}
        {...(nb > 1 ? { role: "group", tabIndex: 0, "aria-label": `${nb} visuels à faire défiler` } : {})}
        style={plein ? undefined : { aspectRatio: proportions(medias[0]) }}
        className={`flex w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2350c9] [&::-webkit-scrollbar]:hidden ${plein ? "h-full" : "max-h-[520px]"}`}
      >
        {medias.map((m, i) => (
          <div key={`${m.url}-${i}`} className="relative h-full w-full shrink-0 snap-center snap-always">
            {m.type === "VIDEO" ? (
              <video
                src={m.url}
                data-position={i}
                poster={m.vignetteUrl ?? undefined}
                controls
                playsInline
                preload="metadata"
                className="size-full bg-black object-contain"
              />
            ) : m.type === "IMAGE" ? (
              <>
                <Image
                  src={m.url}
                  alt={nb > 1 ? `Visuel ${i + 1} sur ${nb}` : "Visuel de la publication"}
                  fill
                  sizes={plein ? "100vw" : "(min-width: 768px) 700px, 100vw"}
                  unoptimized={sansOptimisation(m.url)}
                  loading={touche ? "eager" : "lazy"}
                  draggable={false}
                  className="object-contain"
                />
                {onOuvrir && (
                  <button
                    type="button"
                    tabIndex={i === position ? 0 : -1}
                    onClick={onOuvrir}
                    aria-label="Voir en plein écran"
                    className="absolute inset-0 cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2350c9]"
                  />
                )}
              </>
            ) : (
              <a
                href={m.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`flex size-full items-center justify-center p-4 text-sm font-medium underline ${plein ? "text-white" : ""}`}
              >
                Voir le document joint
              </a>
            )}
          </div>
        ))}
      </div>

      {nb > 1 && (
        <>
          <span
            className={`pointer-events-none absolute rounded-full bg-black/70 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-white ${plein ? "right-4 top-[max(1.4rem,env(safe-area-inset-top))]" : "right-2 top-2"}`}
          >
            <span className="sr-only">Visuel </span>
            {position + 1}/{nb}
          </span>
          <button type="button" aria-label="Visuel précédent" disabled={position === 0} onClick={() => aller(position - 1)} className={`left-2 ${FLECHE}`}>
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
          <button type="button" aria-label="Visuel suivant" disabled={position >= nb - 1} onClick={() => aller(position + 1)} className={`right-2 ${FLECHE}`}>
            <ChevronRight aria-hidden="true" className="size-5" />
          </button>
        </>
      )}
    </div>
  );
}
