"use client";

/**
 * Choix du client d'une publication : un bouton qui ouvre la liste des
 * clients, avec un champ pour en chercher un par son nom.
 *
 * Au clavier : Entrée dans le champ choisit le premier résultat, les flèches
 * haut et bas parcourent la liste, Échap referme.
 */
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { useId, useRef, useState } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { CLASSE_CHAMP } from "@planner/components/commun/styles-formulaire";
import { Popover, PopoverContent, PopoverTrigger } from "@planner/components/ui/popover";
import type { MarqueResume } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

export interface ChoixClientProps {
  /** Identifiant du champ. */
  id: string;
  /** Identifiant de son libellé : le bouton s'annonce « libellé, client choisi ». */
  idLibelle: string;
  marques: readonly (MarqueResume & { groupe?: string | null })[];
  valeur: string | null;
  onChange(marqueId: string): void;
  disabled?: boolean;
  /** Message d'erreur : le champ est alors marqué invalide. */
  invalide?: boolean;
  decritPar?: string;
}

/** Sans accents ni majuscules, pour chercher « hotel » et trouver « Hôtel ». */
function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function ChoixClient({
  id,
  idLibelle,
  marques,
  valeur,
  onChange,
  disabled = false,
  invalide = false,
  decritPar,
}: ChoixClientProps) {
  const idListe = useId();
  const [ouvert, setOuvert] = useState(false);
  const [recherche, setRecherche] = useState("");
  const liste = useRef<HTMLUListElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const choisie = marques.find((m) => m.id === valeur) ?? null;

  const cherche = normaliser(recherche.trim());
  const resultats = cherche
    ? marques.filter((m) => normaliser(`${m.nom} ${m.groupe ?? ""}`).includes(cherche))
    : marques;

  function choisir(marqueId: string) {
    setOuvert(false);
    setRecherche("");
    if (marqueId !== valeur) onChange(marqueId);
  }

  /** Flèches haut et bas : d'une ligne à l'autre, et retour au champ depuis la première. */
  function deplacer(evenement: React.KeyboardEvent, depuis: number) {
    if (evenement.key !== "ArrowDown" && evenement.key !== "ArrowUp") return;
    evenement.preventDefault();
    const boutons = liste.current?.querySelectorAll<HTMLButtonElement>("button") ?? [];
    const cible = depuis + (evenement.key === "ArrowDown" ? 1 : -1);
    if (cible < 0) {
      champ.current?.focus();
    } else {
      boutons[Math.min(cible, boutons.length - 1)]?.focus();
    }
  }

  return (
    <Popover
      open={ouvert}
      onOpenChange={(ouvrir) => {
        setOuvert(ouvrir);
        if (!ouvrir) setRecherche("");
      }}
    >
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-invalid={invalide ? true : undefined}
        aria-describedby={decritPar}
        aria-labelledby={`${idLibelle} ${idListe}-valeur`}
        className={cn(
          CLASSE_CHAMP,
          "flex h-auto min-h-12 cursor-pointer items-center gap-2.5 py-1.5 text-left aria-expanded:border-navy-700",
        )}
      >
        {choisie ? (
          <>
            <AvatarMarque marque={choisie} taille={30} />
            <span id={`${idListe}-valeur`} className="min-w-0 flex-1 truncate font-bold">
              {choisie.nom}
            </span>
          </>
        ) : (
          <span
            id={`${idListe}-valeur`}
            className="min-w-0 flex-1 truncate font-normal text-muted-foreground"
          >
            Choisir un client…
          </span>
        )}
        {!disabled && (
          <ChevronsUpDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-[min(26rem,calc(100vw-2rem))] gap-2 p-2"
        initialFocus={champ}
      >
        <div className="relative">
          <label htmlFor={`${idListe}-recherche`} className="sr-only">
            Chercher un client
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={champ}
            id={`${idListe}-recherche`}
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            onKeyDown={(evenement) => {
              if (evenement.key === "Enter") {
                evenement.preventDefault();
                if (resultats[0]) choisir(resultats[0].id);
              } else {
                deplacer(evenement, -1);
              }
            }}
            placeholder="Chercher un client"
            autoComplete="off"
            aria-controls={`${idListe}-liste`}
            className={cn(CLASSE_CHAMP, "pl-9")}
          />
        </div>

        {resultats.length === 0 ? (
          <p className="px-2 py-3 text-[13px] text-muted-foreground" role="status">
            Aucun client ne correspond à « {recherche.trim()} ».
          </p>
        ) : (
          <ul
            ref={liste}
            id={`${idListe}-liste`}
            aria-label="Clients"
            className="max-h-72 space-y-0.5 overflow-y-auto"
          >
            {resultats.map((marque, index) => {
              const selectionnee = marque.id === valeur;
              return (
                <li key={marque.id}>
                  <button
                    type="button"
                    onClick={() => choisir(marque.id)}
                    onKeyDown={(evenement) => deplacer(evenement, index)}
                    aria-current={selectionnee ? "true" : undefined}
                    className={cn(
                      "flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left text-sm font-semibold text-foreground transition-colors outline-none hover:bg-navy-50 focus-visible:bg-navy-50 focus-visible:ring-2 focus-visible:ring-navy-700",
                      selectionnee && "bg-navy-50",
                    )}
                  >
                    <AvatarMarque marque={marque} taille={28} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{marque.nom}</span>
                      {marque.groupe && (
                        <span className="block truncate text-xs font-medium text-muted-foreground">
                          {marque.groupe}
                        </span>
                      )}
                    </span>
                    {selectionnee && (
                      <Check aria-hidden="true" className="size-4 shrink-0 text-navy-700" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
