"use client";

/**
 * Agenda du téléphone et de la tablette : la période (semaine ou mois) en
 * liste, jour par jour. Pas de glisser-déposer : le menu de chaque carte
 * propose « Changer la date ». Quand aujourd'hui fait partie de la période,
 * les jours passés sont repliés pour arriver tout de suite sur la suite.
 */
import { Plus } from "lucide-react";
import Link from "next/link";

import { pluriel } from "@planner/lib/format";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

import { estDeplacable, estJourPasse, formaterJour, hrefNouvellePublication } from "./calcul";
import { CarteCalendrier } from "./carte-calendrier";

interface PropsAgenda {
  jours: readonly string[];
  parJour: ReadonlyMap<string, PublicationVue[]>;
  aujourdhui: string;
  marque: string | null;
  avecMarque: boolean;
  avecVille: boolean;
  onChangerDate(publication: PublicationVue): void;
}

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

function JourAgenda({
  jour,
  publications,
  props,
}: {
  jour: string;
  publications: readonly PublicationVue[];
  props: PropsAgenda;
}) {
  const { aujourdhui, marque, avecMarque, avecVille, onChangerDate } = props;
  const passe = estJourPasse(jour, aujourdhui);
  const estAujourdhui = jour === aujourdhui;
  return (
    <li data-jour={jour} aria-current={estAujourdhui ? "date" : undefined}>
      <div className="mb-2 flex min-h-10 items-center gap-2">
        <h3
          className={cn(
            "flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-extrabold",
            passe ? "text-muted-foreground" : "text-foreground",
          )}
        >
          {estAujourdhui && (
            <span className="inline-flex h-6 items-center rounded-full bg-navy-700 px-2.5 text-xs font-extrabold text-white">
              Aujourd&apos;hui
            </span>
          )}
          {majuscule(formaterJour(jour, "EEEE d MMMM"))}
        </h3>
        {!passe && (
          <Link
            href={hrefNouvellePublication({ date: jour, marque })}
            aria-label={`Nouvelle publication le ${formaterJour(jour, "EEEE d MMMM")}`}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-border-strong bg-card text-foreground outline-none transition-colors hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            <Plus aria-hidden="true" className="size-5" />
          </Link>
        )}
      </div>
      {publications.length > 0 ? (
        <ul className={cn("flex flex-col gap-2", passe && "opacity-85")}>
          {publications.map((publication) => (
            <li key={publication.id}>
              <CarteCalendrier
                publication={publication}
                variante="liste"
                avecMarque={avecMarque}
                avecVille={avecVille}
                onChangerDate={estDeplacable(publication) ? onChangerDate : undefined}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[14px] border border-dashed border-border-strong px-3.5 py-3 text-[13px] font-medium text-muted-foreground">
          Rien de prévu pour l&apos;instant.
        </p>
      )}
    </li>
  );
}

export function Agenda(props: PropsAgenda) {
  const { jours, parJour, aujourdhui } = props;
  const aAfficher = jours.filter((jour) => jour === aujourdhui || (parJour.get(jour)?.length ?? 0) > 0);
  const contientAujourdhui = jours.includes(aujourdhui);
  // Les jours passés ne se replient que s'il reste autre chose à montrer.
  const passes = contientAujourdhui ? aAfficher.filter((jour) => estJourPasse(jour, aujourdhui)) : [];
  const suite = aAfficher.filter((jour) => !passes.includes(jour));
  const nbPassees = passes.reduce((total, jour) => total + (parJour.get(jour)?.length ?? 0), 0);

  return (
    <div data-agenda="" className="flex flex-col gap-5">
      {passes.length > 0 && (
        <details className="group rounded-[14px] border border-border bg-navy-50/70">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-[14px] px-3.5 text-[13px] font-bold text-muted-foreground outline-none focus-visible:ring-4 focus-visible:ring-navy-100 [&::-webkit-details-marker]:hidden">
            <span>
              Jours passés
              <span className="font-medium"> · {pluriel(nbPassees, "publication")}</span>
            </span>
            <span className="text-info-700 group-open:hidden">Afficher</span>
            <span className="hidden text-info-700 group-open:inline">Masquer</span>
          </summary>
          <ol className="flex flex-col gap-5 px-3 pt-1 pb-3">
            {passes.map((jour) => (
              <JourAgenda key={jour} jour={jour} publications={parJour.get(jour) ?? []} props={props} />
            ))}
          </ol>
        </details>
      )}
      <ol className="flex flex-col gap-5">
        {suite.map((jour) => (
          <JourAgenda key={jour} jour={jour} publications={parJour.get(jour) ?? []} props={props} />
        ))}
      </ol>
    </div>
  );
}
