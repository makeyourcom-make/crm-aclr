/**
 * État vide (gabarit du CRM) : icône dans une tuile, titre, phrase d'aide et
 * action facultative.
 *
 *   <EtatVide icone={Send} titre="Aucune publication"
 *             description="Crée la première pour ce client."
 *             action={<Button>Nouvelle publication</Button>} />
 *
 * Utilisable côté serveur.
 */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { TEINTES, type Teinte } from "@planner/components/commun/teintes";
import { cn } from "@planner/lib/utils";

export interface EtatVideProps {
  icone: LucideIcon;
  titre: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  teinte?: Teinte;
  className?: string;
}

export function EtatVide({
  icone: Icone,
  titre,
  description,
  action,
  teinte = "bleu",
  className,
}: EtatVideProps) {
  const t = TEINTES[teinte] ?? TEINTES.bleu;
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-[16px] border border-dashed border-border-strong bg-card/70 px-6 py-10 text-center",
        className,
      )}
    >
      <span aria-hidden="true" className="relative mb-1 flex size-16 items-center justify-center">
        <span className={cn("absolute inset-0 rotate-6 rounded-[20px]", t.fond)} />
        <span className="relative flex size-14 items-center justify-center rounded-[18px] border border-border bg-card shadow-arena">
          <Icone className={cn("size-7", t.texte)} strokeWidth={2} />
        </span>
      </span>
      <div className="font-display text-lg font-extrabold tracking-[-0.01em] text-foreground">
        {titre}
      </div>
      {description && <div className="max-w-sm text-sm text-muted-foreground">{description}</div>}
      {action && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{action}</div>
      )}
    </div>
  );
}
