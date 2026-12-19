"use client";

/**
 * « Changer la date » : la même chose que glisser une carte, pour le doigt et
 * pour qui préfère saisir. Une erreur du serveur (heure passée, publication
 * déjà partie) reste affichée dans la fenêtre.
 */
import { TriangleAlert } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

import { daterPublication, replanifierPublication } from "@/app/(app)/planner/calendrier/actions";
import { ChampDateHeure } from "@planner/components/commun/champ-date-heure";
import { Encart } from "@planner/components/commun/encart";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { nomPublication } from "@planner/lib/publications/nom";
import type { PublicationVue } from "@planner/lib/publications/vues";

import { formaterJour, heureLocaleDe } from "./calcul";

interface PropsDialogue {
  /** Publication à dater ; null = fenêtre fermée. */
  publication: PublicationVue | null;
  aujourdhui: string;
  onFermer(): void;
}

/** « jeudi 3 décembre à 10:00 » */
export function quandEnClair(heureLocale: string): string {
  return `${formaterJour(heureLocale.slice(0, 10), "EEEE d MMMM")} à ${heureLocale.slice(11, 16)}`;
}

function Formulaire({
  publication,
  aujourdhui,
  onFermer,
}: {
  publication: PublicationVue;
  aujourdhui: string;
  onFermer(): void;
}) {
  const actuelle = heureLocaleDe(publication);
  const [valeur, setValeur] = useState<string | null>(actuelle);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const inchangee = valeur !== null && valeur === actuelle;

  function enregistrer(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!valeur) {
      setErreur("Choisis une date et une heure.");
      return;
    }
    if (inchangee) {
      onFermer();
      return;
    }
    setErreur(null);
    demarrer(async () => {
      const saisie = { id: publication.id, heureLocale: valeur };
      const resultat = publication.dateProgrammee
        ? await replanifierPublication(saisie)
        : await daterPublication(saisie);
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      toast.success(`Nouvelle date : ${quandEnClair(resultat.heureLocale ?? valeur)}.`);
      onFermer();
    });
  }

  return (
    <form onSubmit={enregistrer} className="grid gap-4" noValidate>
      <DialogHeader className="pr-8">
        <DialogTitle className="font-display text-lg leading-tight font-extrabold">
          {actuelle ? "Changer la date" : "Choisir une date"}
        </DialogTitle>
        <DialogDescription className="line-clamp-2 break-words">
          <span className="font-bold text-foreground">{publication.marque.nom}</span>
          {" · "}
          {nomPublication(publication, 90)}
        </DialogDescription>
      </DialogHeader>

      <ChampDateHeure
        valeur={valeur}
        onChange={(suivante) => {
          setValeur(suivante);
          setErreur(null);
        }}
        fuseau={publication.fuseau}
        libelle="Nouvelle date et heure"
        min={`${aujourdhui}T00:00`}
        requis
        disabled={enCours}
        aide={
          actuelle && publication.statut === "PROGRAMME"
            ? "La validation du client n'est pas remise en cause."
            : undefined
        }
      />

      {erreur && (
        <Encart teinte="rouge" icone={TriangleAlert} alerte>
          {erreur}
        </Encart>
      )}

      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" size="lg" disabled={enCours} />}>
          Annuler
        </DialogClose>
        <Button type="submit" size="lg" disabled={enCours || !valeur}>
          {enCours ? "Enregistrement…" : "Enregistrer la date"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function DialogueDate({ publication, aujourdhui, onFermer }: PropsDialogue) {
  // La dernière publication reste affichée pendant que la fenêtre se referme.
  const [affichee, setAffichee] = useState(publication);
  if (publication && publication !== affichee) setAffichee(publication);

  return (
    <Dialog
      open={publication !== null}
      onOpenChange={(ouvert) => {
        if (!ouvert) onFermer();
      }}
    >
      <DialogContent className="sm:max-w-md">
        {affichee && (
          <Formulaire
            key={affichee.id}
            publication={affichee}
            aujourdhui={aujourdhui}
            onFermer={onFermer}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
