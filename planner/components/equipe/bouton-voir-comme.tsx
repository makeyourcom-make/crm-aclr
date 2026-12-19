"use client";

/**
 * L'œil d'une ligne de la page « Équipe » ou de l'onglet « Accès » d'un client : ouvre le Planner tel que cette
 * personne le voit (aperçu en lecture seule, contrat section 21).
 */
import { useTransition } from "react";
import { Eye, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { voirComme } from "@/app/(app)/planner/equipe/actions";

export function BoutonVoirComme({
  userId,
  nom,
  marqueId,
}: {
  userId: string;
  nom: string;
  /** Fiche client d'où l'on part : un contact s'ouvre sur ce client, et l'on y revient ensuite. */
  marqueId?: string;
}) {
  const [enCours, demarrer] = useTransition();
  const libelle = `Voir le Planner comme ${nom}`;

  return (
    <button
      type="button"
      title={libelle}
      aria-label={libelle}
      disabled={enCours}
      onClick={() =>
        demarrer(async () => {
          // En cas de réussite, l'action redirige : seul un refus revient ici.
          const resultat = await voirComme({ userId, marqueId });
          if (resultat && !resultat.ok) toast.error(resultat.erreur);
        })
      }
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-[12px] border border-border-strong bg-card text-foreground transition-colors outline-none hover:bg-navy-50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
    >
      {enCours ? (
        <Loader2 aria-hidden="true" className="size-[18px] animate-spin" />
      ) : (
        <Eye aria-hidden="true" className="size-[18px]" />
      )}
    </button>
  );
}
