"use client";

/**
 * Onglet « Propositions » d'un client sans agent (contrat, section 44) : le bouton qui lui en donne un.
 * Un administrateur le démarre une fois la fiche de marque relue ; l'agent propose dès son prochain passage.
 */
import { Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { changerAgent } from "@/app/(app)/planner/clients/actions-agent";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Button } from "@planner/components/ui/button";

export function DemarrerAgent({ marqueId, ficheRelue, admin }: { marqueId: string; ficheRelue: boolean; admin: boolean }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  function lancer() {
    demarrer(async () => {
      const resultat = await changerAgent({ marqueId, actif: true });
      if (!resultat.ok) return void toast.error(resultat.erreur);
      toast.success("L'agent est en marche : ses propositions arriveront ici dès son prochain passage.");
      router.refresh();
    });
  }
  return (
    <CarteSection id="demarrer-agent" titre="Agent de ce client" icone={Sparkles}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {!ficheRelue
            ? "L'agent n'est pas encore démarré pour ce client. Il faut d'abord relire la fiche de marque, dans l'onglet « Marque »."
            : admin
              ? "La fiche de marque est relue. L'agent peut chercher les vidéos virales, proposer les publications et répondre aux commentaires de ce client."
              : "L'agent n'est pas encore démarré pour ce client. Un administrateur peut le démarrer ici."}
        </p>
        {ficheRelue && admin && (
          <Button type="button" onClick={lancer} disabled={enCours}>
            {enCours ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
            Démarrer l&apos;agent
          </Button>
        )}
      </div>
    </CarteSection>
  );
}
