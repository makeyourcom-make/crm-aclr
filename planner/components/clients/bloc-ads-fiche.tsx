"use client";

/**
 * Google Ads dans l'onglet « Statistiques » d'une fiche client (contrat, section
 * 32). Le bloc demande lui-même ses chiffres et dit toujours où il en est :
 * lecture en cours, chiffres, ou raison de leur absence. Jamais de vide.
 */
import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Encart } from "@planner/components/commun/encart";
import { SectionAds } from "@planner/components/statistiques/ads";
import { Button } from "@planner/components/ui/button";
import type { StatistiquesAds } from "@planner/lib/google-ads/lecture";

const ECHEC = "Les chiffres Google Ads n'ont pas pu être lus. Réessaie dans quelques minutes.";
/** Au-delà, on le dit plutôt que de laisser tourner. */
const DELAI_MS = 55_000;

async function demander(marqueId: string, neuf: boolean): Promise<{ ads: StatistiquesAds } | { erreur: string }> {
  try {
    const reponse = await fetch(`/api/planner/statistiques/campagnes?client=${encodeURIComponent(marqueId)}${neuf ? "&neuf=1" : ""}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(DELAI_MS),
    });
    const lu = (await reponse.json()) as { ads?: StatistiquesAds | null; erreur?: string };
    if (lu.ads) return { ads: lu.ads };
    return { erreur: lu.erreur ?? "Aucun compte Google Ads n'est relié à ce client (onglet « Canaux »)." };
  } catch {
    return { erreur: ECHEC };
  }
}

export function BlocAdsFiche({ marqueId }: { marqueId: string }) {
  const [ads, setAds] = useState<StatistiquesAds | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(true);

  const recevoir = useCallback((resultat: Awaited<ReturnType<typeof demander>>) => {
    if ("ads" in resultat) {
      setAds(resultat.ads);
      setErreur(null);
    } else setErreur(resultat.erreur);
    setEnCours(false);
  }, []);

  useEffect(() => {
    let parti = false;
    void demander(marqueId, false).then((resultat) => {
      if (!parti) recevoir(resultat);
    });
    return () => {
      parti = true;
    };
  }, [marqueId, recevoir]);

  async function synchroniser() {
    setEnCours(true);
    const resultat = await demander(marqueId, true);
    recevoir(resultat);
    if ("ads" in resultat && resultat.ads.clics !== null) toast.success("Chiffres Google Ads à jour.");
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-[13px] font-medium text-muted-foreground">
          {enCours ? "Lecture des chiffres Google Ads chez Google…" : "Google Ads · 30 derniers jours"}
        </p>
        <Button type="button" variant="outline" size="sm" disabled={enCours} onClick={synchroniser} aria-label="Synchroniser Google Ads">
          {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <RefreshCw aria-hidden="true" />}
          Synchroniser
        </Button>
      </div>
      {erreur && (
        <Encart teinte="or" titre="Les chiffres Google Ads ne s'affichent pas">
          <p>{erreur}</p>
        </Encart>
      )}
      <SectionAds ads={ads} seul />
    </div>
  );
}
