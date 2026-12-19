"use client";

/**
 * Sélecteur de médias d'une publication.
 *
 * Il montre les médias choisis dans l'ordre de publication, permet de les
 * réordonner (glisser à la souris ou au doigt, ou au clavier : Espace pour
 * saisir, flèches pour déplacer, Espace pour poser) et d'en retirer un.
 * « Ajouter » ouvre la médiathèque du client : sélection multiple, filtres,
 * et envoi d'un nouveau fichier qui est sélectionné aussitôt.
 *
 *   const [medias, setMedias] = useState<MediaVue[]>(publication.medias);
 *   <SelecteurMedias marqueId={marque.id} valeur={medias} onChange={setMedias}
 *                    max={20} types={["IMAGE", "VIDEO"]} />
 *
 * Le composant parle au serveur par les actions de app/(app)/medias/actions.ts
 * et par /api/medias/televersement : rien à brancher côté éditeur.
 */
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { TypeMedia } from "@myc/planner-prisma";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";

import { MiniatureMedia } from "@planner/components/commun/miniature-media";
import { CLASSE_AIDE } from "@planner/components/commun/styles-formulaire";
import { ChoixMedias } from "@planner/components/medias/choix-medias";
import { Button } from "@planner/components/ui/button";
import { phraseFormats } from "@planner/lib/medias/regles";
import type { MediaVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

export interface SelecteurMediasProps {
  /** Client dont on parcourt la médiathèque. */
  marqueId: string;
  /** Médias choisis, dans l'ordre de publication. */
  valeur: MediaVue[];
  onChange(medias: MediaVue[]): void;
  /** Nombre maximal de médias. */
  max?: number;
  /** Types proposés ; tous par défaut. */
  types?: TypeMedia[];
}

const CONSIGNE_CLAVIER =
  "Pour changer l'ordre : appuie sur Espace pour saisir le média, déplace-le avec les flèches, puis appuie de nouveau sur Espace pour le poser. Échap annule.";

function MediaChoisi({
  media,
  rang,
  total,
  seul,
  surRetrait,
}: {
  media: MediaVue;
  rang: number;
  total: number;
  seul: boolean;
  surRetrait(): void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: media.id,
    disabled: seul,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("relative", isDragging && "z-10")}
    >
      <div
        {...attributes}
        {...listeners}
        aria-label={`${media.nom}, média ${rang} sur ${total}`}
        aria-roledescription={seul ? undefined : "média déplaçable"}
        title={media.nom}
        className={cn(
          "block touch-manipulation rounded-[12px] outline-none focus-visible:ring-4 focus-visible:ring-navy-100 focus-visible:ring-offset-2 focus-visible:ring-offset-card",
          !seul && (isDragging ? "cursor-grabbing" : "cursor-grab"),
          isDragging && "shadow-arena-lg",
        )}
      >
        <MiniatureMedia
          media={media}
          alt=""
          tailles="80px"
          className="pointer-events-none size-20 rounded-[12px] border border-border"
        />
        <span
          aria-hidden="true"
          className="absolute top-1 left-1 flex size-5 items-center justify-center rounded-full bg-navy-700/85 text-[10px] font-extrabold text-white tabular-nums"
        >
          {rang}
        </span>
      </div>
      {/* Hors de la zone qui se saisit : un appui sur la croix ne déplace rien.
          Zone d'appui de 40 px autour d'une pastille de 28 px. */}
      <button
        type="button"
        onClick={surRetrait}
        aria-label={`Retirer ${media.nom}`}
        title={`Retirer ${media.nom}`}
        className="group/retrait absolute -top-3.5 -right-3.5 flex size-10 items-center justify-center rounded-full outline-none"
      >
        <span
          className={cn(
            "flex size-7 items-center justify-center rounded-full border border-border-strong bg-card text-muted-foreground shadow-[0_1px_2px_rgba(14,25,54,0.14)] transition-colors",
            "group-hover/retrait:bg-alert-50 group-hover/retrait:text-alert-700 group-focus-visible/retrait:border-navy-700 group-focus-visible/retrait:ring-4 group-focus-visible/retrait:ring-navy-100",
          )}
        >
          <X aria-hidden="true" className="size-3.5" strokeWidth={2.5} />
        </span>
      </button>
    </li>
  );
}

export function SelecteurMedias({ marqueId, valeur, onChange, max, types }: SelecteurMediasProps) {
  const idGlisser = useId();
  const [ouvert, setOuvert] = useState(false);

  const capteurs = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Au doigt : appui maintenu, pour ne pas gêner le défilement de la page.
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const plein = max !== undefined && valeur.length >= max;
  const nom = (id: string | number) => valeur.find((m) => m.id === id)?.nom ?? "ce média";
  const place = (id: string | number) => valeur.findIndex((m) => m.id === id) + 1;

  const annonces: Announcements = {
    onDragStart: ({ active }) => `${nom(active.id)} saisi, en position ${place(active.id)} sur ${valeur.length}.`,
    onDragOver: ({ active, over }) =>
      over ? `${nom(active.id)} déplacé en position ${place(over.id)} sur ${valeur.length}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over ? `${nom(active.id)} posé en position ${place(over.id)} sur ${valeur.length}.` : `${nom(active.id)} posé.`,
    onDragCancel: ({ active }) => `Déplacement annulé : ${nom(active.id)} reprend sa place.`,
  };

  function surFinDeGlisser({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const depart = valeur.findIndex((m) => m.id === active.id);
    const arrivee = valeur.findIndex((m) => m.id === over.id);
    if (depart < 0 || arrivee < 0) return;
    onChange(arrayMove(valeur, depart, arrivee));
  }

  return (
    <div className="min-w-0">
      {valeur.length > 0 && (
        <DndContext
          id={idGlisser}
          sensors={capteurs}
          collisionDetection={closestCenter}
          onDragEnd={surFinDeGlisser}
          accessibility={{ announcements: annonces, screenReaderInstructions: { draggable: CONSIGNE_CLAVIER } }}
        >
          <SortableContext items={valeur.map((m) => m.id)} strategy={rectSortingStrategy}>
            <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-4 pt-3 pr-3" aria-label="Médias choisis, dans l'ordre de publication">
              {valeur.map((media, index) => (
                <MediaChoisi
                  key={media.id}
                  media={media}
                  rang={index + 1}
                  total={valeur.length}
                  seul={valeur.length < 2}
                  surRetrait={() => onChange(valeur.filter((m) => m.id !== media.id))}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" variant="outline" size="lg" disabled={plein} onClick={() => setOuvert(true)}>
          <Plus aria-hidden="true" />
          Ajouter
        </Button>
        <span className="text-xs font-bold text-muted-foreground tabular-nums">
          {max !== undefined
            ? `${valeur.length} / ${max} ${max > 1 ? "médias" : "média"}`
            : valeur.length > 0
              ? `${valeur.length} ${valeur.length > 1 ? "médias choisis" : "média choisi"}`
              : "Aucun média choisi"}
        </span>
      </div>
      <p className={CLASSE_AIDE}>
        {plein
          ? "Le nombre maximal de médias est atteint : retires-en un pour en ajouter un autre."
          : valeur.length > 1
            ? "Glisse les médias pour changer leur ordre de publication."
            : `Depuis la médiathèque du client ou depuis ton ordinateur : ${phraseFormats(types)}.`}
      </p>

      {ouvert && (
        <ChoixMedias
          marqueId={marqueId}
          dejaChoisis={valeur}
          max={max}
          types={types}
          surFermeture={() => setOuvert(false)}
          surValidation={(ajouts) => {
            const connus = new Set(valeur.map((m) => m.id));
            const nouveaux = ajouts.filter((m) => !connus.has(m.id));
            const suite = [...valeur, ...nouveaux];
            onChange(max !== undefined ? suite.slice(0, max) : suite);
            setOuvert(false);
          }}
        />
      )}
    </div>
  );
}
