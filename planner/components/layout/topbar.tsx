import Link from "next/link";
import type { ReactNode } from "react";

import type { Role } from "@myc/planner-prisma";

import { Icon } from "@planner/components/icon";
import { MobileNav } from "@planner/components/layout/mobile-nav";
import { SidebarToggle } from "@planner/components/layout/sidebar-toggle";
import { UserMenu } from "@planner/components/layout/user-menu";
import { buttonVariants } from "@planner/components/ui/button";
import { cn } from "@planner/lib/utils";

interface TopbarProps {
  utilisateur: {
    nom: string;
    email: string;
    role: Role;
  };
  /**
   * Emplacement au-dessus de la barre : le bandeau du mode de publication.
   * Il reste collé en haut avec elle, donc toujours visible.
   */
  bandeau?: ReactNode;
}

/**
 * Haut de l'interface de l'équipe : bandeau du mode de publication, puis la
 * barre avec le menu (téléphone) ou le repli de la barre latérale
 * (ordinateur), le bouton « Nouvelle publication » et le menu du compte.
 * L'ensemble reste collé en haut, sous l'encoche des téléphones (zone sûre).
 */
export function Topbar({ utilisateur, bandeau }: TopbarProps) {
  return (
    <div
      className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/75"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      {bandeau}
      <header className="flex h-16 items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
        <MobileNav role={utilisateur.role} />
        <SidebarToggle />

        <div className="min-w-0 flex-1" />

        {/* Sur téléphone, le bouton central de la barre d'onglets joue ce rôle. */}
        <Link
          href="/planner/publications/nouvelle"
          className={cn(buttonVariants({ variant: "default", size: "lg" }), "hidden md:inline-flex")}
        >
          <Icon name="Plus" />
          Nouvelle publication
        </Link>

        <UserMenu utilisateur={utilisateur} />
      </header>
    </div>
  );
}
