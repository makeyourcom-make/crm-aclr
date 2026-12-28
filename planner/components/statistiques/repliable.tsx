"use client";

/**
 * Une longue liste, courte au départ (contrat, section 95). Les lignes au-delà de
 * `visibles` portent `CLASSE_REPLI` : elles sont dans la page, cachées jusqu'au clic.
 */
import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@planner/lib/utils";

export function Repliable({ total, visibles, children }: { total: number; visibles: number; children: ReactNode }) {
  const [ouvert, setOuvert] = useState(false);
  // Un clic pour une ou deux lignes de plus ne vaut pas la peine : tout est montré.
  if (total <= visibles + 2) return children;
  return (
    <div data-replie={!ouvert} className="group/repli">
      {children}
      <button
        type="button"
        aria-expanded={ouvert}
        onClick={() => setOuvert(!ouvert)}
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-[12px] border border-border text-sm font-bold text-foreground outline-none hover:bg-muted focus-visible:ring-4 focus-visible:ring-navy-100"
      >
        {ouvert ? "Réduire" : `Voir les ${total - visibles} autres`}
        <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform", ouvert && "rotate-180")} />
      </button>
    </div>
  );
}
