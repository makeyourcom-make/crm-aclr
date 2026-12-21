import type { ReactNode } from "react";

import { PortalShell } from "@/components/portal/portal-shell";
import { requirePortalClient } from "@/lib/portal-session";

/** Rubriques de l'espace client : menu à gauche, contenu à droite. Chaque page revérifie la session. */
export default async function LayoutEspaceConnecte({ children }: { children: ReactNode }) {
  const client = await requirePortalClient();
  return (
    <PortalShell client={{ raisonSociale: client.raisonSociale, email: client.email, preview: client.preview }}>
      {children}
    </PortalShell>
  );
}
