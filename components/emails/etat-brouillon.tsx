import type { EtatBrouillon as Etat } from "@/lib/emails/enregistreur-brouillon";
import { cn } from "@/lib/utils";

/** Petite ligne « Enregistré dans tes brouillons » sous une fenêtre de rédaction. */
export function EtatBrouillon({ etat, className }: { etat: Etat; className?: string }) {
  return (
    <p
      role="status"
      className={cn(
        "min-h-4 text-xs font-semibold",
        etat === "erreur" ? "text-alert-700" : "text-muted-foreground",
        className,
      )}
    >
      {etat === "en-cours" && "Enregistrement…"}
      {etat === "enregistre" && "Enregistré dans tes brouillons"}
      {etat === "erreur" && "Pas encore enregistré : garde cette page ouverte"}
      {etat === "rien" && "Ce que tu écris s'enregistre tout seul dans tes brouillons"}
    </p>
  );
}
