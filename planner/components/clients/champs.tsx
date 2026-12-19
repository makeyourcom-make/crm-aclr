"use client";

/**
 * Petits champs partagés par les formulaires du module « Clients » : liste des
 * fuseaux, interrupteur avec son explication, choix parmi quelques options
 * expliquées (boutons radio en cartes).
 */
import type { ReactNode } from "react";

import { CLASSE_LISTE } from "@planner/components/commun/styles-formulaire";
import { Switch } from "@planner/components/ui/switch";
import { decalageDuFuseau, estFuseauValide, villeDuFuseau } from "@planner/lib/dates";
import { FUSEAUX_PROPOSES } from "@planner/lib/marques/regles";
import { cn } from "@planner/lib/utils";

function libelleFuseau(fuseau: string): string {
  if (!estFuseauValide(fuseau)) return fuseau;
  return `${villeDuFuseau(fuseau)} (${decalageDuFuseau(fuseau)})`;
}

/** Liste des fuseaux proposés ; le fuseau actuel y est ajouté s'il n'y figure pas. */
export function ListeFuseaux({
  id,
  valeur,
  onChange,
  disabled,
}: {
  id: string;
  valeur: string;
  onChange(fuseau: string): void;
  disabled?: boolean;
}) {
  const proposes: readonly string[] = FUSEAUX_PROPOSES;
  const fuseaux = proposes.includes(valeur) ? proposes : [valeur, ...proposes];
  return (
    <select
      id={id}
      value={valeur}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={CLASSE_LISTE}
    >
      {fuseaux.map((fuseau) => (
        <option key={fuseau} value={fuseau}>
          {libelleFuseau(fuseau)}
        </option>
      ))}
    </select>
  );
}

/** Interrupteur avec son libellé cliquable et une phrase d'explication. */
export function InterrupteurExplique({
  id,
  libelle,
  explication,
  actif,
  onChange,
  disabled,
  className,
}: {
  id: string;
  libelle: string;
  explication?: ReactNode;
  actif: boolean;
  onChange(actif: boolean): void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-4 rounded-[14px] border border-border bg-card px-3.5 py-3",
        className,
      )}
    >
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-sm font-bold text-foreground">
          {libelle}
        </label>
        {explication && (
          <p id={`${id}-aide`} className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {explication}
          </p>
        )}
      </div>
      <Switch
        id={id}
        checked={actif}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-describedby={explication ? `${id}-aide` : undefined}
        className="mt-0.5"
      />
    </div>
  );
}

export interface OptionExpliquee<T extends string> {
  valeur: T;
  titre: string;
  detail?: string;
}

/**
 * Choix unique parmi quelques options expliquées : de vrais boutons radio,
 * présentés en cartes (cible tactile de toute la carte).
 */
export function ChoixExplique<T extends string>({
  nom,
  legende,
  options,
  valeur,
  onChange,
  disabled,
  enLigne = false,
}: {
  /** Attribut `name` commun aux boutons radio. */
  nom: string;
  legende: string;
  options: readonly OptionExpliquee<T>[];
  valeur: T;
  onChange(valeur: T): void;
  disabled?: boolean;
  /** Côte à côte dès la largeur tablette (options courtes). */
  enLigne?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-1.5 block text-xs font-bold text-foreground">{legende}</legend>
      <div className={cn("grid gap-2", enLigne && "sm:grid-cols-2")}>
        {options.map((option) => {
          const choisi = option.valeur === valeur;
          return (
            <label
              key={option.valeur}
              className={cn(
                "flex min-h-11 cursor-pointer items-start gap-2.5 rounded-[12px] border px-3 py-2.5 transition-colors has-focus-visible:ring-4 has-focus-visible:ring-navy-100",
                choisi
                  ? "border-navy-700 bg-navy-50"
                  : "border-border-strong bg-card hover:bg-navy-50/60",
              )}
            >
              <input
                type="radio"
                name={nom}
                value={option.valeur}
                checked={choisi}
                onChange={() => onChange(option.valeur)}
                className="mt-0.5 size-4 shrink-0 accent-navy-700"
              />
              <span className="min-w-0">
                <span className="block text-sm leading-snug font-bold text-foreground">{option.titre}</span>
                {option.detail && (
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    {option.detail}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
