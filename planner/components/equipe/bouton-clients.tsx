"use client";

import { Building2 } from "lucide-react";
import { useState } from "react";

import {
  DialogueClients,
  type ClientAChoisir,
  type CompteDesClients,
} from "@planner/components/equipe/dialogue-clients";
import { Button } from "@planner/components/ui/button";

/**
 * Bouton visible sur la ligne d'un collaborateur ou d'un contact : ouvre la
 * fenêtre où ses clients s'ajoutent et s'enlèvent, à tout moment.
 */
export function BoutonClients({
  compte,
  clients,
  nomsAttribues,
}: {
  compte: CompteDesClients;
  /** Clients actifs que l'on peut cocher. */
  clients: ClientAChoisir[];
  /** Noms des clients déjà attribués, pour garder dans la liste ceux qui sont archivés. */
  nomsAttribues: { id: string; nom: string }[];
}) {
  const [ouvert, setOuvert] = useState(false);
  const aucun = compte.marques.length === 0 && !compte.toutesLesMarques;

  // Un client déjà attribué mais archivé reste proposé, pour pouvoir le retirer.
  const proposes: ClientAChoisir[] = [
    ...clients,
    ...nomsAttribues
      .filter((m) => !clients.some((c) => c.id === m.id))
      .map((m) => ({ ...m, archive: true })),
  ];

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9 shrink-0"
        onClick={() => setOuvert(true)}
      >
        <Building2 aria-hidden="true" />
        {aucun ? "Attribuer des clients" : "Modifier les clients"}
        <span className="sr-only"> de {compte.nom}</span>
      </Button>
      {/* Montée à l'ouverture : la fenêtre repart toujours de l'état enregistré. */}
      {ouvert && (
        <DialogueClients compte={compte} clients={proposes} onFermer={() => setOuvert(false)} />
      )}
    </>
  );
}
