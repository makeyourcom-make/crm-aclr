/**
 * Carte de section (gabarit du CRM) : tuile d'icône colorée, titre en
 * Bricolage 20 px, description, action à droite, contenu dessous.
 *
 *   <CarteSection titre="À valider" icone={Hourglass} teinte="or"
 *                 description="3 publications attendent le client">
 *     …
 *   </CarteSection>
 *
 * Utilisable côté serveur.
 */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { TEINTES, type Teinte } from "@planner/components/commun/teintes";
import { cn } from "@planner/lib/utils";

export interface CarteSectionProps {
  titre: ReactNode;
  icone?: LucideIcon;
  teinte?: Teinte;
  action?: ReactNode;
  description?: ReactNode;
  className?: string;
  /** Classes du conteneur de contenu (sous l'en-tête). */
  classeContenu?: string;
  id?: string;
  children?: ReactNode;
}

export function CarteSection({
  titre,
  icone: Icone,
  teinte = "navy",
  action,
  description,
  className,
  classeContenu,
  id,
  children,
}: CarteSectionProps) {
  const t = TEINTES[teinte] ?? TEINTES.navy;
  return (
    <section
      id={id}
      className={cn(
        "flex min-w-0 flex-col gap-5 rounded-[20px] border border-border bg-card p-5 text-card-foreground shadow-arena sm:p-6",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {Icone && (
            <span
              aria-hidden="true"
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-[12px]",
                t.fond,
                t.texte,
              )}
            >
              <Icone className="size-[18px]" strokeWidth={2} />
            </span>
          )}
          <div className="min-w-0">
            <h2 className="font-display text-lg leading-tight font-extrabold tracking-[-0.02em] text-foreground sm:text-xl">
              {titre}
            </h2>
            {description && (
              <div className="mt-0.5 text-[13px] font-medium text-muted-foreground">
                {description}
              </div>
            )}
          </div>
        </div>
        {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
      </div>
      {children !== undefined && children !== null && children !== false && (
        <div className={cn("min-w-0", classeContenu)}>{children}</div>
      )}
    </section>
  );
}
