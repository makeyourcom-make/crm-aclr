import { EnteteClient } from "@planner/components/layout/entete-client";
import { NOM_AGENCE } from "@planner/lib/constants";

/**
 * Coquille du lien de validation sans compte : le logo de l'agence, le
 * contenu, rien d'autre. Aucun lien vers le reste de l'application : la
 * personne n'a pas de compte et n'en a pas besoin.
 */
export default function LayoutLienPartage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <a
        href="#contenu"
        className="sr-only z-[60] rounded-[12px] bg-navy-700 px-4 py-2 text-sm font-bold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Aller au contenu
      </a>

      <EnteteClient />

      <main id="contenu" className="mx-auto w-full max-w-5xl flex-1">
        {children}
      </main>

      <footer className="mx-auto w-full max-w-5xl px-4 py-6 text-center text-xs font-medium text-muted-foreground sm:px-6">
        Une page préparée pour vous par {NOM_AGENCE}.
      </footer>
    </div>
  );
}
