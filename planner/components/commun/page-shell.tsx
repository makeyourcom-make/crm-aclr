/**
 * Conteneur de page MYC Arena (repris du CRM) : marges de 16 px sur téléphone,
 * 24 px sur tablette, 32 px sur ordinateur ; largeur maximale selon la page.
 * Utilisable côté serveur.
 */
import type { ReactNode } from "react";

import { cn } from "@planner/lib/utils";

const LARGEURS = {
  pleine: "",
  large: "mx-auto w-full max-w-6xl",
  moyenne: "mx-auto w-full max-w-5xl",
  formulaire: "mx-auto w-full max-w-4xl",
  etroite: "mx-auto w-full max-w-3xl",
  serree: "mx-auto w-full max-w-2xl",
} as const;

export type LargeurPage = keyof typeof LARGEURS;

export function PageShell({
  largeur = "pleine",
  className,
  children,
}: {
  largeur?: LargeurPage;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "min-w-0 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7",
        LARGEURS[largeur],
        className,
      )}
    >
      {children}
    </div>
  );
}
