"use client";

/**
 * Fiche Google d'un canal (contrat, section 35), dans l'onglet Canaux : l'administrateur
 * choisit la fiche parmi celles que l'extension Chrome a lues. Le canal relié publie
 * pour de vrai aussitôt.
 */
import { CircleCheck, CircleDashed, Link2, Loader2, RefreshCw, Unlink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { relierFicheGoogle, relireFichesGoogle } from "@/app/(app)/planner/connexions/actions-fiches-google";
import { CLASSE_LISTE_PETITE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import type { ChoixFiches } from "@planner/lib/fiches-google/chrome";
import { cn } from "@planner/lib/utils";

const CLASSE_BLOC = "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] bg-navy-50 px-3 py-2 text-[13px]";

export function ChoixFicheGoogle({ canalId, marqueId, libelle, choix }: { canalId: string; marqueId: string; libelle: string; choix: ChoixFiches }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [ficheId, setFicheId] = useState(choix.propositions[canalId] ?? "");
  const reliee = choix.reliees[canalId];

  function relier(voulue: string | null) {
    demarrer(async () => {
      const resultat = await relierFicheGoogle({ marqueId, canalId, ficheId: voulue });
      if (!resultat.ok) {
        toast.error(resultat.erreur);
        return;
      }
      toast.success(voulue ? "Fiche reliée : les prochains posts programmés partiront sur cette fiche." : "Fiche détachée : ce canal repasse à la main.");
      router.refresh();
    });
  }

  function relire() {
    demarrer(async () => {
      const resultat = await relireFichesGoogle();
      if (!resultat.ok) toast.error(resultat.erreur);
      else toast.success("Ton Chrome relit la liste dans la minute, s'il est ouvert. Recharge ensuite cette page.");
    });
  }

  if (reliee) {
    const fiche = choix.fiches.find((f) => f.id === reliee);
    return (
      <div className={CLASSE_BLOC}>
        <span className="mr-auto inline-flex min-w-0 items-center gap-1.5 font-bold text-foreground">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-win-700" />
          <span className="min-w-0 break-words">
            Posts Google : {fiche?.nom ?? "fiche reliée"}
            {fiche?.adresse && <span className="font-semibold text-muted-foreground"> · {fiche.adresse}</span>}
          </span>
        </span>
        <Button type="button" variant="outline" size="sm" disabled={enCours} onClick={() => relier(null)} aria-label={`Détacher la fiche Google de ${libelle}`}>
          {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Unlink aria-hidden="true" />}
          Détacher
        </Button>
      </div>
    );
  }

  return (
    <div className={CLASSE_BLOC}>
      <span className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground">
        <CircleDashed aria-hidden="true" className="size-4 shrink-0" />
        Posts Google : à la main
      </span>
      {choix.fiches.length === 0 ? (
        <Link href="/planner/connexions#fiches-google" className="font-bold text-info-700 underline-offset-4 hover:underline">
          Relier ton Chrome
        </Link>
      ) : (
        <>
          <select
            aria-label={`Fiche Google de ${libelle}`}
            value={ficheId}
            disabled={enCours}
            onChange={(e) => setFicheId(e.target.value)}
            className={cn(CLASSE_LISTE_PETITE, "min-w-0 flex-1 basis-52")}
          >
            <option value="">Choisis sa fiche…</option>
            {choix.fiches.map((f) => (
              <option key={f.id} value={f.id}>
                {f.adresse ? `${f.nom} · ${f.adresse}` : f.nom}
              </option>
            ))}
          </select>
          <Button type="button" size="sm" disabled={enCours || !ficheId} onClick={() => relier(ficheId)}>
            {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Link2 aria-hidden="true" />}
            Relier
          </Button>
          <button
            type="button"
            disabled={enCours}
            onClick={relire}
            className="inline-flex min-h-9 basis-full items-center gap-1.5 text-left font-semibold text-info-700 underline-offset-4 hover:underline disabled:opacity-60"
          >
            <RefreshCw aria-hidden="true" className="size-3.5 shrink-0" />
            Sa fiche n&apos;est pas dans la liste ? Relire la liste
          </button>
        </>
      )}
    </div>
  );
}
