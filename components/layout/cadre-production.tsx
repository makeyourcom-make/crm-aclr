import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Logo } from "@/components/brand/logo";
import { Toaster } from "@/components/ui/sonner";
import { ENTETE_PRODUCTION } from "@/lib/production/jeton-session";
import { EnteteClient } from "@planner/components/layout/entete-client";
import { UserMenu } from "@planner/components/layout/user-menu";
import { TooltipProvider } from "@planner/components/ui/tooltip";
import { NOM_AGENCE } from "@planner/lib/constants";
import { acteurCourant } from "@planner/lib/session";

/**
 * Cadre des personnes qui n'ont qu'un compte de production, sans compte CRM :
 * aucun menu du CRM. Un collaborateur voit la rubrique Production, un contact
 * client son espace. Le proxy a déjà limité les adresses qu'elles ouvrent :
 * sans son en-tête, rien ne s'affiche ici.
 */
export async function CadreProductionSeule({ children }: { children: React.ReactNode }) {
  if ((await headers()).get(ENTETE_PRODUCTION) !== "1") redirect("/login");
  const acteur = await acteurCourant();
  if (!acteur) redirect("/login");
  const utilisateur = { nom: acteur.nom, email: acteur.email, role: acteur.role };
  const client = acteur.role === "CLIENT";

  return (
    <TooltipProvider delay={200}>
      <div className="flex min-h-dvh flex-col bg-background">
        <a
          href="#contenu"
          className="sr-only z-[60] rounded-[12px] bg-navy-700 px-4 py-2 text-sm font-bold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Aller au contenu
        </a>

        {client ? (
          <EnteteClient accueil="/planner/espace" utilisateur={utilisateur} />
        ) : (
          <header className="border-b border-border bg-card" style={{ paddingTop: "env(safe-area-inset-top)" }}>
            <div className="flex h-16 items-center justify-between gap-3 px-4 md:px-6">
              <Link href="/planner" aria-label={`${NOM_AGENCE} : tableau de bord`} className="rounded-[10px]">
                <Logo variant="wordmark" size={34} />
              </Link>
              <UserMenu utilisateur={utilisateur} />
            </div>
          </header>
        )}

        <main id="contenu" className="min-w-0 flex-1 overflow-x-clip">
          {children}
        </main>

        {client && (
          <footer className="mx-auto w-full max-w-5xl px-4 py-6 text-center text-xs font-medium text-muted-foreground sm:px-6">
            Un espace préparé pour vous par {NOM_AGENCE}.
          </footer>
        )}
      </div>
      <Toaster richColors position="top-right" />
    </TooltipProvider>
  );
}
