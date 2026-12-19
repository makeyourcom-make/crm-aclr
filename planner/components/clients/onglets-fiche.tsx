"use client";

/**
 * Onglets de la fiche d'un client. L'onglet ouvert est gardé dans l'adresse
 * (`?onglet=contacts`) pour pouvoir y revenir ou l'envoyer à quelqu'un. Les
 * panneaux restent montés : une saisie en cours n'est pas perdue en changeant
 * d'onglet.
 */
import { useState, type ReactNode } from "react";

import { lireOnglet, ONGLET_PAR_DEFAUT, type OngletFiche } from "@planner/components/clients/onglets";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@planner/components/ui/tabs";
import { cn } from "@planner/lib/utils";

export interface DefinitionOnglet {
  id: OngletFiche;
  libelle: string;
  /** Libellé raccourci pour les écrans étroits. */
  libelleCourt?: string;
  /** Nombre affiché à côté du libellé (masqué sur téléphone, faute de place). */
  compteur?: number;
  /** Point d'attention (un canal à reconnecter, par exemple). */
  attention?: string;
  contenu: ReactNode;
}

export function OngletsFiche({ initial, onglets }: { initial: OngletFiche; onglets: DefinitionOnglet[] }) {
  const [actif, setActif] = useState<OngletFiche>(initial);

  function changer(valeur: unknown) {
    const prochain = lireOnglet(valeur);
    setActif(prochain);
    const adresse = new URL(window.location.href);
    if (prochain === ONGLET_PAR_DEFAUT) adresse.searchParams.delete("onglet");
    else adresse.searchParams.set("onglet", prochain);
    window.history.replaceState(null, "", adresse);
  }

  return (
    <Tabs value={actif} onValueChange={changer} className="gap-5">
      <TabsList aria-label="Rubriques de la fiche" className="w-full sm:w-fit">
        {onglets.map((onglet) => (
          <TabsTrigger key={onglet.id} value={onglet.id} className="h-10 flex-1 px-2 sm:flex-none sm:px-3">
            {onglet.libelleCourt ? (
              <>
                <span className="sm:hidden">{onglet.libelleCourt}</span>
                <span className="hidden sm:inline">{onglet.libelle}</span>
              </>
            ) : (
              onglet.libelle
            )}
            {onglet.compteur !== undefined && (
              <span
                className={cn(
                  "hidden h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums sm:inline-flex",
                  onglet.id === actif ? "bg-navy-100 text-navy-700" : "bg-card text-muted-foreground",
                )}
              >
                {onglet.compteur}
              </span>
            )}
            {onglet.attention && (
              <span role="img" aria-label={onglet.attention} title={onglet.attention} className="size-2 rounded-full bg-gold-500" />
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      {onglets.map((onglet) => (
        <TabsContent key={onglet.id} value={onglet.id} keepMounted>
          {onglet.contenu}
        </TabsContent>
      ))}
    </Tabs>
  );
}
