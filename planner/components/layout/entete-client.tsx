import Link from "next/link";

import type { Role } from "@myc/planner-prisma";

import { Logo, LogoProduit } from "@planner/components/brand/logo";
import { Icon } from "@planner/components/icon";
import { UserMenu } from "@planner/components/layout/user-menu";
import { NOM_AGENCE } from "@planner/lib/constants";

interface EnteteClientProps {
  /** Personne connectée ; absente sur la page de validation par lien. */
  utilisateur?: {
    nom: string;
    email: string;
    role: Role;
  };
  /** Adresse du logo (l'espace client, ou rien sur un lien de partage). */
  accueil?: string;
}

/**
 * Barre du haut des écrans destinés aux clients : claire et simple, avec le
 * logo de l'agence, le nom de la personne et la déconnexion.
 */
export function EnteteClient({ utilisateur, accueil }: EnteteClientProps) {
  const logo = (
    <>
      <LogoProduit size={30} className="hidden sm:inline-flex" />
      <Logo variant="wordmark" size={30} className="sm:hidden" />
    </>
  );
  const estEquipe = utilisateur && utilisateur.role !== "CLIENT";

  return (
    <header
      className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-md"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center gap-3 px-4 sm:px-6">
        {accueil ? (
          <Link
            href={accueil}
            aria-label={`${NOM_AGENCE} : votre espace`}
            className="rounded-[10px]"
          >
            {logo}
          </Link>
        ) : (
          logo
        )}

        <div className="min-w-0 flex-1" />

        {estEquipe && (
          <Link
            href="/"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-2.5 text-[13px] font-bold text-muted-foreground transition-colors hover:bg-navy-50 hover:text-foreground"
          >
            <Icon name="ArrowLeft" className="size-4" />
            <span className="hidden sm:inline">Retour à l&apos;interface de l&apos;équipe</span>
            <span className="sm:hidden">Équipe</span>
          </Link>
        )}

        {utilisateur && <UserMenu utilisateur={utilisateur} montrerRole={false} />}
      </div>
    </header>
  );
}
