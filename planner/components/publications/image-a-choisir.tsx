"use client";

/**
 * Une image de la médiathèque à choisir dans les réglages d'un canal
 * (couverture d'une vidéo Facebook, miniature YouTube).
 */
import { ImageIcon, X } from "lucide-react";
import { useState } from "react";

import { SelecteurMedias } from "@planner/components/commun/selecteur-medias";
import {
  CLASSE_AIDE,
  CLASSE_LIBELLE,
} from "@planner/components/commun/styles-formulaire";
import type { MediaVue } from "@planner/lib/publications/vues";

export interface ImageChoisieVue {
  mediaId: string;
  nom?: string;
}

export function ImageAChoisir({
  libelle,
  aide,
  image,
  marqueId,
  onChange,
}: {
  libelle: string;
  aide: string;
  image: ImageChoisieVue | undefined;
  marqueId: string | null;
  onChange(image: ImageChoisieVue | undefined): void;
}) {
  const [choix, setChoix] = useState<MediaVue[]>([]);
  return (
    <div className="min-w-0 space-y-2">
      <div>
        <p className={CLASSE_LIBELLE}>{libelle}</p>
        <p className={CLASSE_AIDE}>{aide}</p>
      </div>
      {image && choix.length === 0 ? (
        <p className="flex min-w-0 items-center gap-2 rounded-[10px] border border-border bg-card px-3 py-2 text-[13px] font-semibold">
          <ImageIcon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          <span className="min-w-0 flex-1 truncate">
            {image.nom ?? "Image de la médiathèque"}
          </span>
          <button
            type="button"
            onClick={() => onChange(undefined)}
            aria-label={`Retirer l'image : ${libelle}`}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground outline-none hover:bg-alert-50 hover:text-alert-700 focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </p>
      ) : (
        marqueId && (
          <SelecteurMedias
            marqueId={marqueId}
            valeur={choix}
            max={1}
            types={["IMAGE"]}
            onChange={(nouveau) => {
              setChoix(nouveau);
              onChange(
                nouveau[0]
                  ? { mediaId: nouveau[0].id, nom: nouveau[0].nom }
                  : undefined,
              );
            }}
          />
        )
      )}
    </div>
  );
}
