"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { creerProductionFiche } from "@/app/(app)/prospects/fiche-actions";
import { buttonVariants } from "@/components/ui/button";

/** Rattrapage : crée l'espace Production d'un client signé qui n'en a pas, puis l'ouvre. */
export function CreerProduction({ prospectId }: { prospectId: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <button
      type="button"
      disabled={enCours}
      className={buttonVariants({ variant: "outline", size: "sm" })}
      onClick={() =>
        demarrer(async () => {
          const r = await creerProductionFiche(prospectId).catch(() => null);
          if (!r?.marqueId) return void toast.error(r?.error ?? "Création impossible. Réessaie.");
          router.push(`/planner/clients/${r.marqueId}`);
        })
      }
    >
      {enCours ? "Création..." : "Créer son espace Production"}
    </button>
  );
}
