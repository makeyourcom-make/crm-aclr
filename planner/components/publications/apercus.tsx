"use client";

/**
 * Aperçus d'une publication, un par canal choisi : des onglets pour passer de
 * l'un à l'autre, et la fiche neutre `ApercuReseau` dessous. Sert à l'éditeur
 * (saisie en cours) comme à la vue en lecture seule.
 */
import type { FormatCible, Reseau } from "@myc/planner-prisma";
import { Eye } from "lucide-react";
import { useState } from "react";

import { ApercuReseau } from "@planner/components/commun/apercu-reseau";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { localVersUtc, estHeureLocaleValide, formatDansFuseau, villeDuFuseau } from "@planner/lib/dates";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import type { MediaVue } from "@planner/lib/publications/vues";
import { texteEffectif, type OptionsCible } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export interface CanalApercu {
  canalId: string;
  reseau: Reseau;
  libelle: string;
  format: FormatCible;
  /** Texte propre au canal ; null = texte commun. */
  texte: string | null;
  titre: string | null;
  options: OptionsCible;
}

export interface ApercusProps {
  canaux: readonly CanalApercu[];
  /** Texte commun. */
  texte: string;
  medias: readonly MediaVue[];
  marque?: { nom: string; couleur: string; logoUrl?: string | null };
  /** Heure murale dans `fuseau`, ou null sans date. */
  heureLocale: string | null;
  fuseau: string;
  premierCommentaire?: string | null;
  className?: string;
}

/** « lun. 7 déc. 2026 · 09:00 », avec la ville si ce n'est pas le fuseau habituel. */
export function quandLisible(heureLocale: string | null, fuseau: string): string | null {
  if (!heureLocale || !estHeureLocaleValide(heureLocale)) return null;
  const date = formatDansFuseau(localVersUtc(heureLocale, fuseau), fuseau, "EEE d MMM yyyy · HH:mm");
  return fuseau === FUSEAU_PAR_DEFAUT ? date : `${date} (heure de ${villeDuFuseau(fuseau)})`;
}

export function Apercus({
  canaux,
  texte,
  medias,
  marque,
  heureLocale,
  fuseau,
  premierCommentaire,
  className,
}: ApercusProps) {
  const [choisi, setChoisi] = useState<string | null>(null);
  // Le canal affiché : celui qu'on a choisi s'il est toujours là, sinon le premier.
  const actif = canaux.find((c) => c.canalId === choisi) ?? canaux[0];

  if (!actif) {
    return (
      <div
        className={cn(
          "flex flex-col items-center gap-2 rounded-[16px] border border-dashed border-border-strong bg-card/70 px-5 py-8 text-center",
          className,
        )}
      >
        <Eye aria-hidden="true" className="size-6 text-subtle" strokeWidth={1.75} />
        <p className="text-sm font-bold text-foreground">Pas encore d&apos;aperçu</p>
        <p className="max-w-xs text-[13px] text-muted-foreground">
          Choisis un canal : tu verras ici ce qui partira, réseau par réseau.
        </p>
      </div>
    );
  }

  return (
    <div className={cn("min-w-0 space-y-3", className)}>
      {canaux.length > 1 && (
        <div
          role="tablist"
          aria-label="Aperçu par canal"
          className="flex min-w-0 flex-wrap gap-1.5"
        >
          {canaux.map((canal) => {
            const selectionne = canal.canalId === actif.canalId;
            return (
              <button
                key={canal.canalId}
                type="button"
                role="tab"
                aria-selected={selectionne}
                onClick={() => setChoisi(canal.canalId)}
                className={cn(
                  "inline-flex min-h-10 max-w-full min-w-0 items-center gap-1.5 rounded-[12px] border px-2.5 text-[13px] font-bold transition-colors outline-none focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100",
                  selectionne
                    ? "border-navy-700 bg-navy-50 text-foreground"
                    : "border-border-strong bg-card text-muted-foreground hover:bg-navy-50 hover:text-foreground",
                )}
              >
                <PastilleReseau reseau={canal.reseau} taille="sm" />
                <span className="min-w-0 truncate">{canal.libelle}</span>
              </button>
            );
          })}
        </div>
      )}

      <ApercuReseau
        reseau={actif.reseau}
        format={actif.format}
        compte={actif.libelle}
        texte={texteEffectif({ texte }, actif)}
        titre={actif.titre}
        medias={medias}
        options={actif.options}
        marque={marque}
        quand={quandLisible(heureLocale, fuseau)}
        premierCommentaire={premierCommentaire}
      />
    </div>
  );
}
