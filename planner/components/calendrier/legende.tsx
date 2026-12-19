/**
 * Légende des états : dans la grille, une carte ne montre que l'icône de son
 * état ; la légende donne le libellé de chacune.
 */
import { BadgeStatut } from "@planner/components/commun/badge-statut";
import { ETATS_COMBINES } from "@planner/lib/publications/etat";
import { cn } from "@planner/lib/utils";

export function Legende({ className }: { className?: string }) {
  return (
    <section aria-labelledby="calendrier-legende" className={cn("min-w-0", className)}>
      <h2 id="calendrier-legende" className="mb-2 text-xs font-extrabold text-muted-foreground">
        Légende des états
      </h2>
      <ul className="flex flex-wrap gap-1.5">
        {ETATS_COMBINES.map((etat) => (
          <li key={etat}>
            <BadgeStatut etat={etat} taille="sm" />
          </li>
        ))}
      </ul>
    </section>
  );
}
