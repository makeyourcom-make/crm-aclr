"use client";

import { CircleCheck, Loader2, Play, TriangleAlert } from "lucide-react";
import { useActionState } from "react";

import { Encart } from "@planner/components/commun/encart";
import { Button } from "@planner/components/ui/button";

import { lancerMoteur, type EtatLancementMoteur } from "./actions";

const ETAT_INITIAL: EtatLancementMoteur = null;

/**
 * Bouton « Lancer le moteur maintenant » : fait tourner le moteur une fois,
 * tout de suite, et raconte le résultat en phrases.
 */
export function BoutonMoteur({ note }: { note: string }) {
  const [etat, action, enCours] = useActionState(lancerMoteur, ETAT_INITIAL);

  return (
    <div className="flex flex-col gap-3">
      <form action={action} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <Button type="submit" size="lg" disabled={enCours} className="w-full sm:w-auto">
          {enCours ? (
            <>
              <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
              Le moteur tourne…
            </>
          ) : (
            <>
              <Play aria-hidden="true" />
              Lancer le moteur maintenant
            </>
          )}
        </Button>
        <p className="text-xs leading-relaxed font-medium text-muted-foreground">{note}</p>
      </form>

      <div aria-live="polite">
        {!enCours && etat?.ok === true && (
          <Encart
            teinte={etat.avecEchecs ? "or" : "vert"}
            icone={etat.avecEchecs ? TriangleAlert : CircleCheck}
          >
            <p>{etat.phrase}</p>
          </Encart>
        )}
        {!enCours && etat?.ok === false && (
          <Encart teinte="rouge" icone={TriangleAlert} titre="Le moteur n'a pas tourné">
            <p>{etat.erreur}</p>
          </Encart>
        )}
      </div>
    </div>
  );
}
