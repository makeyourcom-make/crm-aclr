/**
 * Avatar rond à initiales (gabarit du CRM).
 *
 * Décoratif par défaut (le nom est affiché à côté). Passe `libelle` pour en
 * faire une image nommée. Utilisable côté serveur.
 */
import type { Role } from "@myc/planner-prisma";

import type { Teinte } from "@planner/components/commun/teintes";
import { initiales } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

const COULEURS: Record<Teinte, string> = {
  coral: "bg-coral-400 text-navy-700",
  navy: "bg-navy-100 text-navy-700",
  or: "bg-gold-500 text-navy-700",
  vert: "bg-win-50 text-win-700",
  bleu: "bg-info-50 text-info-700",
  violet: "bg-lvl-50 text-lvl-700",
  turquoise: "bg-mail-50 text-mail-700",
  rouge: "bg-alert-50 text-alert-700",
};

export interface AvatarInitialesProps {
  nom: string;
  teinte?: Teinte;
  /** Diamètre en pixels. */
  taille?: number;
  /** Nom accessible (sinon l'avatar est masqué aux lecteurs d'écran). */
  libelle?: string;
  className?: string;
}

export function AvatarInitiales({
  nom,
  teinte = "coral",
  taille = 40,
  libelle,
  className,
}: AvatarInitialesProps) {
  return (
    <span
      role={libelle ? "img" : undefined}
      aria-label={libelle}
      aria-hidden={libelle ? undefined : true}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full leading-none font-extrabold select-none",
        COULEURS[teinte] ?? COULEURS.coral,
        className,
      )}
      style={{
        width: taille,
        height: taille,
        fontSize: Math.max(10, Math.round(taille * 0.35)),
      }}
    >
      {initiales(nom)}
    </span>
  );
}

/** Teinte d'avatar par rôle : administrateur navy, collaborateur coral, client bleu. */
export function teintePourRole(role: Role): Teinte {
  if (role === "ADMIN") return "navy";
  if (role === "CLIENT") return "bleu";
  return "coral";
}
