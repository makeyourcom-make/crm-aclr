"use client";

/**
 * Barre de navigation de la rubrique « Production » (ex-MYC Planner) dans le
 * CRM : les entrées de planner/lib/routes.ts, filtrées selon le rôle, en
 * pastilles qui défilent sur téléphone. Le menu principal reste celui du CRM.
 *
 * Écrit pour le CRM : jamais écrasé par scripts/sync-planner.mjs (préfixe crm-).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Role } from "@myc/planner-prisma";
import { Icon } from "@planner/components/icon";
import { routeActive, routesBarreLaterale } from "@planner/lib/routes";
import { cn } from "@planner/lib/utils";

export function NavProduction({ role }: { role: Role }) {
  const chemin = usePathname();
  const active = routeActive(chemin, role);
  const entrees = routesBarreLaterale(role);

  return (
    <nav
      aria-label="Production"
      className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
    >
      <ul className="flex gap-1.5 overflow-x-auto px-4 py-2.5 [scrollbar-width:none] md:px-6">
        {entrees.map((e) => {
          const actif = active?.href === e.href;
          return (
            <li key={e.href} className="shrink-0">
              <Link
                href={e.href}
                aria-current={actif ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition-colors",
                  actif
                    ? "bg-navy-700 text-white"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon name={e.icone} className="size-4" />
                {e.libelle}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
