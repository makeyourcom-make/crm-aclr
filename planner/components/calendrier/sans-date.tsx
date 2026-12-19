"use client";

/**
 * Liste « Sans date » : les brouillons qui n'ont pas encore de date, pour le
 * filtre en cours. On en glisse un sur un jour (il reçoit 09:00), ou on passe
 * par son menu « Choisir une date ».
 */
import { CalendarOff } from "lucide-react";
import Link from "next/link";

import { pluriel } from "@planner/lib/format";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

import { HEURE_PAR_DEFAUT } from "./calcul";
import { CarteDeplacable } from "./carte-calendrier";

interface PropsSansDate {
  publications: readonly PublicationVue[];
  /** Nombre total de brouillons sans date pour ce filtre (la liste peut être coupée). */
  total: number;
  avecMarque: boolean;
  onChangerDate(publication: PublicationVue): void;
  className?: string;
}

export function SansDate({ publications, total, avecMarque, onChangerDate, className }: PropsSansDate) {
  const enPlus = total - publications.length;
  return (
    <aside
      aria-labelledby="calendrier-sans-date"
      className={cn(
        // Téléphone : liste sous l'agenda. Ordinateur : bandeau au-dessus de la
        // grille. Très grand écran : colonne à droite.
        "flex min-w-0 flex-col gap-3 rounded-[16px] border border-border bg-card p-3 shadow-[0_1px_2px_rgba(14,25,54,0.04)] lg:flex-row lg:items-center lg:py-2.5 2xl:flex-col 2xl:items-stretch 2xl:py-3",
        className,
      )}
    >
      <div className="min-w-0 lg:w-52 lg:shrink-0 2xl:w-auto">
        <h2
          id="calendrier-sans-date"
          className="flex items-center gap-2 text-sm font-extrabold text-foreground"
        >
          <CalendarOff aria-hidden="true" className="size-4 text-muted-foreground" />
          Sans date
          <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-navy-100 px-1.5 text-[11px] font-extrabold text-navy-700 tabular-nums">
            {total}
            <span className="sr-only"> {total > 1 ? "brouillons" : "brouillon"}</span>
          </span>
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Glisse un brouillon sur un jour (il sera prévu à {HEURE_PAR_DEFAUT}) ou ouvre son menu.
        </p>
      </div>

      {/* Marge et retrait : l'anneau de focus des cartes n'est pas rogné par le défilement. */}
      <ul className="-m-1 flex min-w-0 flex-1 flex-col gap-2 p-1 lg:flex-row lg:overflow-x-auto 2xl:flex-col 2xl:overflow-visible">
        {publications.map((publication) => (
          <li key={publication.id} className="min-w-0 lg:w-60 lg:shrink-0 2xl:w-auto">
            <CarteDeplacable
              publication={publication}
              variante="compacte"
              avecMarque={avecMarque}
              avecVille={false}
              onChangerDate={onChangerDate}
            />
          </li>
        ))}
      </ul>

      {enPlus > 0 && (
        <p className="text-xs leading-relaxed text-muted-foreground lg:w-40 lg:shrink-0 2xl:w-auto">
          Et {pluriel(enPlus, "autre brouillon", "autres brouillons")} sans date.{" "}
          <Link href="/planner/publications" className="font-bold text-info-700 underline-offset-4 hover:underline">
            Voir toutes les publications
          </Link>
        </p>
      )}
    </aside>
  );
}
