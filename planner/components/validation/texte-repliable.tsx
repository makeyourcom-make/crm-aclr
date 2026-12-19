"use client";

/**
 * Texte d'une publication dans une liste en lecture : entier s'il est court,
 * replié sur cinq lignes avec « Lire la suite » s'il est long.
 */
import { useId, useState } from "react";

import { cn } from "@planner/lib/utils";

export function TexteRepliable({ texte, className }: { texte: string; className?: string }) {
  const id = useId();
  const [ouvert, setOuvert] = useState(false);
  const long = texte.length > 320 || texte.split("\n").length > 5;

  return (
    <div className={cn("min-w-0", className)}>
      <p
        id={id}
        className={cn(
          "text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground",
          long && !ouvert && "line-clamp-5",
        )}
      >
        {texte}
      </p>
      {long && (
        <button
          type="button"
          aria-expanded={ouvert}
          aria-controls={id}
          onClick={() => setOuvert((o) => !o)}
          className="-ml-1.5 inline-flex min-h-10 items-center rounded-[10px] px-1.5 text-[13px] font-bold text-info-700 underline-offset-4 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          {ouvert ? "Réduire le texte" : "Lire la suite"}
        </button>
      )}
    </div>
  );
}
