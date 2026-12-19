"use client";

/**
 * Synchroniser un compte Instagram ou une page Facebook : deux chemins au choix.
 *
 *  - la connexion officielle de Meta (écran d'accord, publie même ordinateur éteint) ;
 *  - une fenêtre de navigateur où la personne se connecte elle-même avec les
 *    identifiants du compte (demande du propriétaire, 8 décembre 2026).
 *
 * Le Planner ne saisit jamais d'identifiant : dans les deux cas, c'est la
 * personne qui se connecte.
 */
import { AppWindow, ChevronRight, Link2 } from "lucide-react";

import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import type { CanalFiche } from "@planner/lib/marques/vues";

interface DialogueChoixVoieProps {
  canal: CanalFiche;
  /** Adresse de départ vers l'écran d'accord de Meta, avec retour sur la fiche. */
  adresseMeta: string;
  onFenetre(): void;
  onFermer(): void;
}

const CLASSE_CHOIX =
  "flex w-full items-start gap-3 rounded-[12px] border border-border px-3.5 py-3 text-left outline-none transition-colors hover:border-navy-700 hover:bg-navy-50/60 focus-visible:border-navy-700 focus-visible:ring-2 focus-visible:ring-navy-700/30";

export function DialogueChoixVoie({ canal, adresseMeta, onFenetre, onFermer }: DialogueChoixVoieProps) {
  const nomReseau = LIBELLES_RESEAU[canal.reseau];
  const instagram = canal.reseau === "INSTAGRAM";

  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && onFermer()}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="font-display text-lg leading-snug font-extrabold">
            {`Synchroniser « ${canal.libelle} »`}
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            {`Deux façons de relier ce compte ${nomReseau}. Dans les deux cas, c'est toi qui te connectes : le Planner ne voit jamais le mot de passe.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <button type="button" className={CLASSE_CHOIX} onClick={onFenetre}>
            <AppWindow aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-info-700" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-foreground">
                Me connecter moi-même, dans une fenêtre
              </span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
                {instagram
                  ? "Une fenêtre s'ouvre sur ton ordinateur : tu y entres l'identifiant et le mot de passe du compte, une seule fois. Marche aussi pour un compte personnel. L'ordinateur doit être allumé à l'heure des publications."
                  : "Une fenêtre s'ouvre sur ton ordinateur : tu t'y connectes à Facebook avec un compte qui gère la page, une seule fois. L'ordinateur doit être allumé à l'heure des publications."}
              </span>
            </span>
            <ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          </button>

          {/* Un vrai lien : il quitte le Planner pour l'écran d'accord, puis revient sur cette fiche. */}
          <a href={adresseMeta} className={CLASSE_CHOIX}>
            <Link2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-info-700" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-foreground">Par la connexion officielle Meta</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
                {instagram
                  ? "Tu donnes ton accord sur l'écran de Meta. Le Planner publie ensuite tout seul, même ordinateur éteint. Le compte doit être professionnel et relié à une page Facebook que ton compte Facebook gère."
                  : "Tu donnes ton accord sur l'écran de Meta. Le Planner publie ensuite tout seul, même ordinateur éteint. Ton compte Facebook doit gérer la page."}
              </span>
            </span>
            <ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          </a>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="lg" onClick={onFermer}>
            Annuler
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
