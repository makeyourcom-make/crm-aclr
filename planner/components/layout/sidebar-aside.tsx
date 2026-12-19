"use client";

import { useSidebar } from "@planner/components/layout/sidebar-context";
import { cn } from "@planner/lib/utils";

import type { ReactNode } from "react";

/**
 * Conteneur <aside> de la barre latérale sur ordinateur, repliable.
 * Repliée : largeur 0 et inerte (ses liens sortent du parcours clavier) ;
 * le contenu occupe toute la largeur.
 */
export function SidebarAside({ children }: { children: ReactNode }) {
  const { collapsed } = useSidebar();
  return (
    <aside
      inert={collapsed}
      className={cn(
        "hidden shrink-0 bg-sidebar transition-[width] duration-200 md:block",
        collapsed ? "w-0 overflow-hidden" : "w-64",
      )}
    >
      <div className="sticky top-0 h-screen w-64">{children}</div>
    </aside>
  );
}
