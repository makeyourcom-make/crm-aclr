"use client";

/**
 * Enregistrer la nouvelle date d'une publication déplacée dans un calendrier :
 * la carte bouge tout de suite, le serveur confirme ensuite (ou refuse, et la
 * carte revient à sa place avec un message). « Annuler » revient en arrière.
 */
import { useTransition } from "react";
import { toast } from "sonner";

import { daterPublication, replanifierPublication } from "@/app/(app)/planner/calendrier/actions";
import { nomPublication } from "@planner/lib/publications/nom";
import type { PublicationVue } from "@planner/lib/publications/vues";

import { avecNouvelleHeure, heureLocaleDe } from "./calcul";
import { quandEnClair } from "./dialogue-date";

export interface Deplacement {
  id: string;
  heureLocale: string;
}

/** `afficher` pose la carte à sa nouvelle place avant la réponse (`useOptimistic`). */
export function useChangerHeure(afficher: (deplacement: Deplacement) => void) {
  const [enCours, demarrer] = useTransition();

  function changerHeure(publication: PublicationVue, heureLocale: string, annulable: boolean) {
    const avant = heureLocaleDe(publication);
    const nom = nomPublication(publication, 40);
    demarrer(async () => {
      const saisie = { id: publication.id, heureLocale };
      afficher(saisie);
      const resultat = publication.dateProgrammee
        ? await replanifierPublication(saisie)
        : await daterPublication(saisie);
      if (!resultat.ok) {
        // La carte revient d'elle-même à sa place : l'affichage immédiat est abandonné.
        toast.error(resultat.erreur);
        return;
      }
      const retenue = resultat.heureLocale ?? heureLocale;
      toast.success(`« ${nom} » : ${quandEnClair(retenue)}.`, {
        action:
          annulable && avant
            ? {
                label: "Annuler",
                onClick: () => changerHeure(avecNouvelleHeure(publication, retenue), avant, false),
              }
            : undefined,
      });
    });
  }

  return { enCours, changerHeure };
}
