import { cn } from "@/lib/utils";

/** Bouton de filtre rond, avec son compte. Partagé par les factures et l'historique. */
export function Filtre({ actif, onClick, children }: { actif: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={actif}
      className={cn(
        "h-9 rounded-full px-3.5 text-[13px] font-bold tabular-nums transition-colors",
        actif ? "bg-navy-700 text-white" : "bg-navy-50 text-foreground hover:bg-navy-100",
      )}
    >
      {children}
    </button>
  );
}

export const VOIR_PLUS =
  "h-9 self-start rounded-[10px] border border-border-strong bg-card px-3 text-[13px] font-bold hover:bg-navy-50";
