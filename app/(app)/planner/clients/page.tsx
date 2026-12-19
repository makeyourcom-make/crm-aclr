import { Building2 } from "lucide-react";
import type { Metadata } from "next";

import { DialogueNouveauClient } from "@planner/components/clients/dialogue-nouveau-client";
import { ListeClients } from "@planner/components/clients/liste-clients";
import { EntetePage } from "@planner/components/commun/entete-page";
import { PageShell } from "@planner/components/commun/page-shell";
import { pluriel } from "@planner/lib/format";
import { listerClients } from "@planner/lib/marques";
import { exigerEquipe } from "@planner/lib/session";

export const metadata: Metadata = { title: "Clients" };

/** Groupes existants, sans doublon, pour les proposer à la saisie. */
function groupesDe(clients: { groupe: string | null }[]): string[] {
  const groupes = new Set<string>();
  for (const client of clients) if (client.groupe) groupes.add(client.groupe);
  return [...groupes].sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }));
}

export default async function PageClients({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const acteur = await exigerEquipe();
  const { q } = await searchParams;
  const clients = await listerClients(acteur);

  const actifs = clients.filter((c) => !c.archive);
  const nbCanaux = actifs.reduce((total, c) => total + c.nbCanaux + (c.googleAds ? 1 : 0), 0);
  const groupes = groupesDe(clients);

  return (
    <PageShell largeur="large">
      <EntetePage
        titre="Clients"
        icone={Building2}
        teinte="bleu"
        description={
          clients.length === 0
            ? "Les clients de l'agence, leurs canaux et leurs contacts."
            : `${pluriel(actifs.length, "client")} · ${pluriel(nbCanaux, "canal", "canaux")}`
        }
        actions={clients.length > 0 ? <DialogueNouveauClient groupes={groupes} /> : undefined}
      />
      <ListeClients
        clients={clients}
        groupes={groupes}
        rechercheInitiale={typeof q === "string" ? q.slice(0, 80) : ""}
      />
    </PageShell>
  );
}
