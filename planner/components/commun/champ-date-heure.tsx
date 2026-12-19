"use client";

/**
 * Champ « date et heure » d'une publication : une date et une heure, saisies
 * dans le fuseau de la marque, réunies dans une chaîne « 2026-12-07T09:00 »
 * (le format de `Publication.heureLocale`, attendu par le workflow).
 *
 *   const [heure, setHeure] = useState<string | null>(publication.heureLocale);
 *   <ChampDateHeure valeur={heure} onChange={setHeure} fuseau={marque.fuseau}
 *                   erreur={erreurs.heureLocale} />
 *
 * `onChange` reçoit la chaîne complète dès que la date ET l'heure sont
 * remplies, et `null` tant qu'il en manque une. Le fuseau de la marque est
 * rappelé sous le champ : l'heure saisie est celle du client, pas celle de
 * l'ordinateur.
 */
import { Globe, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
} from "@planner/components/commun/styles-formulaire";
import {
  decalageDuFuseau,
  estFuseauValide,
  estHeureLocaleValide,
  localVersUtc,
  villeDuFuseau,
} from "@planner/lib/dates";
import { cn } from "@planner/lib/utils";

export interface ChampDateHeureProps {
  /** « 2026-12-07T09:00 », ou null tant qu'aucune date n'est choisie. */
  valeur: string | null;
  onChange(valeur: string | null): void;
  /** Fuseau de la marque (« Europe/Zurich »). */
  fuseau: string;
  /** Titre du champ. */
  libelle?: string;
  /** Nom d'un champ caché portant la valeur, pour un formulaire natif. */
  nom?: string;
  /** Première date acceptée, « 2026-12-07T09:00 » (seule la date est imposée au calendrier). */
  min?: string;
  /** Message d'erreur à afficher sous le champ. */
  erreur?: string | null;
  /** Aide affichée sous le champ. */
  aide?: ReactNode;
  requis?: boolean;
  disabled?: boolean;
  className?: string;
}

function decouper(valeur: string | null): { date: string; heure: string } {
  if (!valeur || !estHeureLocaleValide(valeur)) return { date: "", heure: "" };
  return { date: valeur.slice(0, 10), heure: valeur.slice(11, 16) };
}

/** « Heure de Zurich (UTC+1) » ; le décalage est celui du jour choisi. */
function libelleFuseau(fuseau: string, valeur: string | null): string {
  if (!estFuseauValide(fuseau)) return "Fuseau du client inconnu";
  const ville = villeDuFuseau(fuseau);
  if (!valeur || !estHeureLocaleValide(valeur)) return `Heure de ${ville}`;
  return `Heure de ${ville} (${decalageDuFuseau(fuseau, localVersUtc(valeur, fuseau))})`;
}

export function ChampDateHeure({
  valeur,
  onChange,
  fuseau,
  libelle = "Date et heure de publication",
  nom,
  min,
  erreur,
  aide,
  requis = false,
  disabled = false,
  className,
}: ChampDateHeureProps) {
  const id = useId();
  // Saisie en cours : la date sans l'heure, ou l'inverse. Tant qu'elle existe,
  // c'est elle qui est affichée ; une valeur complète la remplace.
  const [partiel, setPartiel] = useState<{ date: string; heure: string } | null>(null);
  const { date, heure } = partiel ?? decouper(valeur);

  function saisir(nouvelleDate: string, nouvelleHeure: string) {
    if (nouvelleDate && nouvelleHeure) {
      setPartiel(null);
      onChange(`${nouvelleDate}T${nouvelleHeure}`);
      return;
    }
    setPartiel(nouvelleDate || nouvelleHeure ? { date: nouvelleDate, heure: nouvelleHeure } : null);
    if (valeur !== null) onChange(null);
  }

  const incomplet = partiel !== null;
  const idZone = `${id}-fuseau`;
  const idErreur = `${id}-erreur`;
  const idAide = `${id}-aide`;
  const decrit = [idZone, aide ? idAide : null, erreur ? idErreur : null].filter(Boolean).join(" ");

  return (
    <fieldset
      disabled={disabled}
      aria-describedby={decrit}
      className={cn("min-w-0 border-0 p-0", className)}
    >
      <legend className={CLASSE_LIBELLE}>
        {libelle}
        {requis && (
          <span aria-hidden="true" className="text-alert-700">
            {" "}
            *
          </span>
        )}
      </legend>

      <div className="flex min-w-0 flex-wrap items-end gap-2">
        <div className="min-w-[9.5rem] flex-1">
          <label htmlFor={`${id}-date`} className="sr-only">
            Date
          </label>
          <input
            id={`${id}-date`}
            type="date"
            value={date}
            min={min ? min.slice(0, 10) : undefined}
            required={requis}
            aria-invalid={erreur ? true : undefined}
            onChange={(e) => saisir(e.target.value, heure)}
            className={CLASSE_CHAMP}
          />
        </div>
        <div className="w-[7.5rem] shrink-0">
          <label htmlFor={`${id}-heure`} className="sr-only">
            Heure
          </label>
          <input
            id={`${id}-heure`}
            type="time"
            value={heure}
            step={60}
            required={requis}
            aria-invalid={erreur ? true : undefined}
            onChange={(e) => saisir(date, e.target.value)}
            className={cn(CLASSE_CHAMP, "tabular-nums")}
          />
        </div>
        {!requis && !disabled && (date || heure) && (
          <button
            type="button"
            onClick={() => saisir("", "")}
            className="inline-flex h-11 shrink-0 items-center gap-1 rounded-[12px] px-2.5 text-[13px] font-bold text-muted-foreground transition-colors outline-none hover:bg-navy-50 hover:text-foreground focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            <X aria-hidden="true" className="size-4" />
            Retirer la date
          </button>
        )}
      </div>

      {nom && <input type="hidden" name={nom} value={incomplet ? "" : (valeur ?? "")} />}

      <p id={idZone} className={cn(CLASSE_AIDE, "flex items-center gap-1.5 font-semibold")}>
        <Globe aria-hidden="true" className="size-3.5 shrink-0" />
        {libelleFuseau(fuseau, incomplet ? null : valeur)}
      </p>
      {incomplet && !erreur && (
        <p className={CLASSE_AIDE} role="status">
          {date ? "Il manque l'heure." : "Il manque la date."}
        </p>
      )}
      {aide && (
        <p id={idAide} className={CLASSE_AIDE}>
          {aide}
        </p>
      )}
      {erreur && (
        <p id={idErreur} role="alert" className={CLASSE_ERREUR_CHAMP}>
          {erreur}
        </p>
      )}
    </fieldset>
  );
}
