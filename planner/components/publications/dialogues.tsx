"use client";

/**
 * Fenêtres de l'écran des publications : confirmation d'un geste, et
 * « Dupliquer » (même client ou un autre, date facultative).
 */
import { Copy, Loader2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { ChampDateHeure } from "@planner/components/commun/champ-date-heure";
import { CLASSE_AIDE, CLASSE_LIBELLE, CLASSE_LISTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import type { MarqueResume } from "@planner/lib/publications/vues";

// ───────────────────────── Confirmation ─────────────────────────

export interface DialogueConfirmationProps {
  ouvert: boolean;
  onFermer(): void;
  titre: string;
  /** Ce qui va se passer, et ce qui sera perdu. */
  children: ReactNode;
  libelleConfirmer: string;
  /** Libellé du bouton pendant la requête (« Suppression… »). */
  libelleEnCours: string;
  destructif?: boolean;
  enCours: boolean;
  onConfirmer(): void;
  /** Libellé du bouton qui referme sans rien faire. */
  libelleRetour?: string;
}

export function DialogueConfirmation({
  ouvert,
  onFermer,
  titre,
  children,
  libelleConfirmer,
  libelleEnCours,
  destructif = false,
  enCours,
  onConfirmer,
  libelleRetour = "Retour",
}: DialogueConfirmationProps) {
  return (
    <Dialog
      open={ouvert}
      onOpenChange={(ouvrir) => {
        if (!ouvrir && !enCours) onFermer();
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="font-display text-lg leading-tight font-extrabold">
            {titre}
          </DialogTitle>
          <DialogDescription render={<div />} className="space-y-2 leading-relaxed">
            {children}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" size="lg" onClick={onFermer} disabled={enCours}>
            {libelleRetour}
          </Button>
          <Button
            type="button"
            variant={destructif ? "destructive" : "default"}
            size="lg"
            onClick={onConfirmer}
            disabled={enCours}
          >
            {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
            {enCours ? libelleEnCours : libelleConfirmer}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Dupliquer ─────────────────────────

export interface DialogueDupliquerProps {
  ouvert: boolean;
  onFermer(): void;
  /** Client de la publication d'origine. */
  marqueOrigine: MarqueResume;
  /** Clients vers lesquels on peut copier (non archivés). */
  marques: readonly MarqueResume[];
  enCours: boolean;
  onDupliquer(choix: { marqueId: string; heureLocale: string | null }): void;
  /** Premier jour proposé dans le calendrier (« 2026-12-07T00:00 »). */
  min?: string;
}

export function DialogueDupliquer({
  ouvert,
  onFermer,
  marqueOrigine,
  marques,
  enCours,
  onDupliquer,
  min,
}: DialogueDupliquerProps) {
  const id = useId();
  const [marqueId, setMarqueId] = useState(marqueOrigine.id);
  const [heureLocale, setHeureLocale] = useState<string | null>(null);

  // Le client d'origine reste proposé même s'il est archivé (la copie sera alors refusée, avec la raison).
  const choix = marques.some((m) => m.id === marqueOrigine.id) ? marques : [marqueOrigine, ...marques];
  const destination = choix.find((m) => m.id === marqueId) ?? marqueOrigine;
  const autreClient = destination.id !== marqueOrigine.id;

  return (
    <Dialog
      open={ouvert}
      onOpenChange={(ouvrir) => {
        if (!ouvrir && !enCours) onFermer();
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={false}>
        <form
          className="grid gap-4"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            onDupliquer({ marqueId: destination.id, heureLocale });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-tight font-extrabold">
              Dupliquer la publication
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              La copie est un brouillon : tu pourras tout y modifier avant de la programmer.
            </DialogDescription>
          </DialogHeader>

          <div>
            <label htmlFor={`${id}-client`} className={CLASSE_LIBELLE}>
              Pour quel client ?
            </label>
            <select
              id={`${id}-client`}
              value={destination.id}
              onChange={(e) => {
                setMarqueId(e.target.value);
                // Le fuseau peut changer avec le client : la date est à rechoisir.
                setHeureLocale(null);
              }}
              disabled={enCours}
              className={CLASSE_LISTE}
            >
              {choix.map((marque) => (
                <option key={marque.id} value={marque.id}>
                  {marque.nom}
                  {marque.id === marqueOrigine.id ? " (le même client)" : ""}
                </option>
              ))}
            </select>
            {autreClient && (
              <p className={CLASSE_AIDE} role="status">
                Chez un autre client, les médias ne suivent pas, et seuls les réseaux qu&apos;il
                possède sont repris.
              </p>
            )}
          </div>

          <ChampDateHeure
            key={destination.id}
            valeur={heureLocale}
            onChange={setHeureLocale}
            fuseau={destination.fuseau}
            libelle="Nouvelle date (facultatif)"
            min={min}
            disabled={enCours}
            aide="Sans date, tu la choisiras dans le brouillon."
          />

          <DialogFooter>
            <Button type="button" variant="outline" size="lg" onClick={onFermer} disabled={enCours}>
              Retour
            </Button>
            <Button type="submit" size="lg" disabled={enCours}>
              {enCours ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              {enCours ? "Copie en cours…" : "Créer la copie"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
