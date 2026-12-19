/**
 * Avatar d'un client (marque) : son logo s'il en a un, sinon ses initiales sur
 * sa couleur de calendrier, avec un texte toujours lisible.
 *
 *   <AvatarMarque marque={publication.marque} />
 *   <AvatarMarque marque={marque} taille={48} forme="rond" libelle={marque.nom} />
 *
 * Décoratif par défaut (le nom est affiché à côté) ; passe `libelle` pour en
 * faire une image nommée. Utilisable côté serveur.
 */
import Image from "next/image";

import { couleurSure, texteLisibleSur } from "@planner/lib/couleurs";
import { initiales } from "@planner/lib/format";
import { sansOptimisation } from "@planner/lib/images";
import { cn } from "@planner/lib/utils";

export interface AvatarMarqueProps {
  marque: { nom: string; couleur: string; logoUrl?: string | null };
  /** Côté en pixels. */
  taille?: number;
  forme?: "carre" | "rond";
  /** Nom accessible (sinon l'avatar est masqué aux lecteurs d'écran). */
  libelle?: string;
  className?: string;
}

export function AvatarMarque({
  marque,
  taille = 36,
  forme = "carre",
  libelle,
  className,
}: AvatarMarqueProps) {
  const fond = couleurSure(marque.couleur);
  const rayon = forme === "rond" ? "9999px" : `${Math.max(6, Math.round(taille * 0.3))}px`;
  const commun = {
    role: libelle ? ("img" as const) : undefined,
    "aria-label": libelle,
    "aria-hidden": libelle ? undefined : (true as const),
  };

  if (marque.logoUrl) {
    return (
      <span
        {...commun}
        className={cn(
          "relative inline-flex shrink-0 overflow-hidden border border-border bg-card",
          className,
        )}
        style={{ width: taille, height: taille, borderRadius: rayon }}
      >
        <Image
          src={marque.logoUrl}
          alt=""
          width={taille}
          height={taille}
          unoptimized={sansOptimisation(marque.logoUrl)}
          className="size-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      {...commun}
      className={cn(
        // Liseré discret : une couleur très claire reste visible sur fond blanc.
        "inline-flex shrink-0 items-center justify-center leading-none font-extrabold ring-1 ring-navy-700/10 select-none ring-inset",
        className,
      )}
      style={{
        width: taille,
        height: taille,
        borderRadius: rayon,
        backgroundColor: fond,
        color: texteLisibleSur(fond),
        fontSize: Math.max(10, Math.round(taille * 0.36)),
      }}
    >
      {initiales(marque.nom)}
    </span>
  );
}
