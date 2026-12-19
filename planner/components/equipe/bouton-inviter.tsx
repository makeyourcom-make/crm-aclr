"use client";

import { UserPlus } from "lucide-react";
import { useState } from "react";

import { DialogueMembre, type MarqueAChoisir } from "@planner/components/equipe/dialogue-membre";
import { Button } from "@planner/components/ui/button";

/** Action principale de la page « Équipe » : ouvre la fenêtre d'invitation. */
export function BoutonInviter({ marques }: { marques: MarqueAChoisir[] }) {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="hero"
        size="lg"
        className="w-full sm:w-auto"
        onClick={() => setOuvert(true)}
      >
        <UserPlus aria-hidden="true" />
        Inviter un membre
      </Button>
      {/* Montée à l'ouverture : chaque invitation repart d'un formulaire vide. */}
      {ouvert && <DialogueMembre ouvert onFermer={() => setOuvert(false)} marques={marques} />}
    </>
  );
}
