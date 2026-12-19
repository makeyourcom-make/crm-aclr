"use client";

/**
 * Sélecteur d'entreprise en tête de l'espace client, quand une même personne a
 * accès à plusieurs marques (un contact invité sur deux clients, par exemple).
 * Le nom de l'entreprise devient un bouton : on déroule la liste, on clique,
 * on bascule — une seule connexion, pas besoin de repasser par l'accueil.
 * Chaque entreprise montre son nombre de publications à valider.
 */
import { Check, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { Popover, PopoverContent, PopoverTrigger } from "@planner/components/ui/popover";
import { cn } from "@planner/lib/utils";

export interface MarqueEspace {
  id: string;
  nom: string;
  logoUrl: string | null;
  couleur: string;
  /** Publications en attente de validation pour cette entreprise. */
  nbAValider: number;
}

export function SelecteurMarqueEspace({
  marques,
  actuelId,
  sousTitre,
  base = "/planner/espace",
}: {
  marques: readonly MarqueEspace[];
  actuelId: string;
  /** Ligne discrète sous le nom (« Vos publications, préparées par … »). */
  sousTitre?: string;
  base?: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const actuelle = marques.find((m) => m.id === actuelId);
  if (!actuelle) return null;

  return (
    <div className="flex min-w-0 items-center gap-3.5">
      <AvatarMarque marque={actuelle} taille={46} />
      <div className="min-w-0">
        <Popover open={ouvert} onOpenChange={setOuvert}>
          <PopoverTrigger
            aria-label={`Entreprise affichée : ${actuelle.nom}. Changer d'entreprise`}
            className="group inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-[10px] outline-none focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            <span className="truncate font-display text-2xl leading-tight font-extrabold tracking-[-0.02em] text-foreground sm:text-[28px]">
              {actuelle.nom}
            </span>
            <ChevronDown
              aria-hidden="true"
              className="size-5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
            />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 p-2.5">
            <p className="px-2 pb-1.5 text-xs font-bold text-muted-foreground">Vos entreprises</p>
            <ul aria-label="Vos entreprises" className="flex max-h-80 min-w-0 flex-col gap-0.5 overflow-y-auto">
              {marques.map((marque) => {
                const courant = marque.id === actuelId;
                return (
                  <li key={marque.id}>
                    <Link
                      href={`${base}/${marque.id}`}
                      aria-current={courant ? "page" : undefined}
                      onClick={() => setOuvert(false)}
                      className={cn(
                        "flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left text-[13px] font-bold text-foreground outline-none transition-colors hover:bg-navy-50 focus-visible:bg-navy-50",
                        courant && "bg-navy-50",
                      )}
                    >
                      <AvatarMarque marque={marque} taille={28} />
                      <span className="min-w-0 flex-1 truncate">{marque.nom}</span>
                      {marque.nbAValider > 0 && (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-info-50 px-1.5 text-[11px] font-extrabold text-info-700 tabular-nums">
                          {marque.nbAValider}
                          <span className="sr-only"> à valider</span>
                        </span>
                      )}
                      {courant && <Check aria-hidden="true" className="size-4 shrink-0 text-navy-700" />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </PopoverContent>
        </Popover>
        {sousTitre && <p className="mt-0.5 text-sm font-medium text-muted-foreground">{sousTitre}</p>}
      </div>
    </div>
  );
}
