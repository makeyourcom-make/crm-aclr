"use client";

/**
 * Grilles du calendrier sur ordinateur : le mois (sept colonnes, une case par
 * jour, cartes compactes) et la semaine (sept colonnes, cartes détaillées).
 * Chaque jour à venir accepte le dépôt d'une carte.
 */
import { useDroppable } from "@dnd-kit/core";
import { Plus } from "lucide-react";
import Link from "next/link";

import { pluriel } from "@planner/lib/format";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

import {
  CARTES_PAR_CASE,
  estDeplacable,
  estJourPasse,
  formaterJour,
  hrefNouvellePublication,
  memeMois,
} from "./calcul";
import { CarteCalendrier, CarteDeplacable } from "./carte-calendrier";
import { idJour } from "./glisser";

export interface PropsGrille {
  jours: readonly string[];
  parJour: ReadonlyMap<string, PublicationVue[]>;
  /** Jour de référence de la période (pour estomper les jours des mois voisins). */
  reference: string;
  aujourdhui: string;
  /** Client filtré, transmis à « Nouvelle publication ». */
  marque: string | null;
  avecMarque: boolean;
  avecVille: boolean;
  /** Une carte est en cours de déplacement : les jours possibles se signalent. */
  glisseEnCours: boolean;
  onOuvrirJour(jour: string): void;
  onChangerDate(publication: PublicationVue): void;
}

const JOURS_SEMAINE = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];

/** Lien « + » d'un jour : il couvre toute la zone libre de la case. */
function LienNouvelle({ jour, marque, className }: { jour: string; marque: string | null; className?: string }) {
  return (
    <Link
      href={hrefNouvellePublication({ date: jour, marque })}
      aria-label={`Nouvelle publication le ${formaterJour(jour, "EEEE d MMMM")}`}
      title="Nouvelle publication ce jour-là"
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground/70 outline-none transition-colors after:absolute after:inset-0 after:content-[''] hover:bg-navy-100 hover:text-foreground focus-visible:bg-navy-100 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-navy-700",
        className,
      )}
    >
      <Plus aria-hidden="true" className="size-4" strokeWidth={2.5} />
    </Link>
  );
}

function classesDepot(passe: boolean, survole: boolean, glisseEnCours: boolean): string {
  if (survole) return "bg-info-50 ring-2 ring-info-500 ring-inset";
  if (glisseEnCours) return passe ? "opacity-50" : "bg-info-50/40";
  return "";
}

// ───────────────────────── Mois ─────────────────────────

function CaseJour({
  jour,
  index,
  publications,
  props,
}: {
  jour: string;
  index: number;
  publications: readonly PublicationVue[];
  props: PropsGrille;
}) {
  const { aujourdhui, reference, marque, avecMarque, avecVille, glisseEnCours, onOuvrirJour } = props;
  const passe = estJourPasse(jour, aujourdhui);
  const { setNodeRef, isOver } = useDroppable({ id: idJour(jour), data: { jour }, disabled: passe });
  const estAujourdhui = jour === aujourdhui;
  const horsMois = !memeMois(jour, reference);
  // Une quatrième carte prend la place qu'occuperait « +1 autre » : autant la montrer.
  const limite = publications.length <= CARTES_PAR_CASE + 1 ? publications.length : CARTES_PAR_CASE;
  const reste = publications.length - limite;
  const numero = formaterJour(jour, jour.endsWith("-01") || index === 0 ? "d MMM" : "d");
  const enClair = formaterJour(jour, "EEEE d MMMM");

  const pastille = cn(
    "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-extrabold tabular-nums",
    estAujourdhui
      ? "bg-navy-700 text-white"
      : passe || horsMois
        ? "text-muted-foreground"
        : "text-foreground",
  );

  return (
    <li
      ref={setNodeRef}
      data-jour={jour}
      aria-current={estAujourdhui ? "date" : undefined}
      className={cn(
        "group/jour relative flex min-h-32 min-w-0 flex-col gap-1 border-r border-b border-border p-1.5 transition-colors",
        passe ? "bg-navy-50/70" : "bg-card",
        classesDepot(passe, isOver, glisseEnCours),
      )}
    >
      <div className="flex min-h-6 items-center justify-between gap-1">
        <h3 className="leading-none">
          {publications.length > 0 ? (
            <button
              type="button"
              onClick={() => onOuvrirJour(jour)}
              aria-label={`${enClair}${estAujourdhui ? ", aujourd'hui" : ""} : ${pluriel(publications.length, "publication")}. Voir le détail du jour`}
              className={cn(
                pastille,
                "relative z-10 outline-none transition-colors hover:bg-navy-100 hover:text-foreground focus-visible:ring-2 focus-visible:ring-navy-700",
                estAujourdhui && "hover:bg-navy-600 hover:text-white",
              )}
            >
              {numero}
            </button>
          ) : (
            <span className={pastille}>
              <span aria-hidden="true">{numero}</span>
              <span className="sr-only">
                {enClair}
                {estAujourdhui ? ", aujourd'hui" : ""}
              </span>
            </span>
          )}
        </h3>
        {!passe && <LienNouvelle jour={jour} marque={marque} />}
      </div>

      {publications.length > 0 && (
        <ul className={cn("relative z-10 flex min-w-0 flex-col gap-1", passe && "opacity-80")}>
          {publications.slice(0, limite).map((publication) => (
            <li key={publication.id} className="min-w-0">
              {estDeplacable(publication) ? (
                <CarteDeplacable
                  publication={publication}
                  variante="mois"
                  avecMarque={avecMarque}
                  avecVille={avecVille}
                />
              ) : (
                <CarteCalendrier
                  publication={publication}
                  variante="mois"
                  avecMarque={avecMarque}
                  avecVille={avecVille}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {reste > 0 && (
        <button
          type="button"
          onClick={() => onOuvrirJour(jour)}
          aria-label={`Voir les ${reste} autres publications du ${enClair}`}
          className="relative z-10 self-start rounded-[8px] px-1.5 py-0.5 text-[11px] font-extrabold text-info-700 outline-none transition-colors hover:bg-info-50 focus-visible:ring-2 focus-visible:ring-navy-700"
        >
          +{reste} autres
        </button>
      )}
    </li>
  );
}

export function GrilleMois(props: PropsGrille) {
  const { jours, parJour } = props;
  return (
    <div className="overflow-hidden rounded-[16px] border border-border bg-card shadow-[0_1px_2px_rgba(14,25,54,0.04)]">
      <div
        aria-hidden="true"
        className="grid grid-cols-7 border-b border-border bg-navy-50 text-center text-[11px] font-extrabold tracking-wide text-muted-foreground uppercase"
      >
        {JOURS_SEMAINE.map((nom) => (
          <span key={nom} className="py-2">
            {nom}
          </span>
        ))}
      </div>
      {/* Marges négatives : les bordures du bord droit et du bas sortent du cadre. */}
      <ul data-grille="mois" className="-mr-px -mb-px grid grid-cols-7">
        {jours.map((jour, index) => (
          <CaseJour
            key={jour}
            jour={jour}
            index={index}
            publications={parJour.get(jour) ?? []}
            props={props}
          />
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────── Semaine ─────────────────────────

function ColonneJour({
  jour,
  publications,
  props,
}: {
  jour: string;
  publications: readonly PublicationVue[];
  props: PropsGrille;
}) {
  const { aujourdhui, marque, avecMarque, avecVille, glisseEnCours, onChangerDate } = props;
  const passe = estJourPasse(jour, aujourdhui);
  const { setNodeRef, isOver } = useDroppable({ id: idJour(jour), data: { jour }, disabled: passe });
  const estAujourdhui = jour === aujourdhui;

  return (
    <li
      ref={setNodeRef}
      data-jour={jour}
      aria-current={estAujourdhui ? "date" : undefined}
      className={cn(
        "relative flex min-h-[26rem] min-w-0 flex-col gap-2 rounded-[14px] border border-border p-1.5 transition-colors",
        passe ? "bg-navy-50/70" : "bg-card",
        estAujourdhui && "border-navy-700",
        classesDepot(passe, isOver, glisseEnCours),
      )}
    >
      <div className="flex items-start justify-between gap-1 px-1 pt-1">
        <h3 className="flex min-w-0 flex-col gap-1 leading-none">
          <span
            aria-hidden="true"
            className={cn(
              "text-[11px] font-extrabold tracking-wide uppercase",
              estAujourdhui ? "text-navy-700" : "text-muted-foreground",
            )}
          >
            {formaterJour(jour, "EEE")}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              "inline-flex h-7 min-w-7 items-center justify-center self-start rounded-full font-display text-base font-extrabold tabular-nums",
              estAujourdhui ? "bg-navy-700 px-2 text-white" : passe ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {formaterJour(jour, "d")}
          </span>
          <span className="sr-only">
            {formaterJour(jour, "EEEE d MMMM")}
            {estAujourdhui ? ", aujourd'hui" : ""} : {pluriel(publications.length, "publication")}
          </span>
        </h3>
        {!passe && <LienNouvelle jour={jour} marque={marque} className="size-7" />}
      </div>

      {publications.length > 0 && (
        <ul className={cn("relative z-10 flex min-w-0 flex-col gap-1.5", passe && "opacity-80")}>
          {publications.map((publication) => (
            <li key={publication.id} className="min-w-0">
              {estDeplacable(publication) ? (
                <CarteDeplacable
                  publication={publication}
                  variante="semaine"
                  avecMarque={avecMarque}
                  avecVille={avecVille}
                  onChangerDate={onChangerDate}
                />
              ) : (
                <CarteCalendrier
                  publication={publication}
                  variante="semaine"
                  avecMarque={avecMarque}
                  avecVille={avecVille}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function GrilleSemaine(props: PropsGrille) {
  const { jours, parJour } = props;
  return (
    <ul data-grille="semaine" className="grid grid-cols-7 gap-2">
      {jours.map((jour) => (
        <ColonneJour key={jour} jour={jour} publications={parJour.get(jour) ?? []} props={props} />
      ))}
    </ul>
  );
}
