/**
 * Les trois onglets de l'espace d'une marque. Ce sont des liens : l'onglet
 * vit dans l'adresse (« ?onglet=calendrier »), il se partage et survit à un
 * rechargement. Composant serveur.
 */
import { CalendarDays, ChartColumn, ListChecks, Send, type LucideIcon } from "lucide-react";
import Link from "next/link";

import type { OngletEspace } from "@planner/components/validation/types";
import { cn } from "@planner/lib/utils";

const ONGLETS: { id: OngletEspace; libelle: string; icone: LucideIcon }[] = [
  { id: "a-valider", libelle: "À valider", icone: ListChecks },
  { id: "calendrier", libelle: "Calendrier", icone: CalendarDays },
  { id: "publiees", libelle: "Publiées", icone: Send },
  { id: "statistiques", libelle: "Statistiques", icone: ChartColumn },
];

/** Adresse d'un onglet, toujours nommé : sans paramètre, l'espace choisit selon ce qu'il y a à valider. */
export function hrefOnglet(base: string, onglet: OngletEspace): string {
  return `${base}?onglet=${onglet}`;
}

export function OngletsEspace({
  base,
  actif,
  nbAValider,
  avecStats,
}: {
  base: string;
  actif: OngletEspace;
  nbAValider: number;
  /** Afficher l'onglet « Statistiques » (espace client connecté). */
  avecStats: boolean;
}) {
  const onglets = avecStats ? ONGLETS : ONGLETS.filter((o) => o.id !== "statistiques");
  return (
    <nav aria-label="Rubriques">
      <ul
        className={cn(
          "grid gap-1 rounded-[16px] border border-border bg-card p-1",
          avecStats ? "grid-cols-2 min-[400px]:grid-cols-4" : "grid-cols-3",
        )}
      >
        {onglets.map(({ id, libelle, icone: Icone }) => {
          const courant = id === actif;
          return (
            <li key={id} className="min-w-0">
              <Link
                href={hrefOnglet(base, id)}
                aria-current={courant ? "page" : undefined}
                className={cn(
                  "flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-[12px] px-1.5 text-[13px] font-bold outline-none transition-colors focus-visible:ring-4 focus-visible:ring-navy-100 sm:text-sm",
                  courant
                    ? "bg-navy-700 text-white"
                    : "text-muted-foreground hover:bg-navy-50 hover:text-foreground",
                )}
              >
                <Icone aria-hidden="true" className="hidden size-4 shrink-0 min-[400px]:block" />
                <span className="truncate">{libelle}</span>
                {id === "a-valider" && nbAValider > 0 && (
                  <span
                    className={cn(
                      "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold tabular-nums",
                      courant ? "bg-white text-navy-700" : "bg-info-50 text-info-700",
                    )}
                  >
                    {nbAValider}
                    <span className="sr-only"> en attente</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
