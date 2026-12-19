"use client";

/**
 * Choix du client affiché dans le calendrier : « Tous les clients » ou un
 * seul. Liste avec recherche, avatar et couleur de chaque client.
 *
 *   <SelecteurClient marques={marques} valeur={id} onChange={choisir} />   bouton + fenêtre
 *   <ListeClients … />                                                    la liste seule (panneau des filtres)
 */
import { Check, ChevronDown, Search, Users } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { CLASSE_CHAMP_PETIT } from "@planner/components/commun/styles-formulaire";
import { Popover, PopoverContent, PopoverTrigger } from "@planner/components/ui/popover";
import { cn } from "@planner/lib/utils";

export interface MarqueCalendrier {
  id: string;
  nom: string;
  couleur: string;
  logoUrl: string | null;
  fuseau: string;
}

/** Minuscules sans accents, pour chercher « hotel » et trouver « Hôtel ». */
function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

interface PropsListe {
  marques: readonly MarqueCalendrier[];
  /** Identifiant du client affiché ; null = tous. */
  valeur: string | null;
  onChange(marqueId: string | null): void;
  className?: string;
}

const LIGNE =
  "flex min-h-10 w-full min-w-0 items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left text-[13px] font-bold text-foreground outline-none transition-colors hover:bg-navy-50 focus-visible:bg-navy-50 focus-visible:ring-2 focus-visible:ring-navy-700";

export function ListeClients({ marques, valeur, onChange, className }: PropsListe) {
  const id = useId();
  const [recherche, setRecherche] = useState("");
  const trouvees = useMemo(() => {
    const cle = normaliser(recherche);
    return cle ? marques.filter((m) => normaliser(m.nom).includes(cle)) : marques;
  }, [marques, recherche]);

  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <div className="relative">
        <label htmlFor={`${id}-recherche`} className="sr-only">
          Chercher un client
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          id={`${id}-recherche`}
          type="search"
          value={recherche}
          placeholder="Chercher un client"
          autoComplete="off"
          onChange={(e) => setRecherche(e.target.value)}
          onKeyDown={(e) => {
            // Entrée choisit le premier client trouvé.
            if (e.key === "Enter" && recherche.trim() && trouvees.length > 0) {
              e.preventDefault();
              onChange(trouvees[0].id);
            }
          }}
          className={cn(CLASSE_CHAMP_PETIT, "h-10 pl-8")}
        />
      </div>

      <ul aria-label="Clients" className="flex max-h-64 min-w-0 flex-col gap-0.5 overflow-y-auto">
        {!recherche.trim() && (
          <li>
            <button
              type="button"
              aria-pressed={valeur === null}
              onClick={() => onChange(null)}
              className={LIGNE}
            >
              <span
                aria-hidden="true"
                className="flex size-7 shrink-0 items-center justify-center rounded-[9px] bg-navy-100 text-navy-700"
              >
                <Users className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate">Tous les clients</span>
              {valeur === null && <Check aria-hidden="true" className="size-4 shrink-0 text-navy-700" />}
            </button>
          </li>
        )}
        {trouvees.map((marque) => (
          <li key={marque.id}>
            <button
              type="button"
              aria-pressed={valeur === marque.id}
              onClick={() => onChange(marque.id)}
              className={LIGNE}
            >
              <AvatarMarque marque={marque} taille={28} />
              <span className="min-w-0 flex-1 truncate">{marque.nom}</span>
              {valeur === marque.id && (
                <Check aria-hidden="true" className="size-4 shrink-0 text-navy-700" />
              )}
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className="px-2 text-xs font-semibold text-muted-foreground empty:hidden">
        {trouvees.length === 0 ? "Aucun client ne porte ce nom." : ""}
      </p>
    </div>
  );
}

export function SelecteurClient({ marques, valeur, onChange, className }: PropsListe) {
  const [ouvert, setOuvert] = useState(false);
  const choisie = marques.find((m) => m.id === valeur) ?? null;

  return (
    <Popover open={ouvert} onOpenChange={setOuvert}>
      <PopoverTrigger
        aria-label={choisie ? `Client affiché : ${choisie.nom}. Changer` : "Client affiché : tous les clients. Changer"}
        className={cn(
          "inline-flex h-9 max-w-full min-w-0 items-center gap-2 rounded-[12px] border border-border-strong bg-card pr-2.5 pl-1.5 text-[13px] font-bold text-foreground transition-colors outline-none hover:bg-navy-50 focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100 aria-expanded:bg-navy-50",
          className,
        )}
      >
        {choisie ? (
          <AvatarMarque marque={choisie} taille={24} />
        ) : (
          <span
            aria-hidden="true"
            className="flex size-6 shrink-0 items-center justify-center rounded-[8px] bg-navy-100 text-navy-700"
          >
            <Users className="size-3.5" />
          </span>
        )}
        <span className="min-w-0 truncate">{choisie ? choisie.nom : "Tous les clients"}</span>
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2.5">
        <ListeClients
          marques={marques}
          valeur={valeur}
          onChange={(marqueId) => {
            setOuvert(false);
            onChange(marqueId);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
