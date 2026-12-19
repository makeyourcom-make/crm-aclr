/**
 * Logo Make Your Com (repris du CRM) et marque du produit « Planner ».
 *
 * Variantes de <Logo> :
 *   - "wordmark" : logo officiel transparent, `tone="dark"` sur fond navy
 *                  (blanc + coral), `tone="light"` sur fond clair ;
 *   - "full"     : wordmark horizontal sur fond navy ;
 *   - "mark"     : logo carré navy, pour les petits espaces.
 *
 * <LogoProduit> = logo de l'agence + nom du produit à côté.
 *
 * Les fichiers vivent dans /public/brand/. `size` = hauteur en pixels.
 */
import Image from "next/image";

import { NOM_AGENCE, NOM_PRODUIT } from "@planner/lib/constants";
import { cn } from "@planner/lib/utils";

const RATIO_WORDMARK = 707 / 266;
const RATIO_TRANSPARENT = 627 / 214; // wordmark-light / wordmark-on-dark

interface LogoProps {
  variant?: "mark" | "full" | "wordmark";
  /** Hauteur en pixels. */
  size?: number;
  className?: string;
  /** `dark` = posé sur un fond navy. */
  tone?: "light" | "dark";
}

export function Logo({ variant = "mark", size = 40, className, tone = "light" }: LogoProps) {
  if (variant === "wordmark") {
    const src = tone === "dark" ? "/brand/wordmark-on-dark.png" : "/brand/wordmark-light.png";
    const largeur = Math.round(size * RATIO_TRANSPARENT);
    return (
      <Image
        src={src}
        alt={NOM_AGENCE}
        width={largeur}
        height={size}
        className={cn("shrink-0", className)}
        // Largeur et hauteur fixées ensemble : pas de saut de mise en page.
        style={{ height: size, width: largeur }}
        priority
      />
    );
  }

  if (variant === "full") {
    const largeur = Math.round(size * RATIO_WORDMARK);
    return (
      <Image
        src="/brand/wordmark.png"
        alt={NOM_AGENCE}
        width={largeur}
        height={size}
        className={cn("shrink-0", className)}
        style={{ height: size, width: largeur }}
        priority
      />
    );
  }

  return (
    <Image
      src="/brand/logo-full.png"
      alt={NOM_AGENCE}
      width={size}
      height={size}
      className={cn("shrink-0", className)}
      priority
    />
  );
}

interface LogoProduitProps {
  /** Hauteur du logo en pixels. */
  size?: number;
  /** `dark` = posé sur un fond navy. */
  tone?: "light" | "dark";
  className?: string;
}

/** Logo de l'agence suivi du nom du produit : « Make Your Com | Planner ». */
export function LogoProduit({ size = 36, tone = "light", className }: LogoProduitProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Logo variant="wordmark" tone={tone} size={size} />
      <span
        aria-hidden="true"
        className={cn("h-5 w-px shrink-0", tone === "dark" ? "bg-white/20" : "bg-border-strong")}
      />
      <span
        className={cn(
          "font-display text-[17px] leading-none font-extrabold tracking-[-0.01em]",
          tone === "dark" ? "text-white" : "text-foreground",
        )}
      >
        {NOM_PRODUIT}
      </span>
    </span>
  );
}
