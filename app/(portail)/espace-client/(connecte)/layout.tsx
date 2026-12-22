import { Suspense, type ReactNode } from "react";

import { PortalShell } from "@/components/portal/portal-shell";
import { chargerEspaces, nombreAValider } from "@/lib/planner-espace";
import { aUnBlog } from "@/lib/portal-blog";
import type { EntrepriseClient } from "@/lib/portal-groupe-regles";
import { requirePortalClient } from "@/lib/portal-session";

/** Rubriques de l'espace client : menu à gauche, contenu à droite. Chaque page revérifie la session. */
export default async function LayoutEspaceConnecte({ children }: { children: ReactNode }) {
  const client = await requirePortalClient();
  const blog = await aUnBlog(client.entreprises).catch((erreur: unknown) => {
    console.error("[espace client : menu]", erreur);
    return false;
  });
  return (
    <PortalShell
      client={{
        raisonSociale: client.raisonSociale,
        email: client.email,
        preview: client.preview,
        entreprises: client.entreprises,
        choisie: client.entreprises.length > 1 && client.regardees.length === 1 ? client.regardees[0].id : null,
        blog,
      }}
      // Envoyé après coup : un compte lent à lire ne retarde jamais la page.
      aValider={
        <Suspense fallback={null}>
          <PublicationsAValider entreprises={client.regardees} />
        </Suspense>
      }
    >
      {children}
    </PortalShell>
  );
}

/** Pastille du menu : le nombre de publications qui attendent l'avis du client. */
async function PublicationsAValider({ entreprises }: { entreprises: EntrepriseClient[] }) {
  const n = nombreAValider(await chargerEspaces(entreprises, null));
  if (n === 0) return null;
  return (
    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-coral-600 px-1.5 text-xs font-bold text-white tabular-nums">
      {n}
      <span className="sr-only"> à valider</span>
    </span>
  );
}
