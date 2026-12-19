"use client";

/**
 * Fenêtre de confirmation d'un geste sensible (archiver, supprimer, révoquer,
 * retirer). Elle dit ce qui sera perdu, garde le bouton occupé pendant la
 * requête et affiche l'erreur sans se fermer.
 *
 *   <DialogueConfirmation ouvert={ouvert} onOuvertChange={setOuvert}
 *     titre="Révoquer ce lien ?" libelleConfirmer="Révoquer le lien" destructif
 *     onConfirmer={async () => (await revoquerLien({ … })).ok ? null : "message"}>
 *     Le lien cessera de fonctionner tout de suite.
 *   </DialogueConfirmation>
 */
import { Loader2 } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";

import { Encart } from "@planner/components/commun/encart";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";

interface DialogueConfirmationProps {
  ouvert: boolean;
  onOuvertChange(ouvert: boolean): void;
  titre: string;
  /** Ce qui va se passer et ce qui sera perdu. */
  children: ReactNode;
  libelleConfirmer: string;
  /** Libellé du bouton pendant la requête. */
  libelleEnCours?: string;
  destructif?: boolean;
  /** Renvoie un message d'erreur à afficher, ou null si tout s'est bien passé. */
  onConfirmer(): Promise<string | null>;
}

export function DialogueConfirmation({
  ouvert,
  onOuvertChange,
  titre,
  children,
  libelleConfirmer,
  libelleEnCours = "Un instant…",
  destructif = false,
  onConfirmer,
}: DialogueConfirmationProps) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function changer(prochain: boolean) {
    if (enCours) return;
    if (prochain) setErreur(null);
    onOuvertChange(prochain);
  }

  function confirmer() {
    setErreur(null);
    demarrer(async () => {
      const message = await onConfirmer();
      if (message) setErreur(message);
      else onOuvertChange(false);
    });
  }

  return (
    <Dialog open={ouvert} onOpenChange={changer}>
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="font-display text-lg leading-snug font-extrabold">{titre}</DialogTitle>
          <DialogDescription render={<div />} className="space-y-2 leading-relaxed">
            {children}
          </DialogDescription>
        </DialogHeader>
        {erreur && (
          <Encart teinte="rouge" alerte>
            {erreur}
          </Encart>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={enCours}
            onClick={() => changer(false)}
          >
            Annuler
          </Button>
          <Button
            type="button"
            variant={destructif ? "destructive" : "default"}
            size="lg"
            disabled={enCours}
            onClick={confirmer}
          >
            {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
            {enCours ? libelleEnCours : libelleConfirmer}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
