/**
 * Encart d'information (gabarit du CRM) : fond clair de la teinte, icône
 * foncée, texte de 13 px.
 *
 *   <Encart teinte="or" icone={TriangleAlert} titre="Validation en retard">…</Encart>
 *
 * Utilisable côté serveur.
 */
import { Info, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { TEINTES, type Teinte } from "@planner/components/commun/teintes";
import { cn } from "@planner/lib/utils";

export interface EncartProps {
  teinte?: Teinte;
  icone?: LucideIcon;
  titre?: ReactNode;
  className?: string;
  children?: ReactNode;
  /** `role="status"` pour un message qui change (résultat d'une action). */
  vivant?: boolean;
  /** `role="alert"` pour une erreur à annoncer tout de suite. */
  alerte?: boolean;
}

export function Encart({
  teinte = "bleu",
  icone: Icone = Info,
  titre,
  className,
  children,
  vivant,
  alerte,
}: EncartProps) {
  const t = TEINTES[teinte] ?? TEINTES.bleu;
  return (
    <div
      role={alerte ? "alert" : vivant ? "status" : undefined}
      className={cn(
        "flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 text-[13px] leading-relaxed text-foreground",
        t.fond,
        className,
      )}
    >
      <Icone aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", t.texte)} />
      <div className="min-w-0 flex-1 space-y-1">
        {titre && <p className="font-extrabold">{titre}</p>}
        {children}
      </div>
    </div>
  );
}
