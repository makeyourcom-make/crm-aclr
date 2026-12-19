/**
 * Petit tableau qui se replie sur téléphone : à partir de 768 px, un tableau
 * classique ; en dessous, chaque ligne devient une fiche où chaque valeur est
 * précédée de son intitulé. Un seul balisage pour les deux, avec les rôles
 * écrits en clair pour que les lecteurs d'écran gardent la notion de tableau
 * quand l'affichage change. Composants serveur.
 */
import type { ReactNode } from "react";

import { cn } from "@planner/lib/utils";

export function Tableau({
  libelle,
  colonnes,
  children,
  className,
}: {
  /** Nom du tableau pour les lecteurs d'écran. */
  libelle: string;
  colonnes: { titre: string; className?: string }[];
  children: ReactNode;
  className?: string;
}) {
  return (
    <table role="table" aria-label={libelle} className={cn("block w-full text-sm md:table", className)}>
      <thead role="rowgroup" className="hidden md:table-header-group">
        <tr role="row">
          {colonnes.map((colonne) => (
            <th
              key={colonne.titre}
              role="columnheader"
              scope="col"
              className={cn(
                "border-b border-border px-3 py-2 text-left text-xs font-extrabold tracking-wide text-muted-foreground uppercase first:pl-0 last:pr-0",
                colonne.className,
              )}
            >
              {colonne.titre}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {children}
      </tbody>
    </table>
  );
}

export function Rangee({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <tr
      role="row"
      className={cn(
        "flex flex-col gap-1 border-b border-border/70 py-3 last:border-b-0 md:table-row md:py-0",
        className,
      )}
    >
      {children}
    </tr>
  );
}

export function Cellule({
  titre,
  children,
  className,
  sansTitre = false,
}: {
  /** Intitulé de la colonne, affiché devant la valeur sur téléphone. */
  titre: string;
  children: ReactNode;
  className?: string;
  /** Ne pas répéter l'intitulé sur téléphone (valeur qui parle d'elle-même). */
  sansTitre?: boolean;
}) {
  return (
    <td
      role="cell"
      className={cn(
        "flex min-w-0 items-baseline gap-2 md:order-none md:table-cell md:px-3 md:py-2.5 md:align-middle md:first:pl-0 md:last:pr-0",
        className,
      )}
    >
      {!sansTitre && (
        <span className="w-24 shrink-0 text-xs font-bold text-muted-foreground md:hidden">
          {titre}
        </span>
      )}
      <span className="min-w-0 flex-1 break-words md:block">{children}</span>
    </td>
  );
}
