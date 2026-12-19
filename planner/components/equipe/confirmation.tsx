"use client";

import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { Encart } from "@planner/components/commun/encart";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";

/**
 * Demande de confirmation avant un geste qui retire quelque chose à
 * quelqu'un : dit ce qui va se passer, et propose toujours d'annuler.
 */
export function Confirmation({
  ouvert,
  onFermer,
  onConfirmer,
  titre,
  children,
  libelleConfirmer,
  libelleEnCours,
  enCours,
  erreur,
}: {
  ouvert: boolean;
  onFermer(): void;
  onConfirmer(): void;
  titre: string;
  /** Ce qui sera perdu, ce qui reste, comment revenir en arrière. */
  children: ReactNode;
  libelleConfirmer: string;
  libelleEnCours: string;
  enCours: boolean;
  erreur?: string | null;
}) {
  return (
    <Dialog
      open={ouvert}
      onOpenChange={(etat) => {
        if (!etat && !enCours) onFermer();
      }}
    >
      <DialogContent className="gap-5 rounded-[20px] p-5 sm:max-w-md sm:p-6">
        <DialogHeader className="gap-2.5 pr-8">
          <DialogTitle className="font-display text-xl leading-tight font-extrabold tracking-[-0.02em]">
            {titre}
          </DialogTitle>
          <DialogDescription render={<div />} className="space-y-2 leading-relaxed">
            {children}
          </DialogDescription>
        </DialogHeader>

        {erreur && (
          <Encart teinte="rouge" alerte>
            {erreur}
          </Encart>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" size="lg" onClick={onFermer} disabled={enCours}>
            Annuler
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="lg"
            onClick={onConfirmer}
            disabled={enCours}
          >
            {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
            {enCours ? libelleEnCours : libelleConfirmer}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
