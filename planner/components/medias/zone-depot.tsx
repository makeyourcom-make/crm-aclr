"use client";

/**
 * Dépôt de fichiers : le champ de fichier caché, la zone où l'on glisse les
 * fichiers, et le petit outil `useDepot` pour rendre n'importe quel bloc
 * sensible au glisser-déposer.
 *
 *   const champ = useRef<ChampFichiersRef>(null);
 *   <ChampFichiers ref={champ} types={types} surFichiers={ajouter} />
 *   <Button onClick={() => champ.current?.ouvrir()}>Ajouter des fichiers</Button>
 *   <ZoneDepot surFichiers={ajouter} surParcourir={() => champ.current?.ouvrir()} />
 */
import type { TypeMedia } from "@myc/planner-prisma";
import { Upload } from "lucide-react";
import {
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type Ref,
} from "react";

import { attributAccept, phraseAcceptes } from "@planner/lib/medias/regles";
import { cn } from "@planner/lib/utils";

// ───────────────────────── Champ de fichier caché ─────────────────────────

export interface ChampFichiersRef {
  /** Ouvre la fenêtre de choix de fichiers (à appeler dans un clic). */
  ouvrir(): void;
}

export function ChampFichiers({
  ref,
  types,
  multiple = true,
  libelle = "Choisir des fichiers à ajouter",
  surFichiers,
}: {
  ref?: Ref<ChampFichiersRef>;
  types?: readonly TypeMedia[] | null;
  multiple?: boolean;
  libelle?: string;
  surFichiers(fichiers: File[]): void;
}) {
  const champ = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ ouvrir: () => champ.current?.click() }), []);

  return (
    <input
      ref={champ}
      type="file"
      multiple={multiple}
      accept={attributAccept(types)}
      aria-label={libelle}
      tabIndex={-1}
      className="sr-only"
      onChange={(evenement) => {
        const fichiers = Array.from(evenement.target.files ?? []);
        // Remise à zéro : choisir deux fois le même fichier doit relancer un envoi.
        evenement.target.value = "";
        if (fichiers.length > 0) surFichiers(fichiers);
      }}
    />
  );
}

// ───────────────────────── Glisser-déposer ─────────────────────────

function porteDesFichiers(evenement: DragEvent): boolean {
  return Array.from(evenement.dataTransfer?.types ?? []).includes("Files");
}

/**
 * Rend un bloc sensible au dépôt de fichiers. `survol` est vrai tant que des
 * fichiers sont au-dessus du bloc.
 */
export function useDepot(surFichiers: (fichiers: File[]) => void, actif = true) {
  const [survol, setSurvol] = useState(false);
  // Les événements d'entrée et de sortie se déclenchent pour chaque élément enfant.
  const profondeur = useRef(0);

  const onDragEnter = useCallback(
    (evenement: DragEvent) => {
      if (!actif || !porteDesFichiers(evenement)) return;
      evenement.preventDefault();
      profondeur.current += 1;
      setSurvol(true);
    },
    [actif],
  );
  const onDragOver = useCallback(
    (evenement: DragEvent) => {
      if (!actif || !porteDesFichiers(evenement)) return;
      evenement.preventDefault();
      evenement.dataTransfer.dropEffect = "copy";
    },
    [actif],
  );
  const onDragLeave = useCallback(
    (evenement: DragEvent) => {
      if (!actif || !porteDesFichiers(evenement)) return;
      profondeur.current = Math.max(0, profondeur.current - 1);
      if (profondeur.current === 0) setSurvol(false);
    },
    [actif],
  );
  const onDrop = useCallback(
    (evenement: DragEvent) => {
      if (!actif || !porteDesFichiers(evenement)) return;
      evenement.preventDefault();
      evenement.stopPropagation();
      profondeur.current = 0;
      setSurvol(false);
      const fichiers = Array.from(evenement.dataTransfer.files ?? []);
      if (fichiers.length > 0) surFichiers(fichiers);
    },
    [actif, surFichiers],
  );

  return { survol, cible: { onDragEnter, onDragOver, onDragLeave, onDrop } };
}

// ───────────────────────── Zone visible ─────────────────────────

export function ZoneDepot({
  surFichiers,
  surParcourir,
  types,
  compacte = false,
  libelleBouton = "Parcourir",
  survol: survolExterne,
  className,
  children,
}: {
  surFichiers(fichiers: File[]): void;
  /** Ouvre le choix de fichiers (voir `ChampFichiers`). */
  surParcourir(): void;
  types?: readonly TypeMedia[] | null;
  compacte?: boolean;
  libelleBouton?: string;
  /**
   * À fournir quand un bloc parent reçoit déjà les fichiers déposés
   * (`useDepot` sur toute la page) : la zone ne fait alors que le montrer.
   */
  survol?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const interne = useDepot(surFichiers, survolExterne === undefined);
  const survol = survolExterne ?? interne.survol;
  const cible = survolExterne === undefined ? interne.cible : {};

  return (
    <div
      {...cible}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-[16px] border border-dashed px-4 py-3 transition-colors sm:flex-row sm:items-center",
        !compacte && "py-5",
        survol ? "border-navy-700 bg-navy-50" : "border-border-strong bg-card/70",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="hidden size-10 shrink-0 items-center justify-center rounded-[12px] bg-mail-50 text-mail-700 sm:flex"
      >
        <Upload className="size-5" strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1">
        {/* Glisser un fichier n'a de sens qu'avec une souris : le titre s'efface sur téléphone. */}
        <p className="hidden text-sm font-extrabold text-foreground sm:block">
          {survol ? "Lâche les fichiers pour les ajouter" : "Glisse des fichiers ici"}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground sm:mt-0.5">
          {children ?? `${phraseAcceptes(types)}.`}
        </p>
      </div>
      <button
        type="button"
        onClick={surParcourir}
        className="order-first inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[12px] border border-border-strong bg-card px-4 text-sm font-bold text-foreground transition-colors outline-none hover:bg-navy-50 focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100 sm:order-none sm:h-10"
      >
        <Upload aria-hidden="true" className="size-4 sm:hidden" strokeWidth={2.25} />
        {libelleBouton}
      </button>
    </div>
  );
}
