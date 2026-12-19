/**
 * Pastille d'un réseau : une icône générique sur la couleur de la charte du
 * réseau (lib/reseaux.ts). Aucun logo de marque n'est reproduit.
 *
 *   <PastilleReseau reseau="INSTAGRAM" />
 *   <PastilleReseau reseau="GBP" taille="lg" avecLibelle />
 *   <PastilleReseau reseau="LINKEDIN" avecLibelle libelle="Atelier Démo (page)" />
 *   <PastillesReseaux reseaux={publication.cibles.map((c) => c.reseau)} max={4} />
 *
 * La pastille seule est une image nommée (« Instagram ») ; avec libellé,
 * l'icône devient décorative. Utilisable côté serveur.
 */
import type { Reseau } from "@myc/planner-prisma";
import {
  BriefcaseBusiness,
  Camera,
  Globe,
  MapPin,
  Music2,
  SquarePlay,
  ThumbsUp,
  type LucideIcon,
} from "lucide-react";

import { LISTE_RESEAUX, RESEAUX, type IconeReseau } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

const ICONES: Record<IconeReseau, LucideIcon> = {
  ThumbsUp,
  Camera,
  BriefcaseBusiness,
  Music2,
  SquarePlay,
  MapPin,
  Globe,
};

export type TaillePastille = "xs" | "sm" | "md" | "lg";

const TAILLES: Record<TaillePastille, { pastille: string; icone: string; texte: string }> = {
  xs: { pastille: "size-4", icone: "size-2.5", texte: "text-[11px]" },
  sm: { pastille: "size-5", icone: "size-3", texte: "text-xs" },
  md: { pastille: "size-7", icone: "size-4", texte: "text-[13px]" },
  lg: { pastille: "size-9", icone: "size-5", texte: "text-sm" },
};

/** Icône Lucide d'un réseau (pour les écrans qui composent leur propre affichage). */
export function iconeReseau(reseau: Reseau): LucideIcon {
  return ICONES[RESEAUX[reseau].icone];
}

export interface PastilleReseauProps {
  reseau: Reseau;
  taille?: TaillePastille;
  /** Affiche le nom du réseau (ou `libelle`) à côté de la pastille. */
  avecLibelle?: boolean;
  /** Texte à afficher à la place du nom du réseau (libellé du canal). */
  libelle?: string;
  className?: string;
}

export function PastilleReseau({
  reseau,
  taille = "md",
  avecLibelle = false,
  libelle,
  className,
}: PastilleReseauProps) {
  const def = RESEAUX[reseau];
  const Icone = ICONES[def.icone];
  const t = TAILLES[taille];

  const pastille = (
    <span
      role={avecLibelle ? undefined : "img"}
      aria-label={avecLibelle ? undefined : def.libelle}
      aria-hidden={avecLibelle ? true : undefined}
      title={avecLibelle ? undefined : def.libelle}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full",
        t.pastille,
        !avecLibelle && className,
      )}
      style={{ backgroundColor: def.couleur, color: def.couleurTexte }}
    >
      <Icone aria-hidden="true" className={t.icone} strokeWidth={2.25} />
    </span>
  );

  if (!avecLibelle) return pastille;

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      {pastille}
      <span className={cn("min-w-0 truncate font-bold text-foreground", t.texte)}>
        {libelle ?? def.libelle}
        {/* Avec un libellé de canal, le réseau reste annoncé aux lecteurs d'écran. */}
        {libelle && libelle !== def.libelle && <span className="sr-only"> ({def.libelle})</span>}
      </span>
    </span>
  );
}

export interface PastillesReseauxProps {
  /** Réseaux visés ; les doublons sont réunis, l'ordre d'affichage est fixe. */
  reseaux: readonly Reseau[];
  taille?: TaillePastille;
  /** Nombre de pastilles montrées avant « +N ». */
  max?: number;
  className?: string;
}

/** Rangée serrée de pastilles (carte de publication, cellule de calendrier). */
export function PastillesReseaux({
  reseaux,
  taille = "sm",
  max = 5,
  className,
}: PastillesReseauxProps) {
  const uniques = LISTE_RESEAUX.filter((r) => reseaux.includes(r));
  if (uniques.length === 0) return null;
  const montrees = uniques.slice(0, max);
  const reste = uniques.length - montrees.length;
  const noms = uniques.map((r) => RESEAUX[r].libelle).join(", ");
  const t = TAILLES[taille];

  return (
    <span
      role="img"
      aria-label={noms}
      title={noms}
      className={cn("inline-flex shrink-0 items-center", className)}
    >
      {montrees.map((reseau, index) => {
        const def = RESEAUX[reseau];
        const Icone = ICONES[def.icone];
        return (
          <span
            key={reseau}
            aria-hidden="true"
            className={cn(
              "inline-flex shrink-0 items-center justify-center rounded-full ring-2 ring-card",
              t.pastille,
              index > 0 && "-ml-1",
            )}
            style={{ backgroundColor: def.couleur, color: def.couleurTexte }}
          >
            <Icone className={t.icone} strokeWidth={2.25} />
          </span>
        );
      })}
      {reste > 0 && (
        <span
          aria-hidden="true"
          className={cn("ml-1 font-bold text-muted-foreground tabular-nums", t.texte)}
        >
          +{reste}
        </span>
      )}
    </span>
  );
}
