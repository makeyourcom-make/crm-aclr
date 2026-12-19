"use client";

/**
 * Détail d'un jour : toutes ses publications, en cartes complètes. S'ouvre
 * depuis le numéro du jour ou « +N autres » dans la vue du mois.
 */
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { buttonVariants } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { pluriel } from "@planner/lib/format";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

import { estDeplacable, estJourPasse, formaterJour, hrefNouvellePublication } from "./calcul";
import { CarteCalendrier } from "./carte-calendrier";

interface PropsDialogueJour {
  /** Jour ouvert ; null = fenêtre fermée. */
  jour: string | null;
  publications: readonly PublicationVue[];
  aujourdhui: string;
  marque: string | null;
  avecMarque: boolean;
  avecVille: boolean;
  onChangerDate(publication: PublicationVue): void;
  onFermer(): void;
}

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

export function DialogueJour({
  jour,
  publications,
  aujourdhui,
  marque,
  avecMarque,
  avecVille,
  onChangerDate,
  onFermer,
}: PropsDialogueJour) {
  // Le dernier jour reste affiché pendant que la fenêtre se referme.
  const [affiche, setAffiche] = useState({ jour, publications });
  if (jour && (jour !== affiche.jour || publications !== affiche.publications)) {
    setAffiche({ jour, publications });
  }
  const leJour = affiche.jour;

  return (
    <Dialog
      open={jour !== null}
      onOpenChange={(ouvert) => {
        if (!ouvert) onFermer();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        {leJour && (
          <>
            <DialogHeader className="pr-8">
              <DialogTitle className="font-display text-lg leading-tight font-extrabold">
                {majuscule(formaterJour(leJour, "EEEE d MMMM yyyy"))}
              </DialogTitle>
              <DialogDescription>
                {affiche.publications.length === 0
                  ? "Rien de prévu ce jour-là."
                  : pluriel(affiche.publications.length, "publication")}
              </DialogDescription>
            </DialogHeader>

            <ul className="flex flex-col gap-2">
              {affiche.publications.map((publication) => (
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

            {!estJourPasse(leJour, aujourdhui) && (
              <DialogFooter>
                <Link
                  href={hrefNouvellePublication({ date: leJour, marque })}
                  className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
                >
                  <Plus aria-hidden="true" />
                  Nouvelle publication ce jour-là
                </Link>
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
