/**
 * En-tête de page (gabarit du CRM) : tuile d'icône facultative, titre en
 * Bricolage 28 px (24 px sur téléphone), description, actions à droite.
 *
 *   <EntetePage titre="Clients" icone={Building2} teinte="bleu"
 *               description="22 clients" actions={<Button>Nouveau client</Button>} />
 *
 * Utilisable côté serveur.
 */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { TEINTES, type Teinte } from "@planner/components/commun/teintes";
import { cn } from "@planner/lib/utils";

interface EntetePageProps {
  titre: ReactNode;
  description?: ReactNode;
  /** Boutons d'action, alignés à droite (sous le titre sur téléphone). */
  actions?: ReactNode;
  /** Lien de retour ou fil d'Ariane, au-dessus du titre. */
  filAriane?: ReactNode;
  icone?: LucideIcon;
  teinte?: Teinte;
}

export function EntetePage({
  titre,
  description,
  actions,
  filAriane,
  icone: Icone,
  teinte = "navy",
}: EntetePageProps) {
  const t = TEINTES[teinte] ?? TEINTES.navy;
  return (
    <div className="mb-6">
      {filAriane && <div className="mb-3">{filAriane}</div>}
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          {Icone && (
            <span
              aria-hidden="true"
              className={cn(
                "inline-flex size-10 shrink-0 items-center justify-center rounded-[13px] sm:size-11 sm:rounded-[15px]",
                t.fond,
                t.texte,
              )}
            >
              <Icone className="size-5 sm:size-[22px]" strokeWidth={2} />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="font-display text-2xl leading-tight font-extrabold tracking-[-0.02em] break-words text-foreground sm:text-[28px]">
              {titre}
            </h1>
            {description && (
              <div className="mt-1 text-sm font-medium text-muted-foreground">{description}</div>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
