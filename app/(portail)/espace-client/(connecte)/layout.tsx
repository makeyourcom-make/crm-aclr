import { Suspense, type ReactNode } from "react";

import { PortalShell } from "@/components/portal/portal-shell";
import { chargerEspacePlanner, nombreAValider } from "@/lib/planner-espace";
import { requirePortalClient } from "@/lib/portal-session";

/** Rubriques de l'espace client : menu à gauche, contenu à droite. Chaque page revérifie la session. */
export default async function LayoutEspaceConnecte({ children }: { children: ReactNode }) {
  const client = await requirePortalClient();
  return (
    <PortalShell
      client={{ raisonSociale: client.raisonSociale, email: client.email, preview: client.preview }}
      // Envoyé après coup : un compte lent à lire ne retarde jamais la page.
      aValider={
        <Suspense fallback={null}>
          <PublicationsAValider prospectId={client.prospectId} />
        </Suspense>
      }
    >
      {children}
    </PortalShell>
  );
}

/** Pastille du menu : le nombre de publications qui attendent l'avis du client. */
async function PublicationsAValider({ prospectId }: { prospectId: string }) {
  const n = nombreAValider(await chargerEspacePlanner(prospectId, null));
  if (n === 0) return null;
  return (
    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-coral-600 px-1.5 text-xs font-bold text-white tabular-nums">
      {n}
      <span className="sr-only"> à valider</span>
    </span>
  );
}
