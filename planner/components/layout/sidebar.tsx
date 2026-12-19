"use client";

/**
 * Barre latérale navy : logo Make Your Com + « Planner », puis les groupes de
 * navigation de lib/routes.ts, filtrés selon le rôle.
 *
 * Sert à la fois dans l'aside sur ordinateur (repliable) et dans le tiroir sur
 * téléphone : `onNavigate` ferme le tiroir au clic, `onClose` affiche un
 * bouton « Fermer le menu ».
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

import type { Role } from "@myc/planner-prisma";

import { LogoProduit } from "@planner/components/brand/logo";
import { Icon } from "@planner/components/icon";
import { NOM_AGENCE, NOM_PRODUIT } from "@planner/lib/constants";
import {
  GROUPES_ROUTES,
  routeActive,
  routesBarreLaterale,
  type RouteDef,
} from "@planner/lib/routes";
import { cn } from "@planner/lib/utils";

interface SidebarProps {
  role: Role;
  /** Tiroir mobile : appelé au clic sur un lien. */
  onNavigate?: () => void;
  /** Tiroir mobile : affiche un bouton de fermeture. */
  onClose?: () => void;
}

export function Sidebar({ role, onNavigate, onClose }: SidebarProps) {
  const chemin = usePathname();
  const active = routeActive(chemin, role);
  const visibles = routesBarreLaterale(role);

  return (
    <nav
      className="flex h-full flex-col bg-sidebar text-sidebar-foreground"
      style={{
        paddingTop: "max(1.25rem, env(safe-area-inset-top))",
        paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
      }}
      aria-label="Navigation principale"
    >
      <div className="flex shrink-0 items-start justify-between gap-2 px-3.5 pb-5">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex flex-col gap-2 rounded-[12px] px-2.5 pt-1 pb-1.5"
          aria-label={`${NOM_AGENCE} ${NOM_PRODUIT} : tableau de bord`}
        >
          <LogoProduit tone="dark" size={34} />
          <span className="text-[11px] leading-snug font-semibold text-navy-300">
            Préparer, faire valider, publier.
          </span>
        </Link>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le menu"
            className="flex size-10 shrink-0 items-center justify-center rounded-[12px] text-navy-300 transition-colors hover:bg-navy-600 hover:text-white"
          >
            <Icon name="X" className="size-5" />
          </button>
        )}
      </div>

      {/* Seule cette zone défile. */}
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-3.5 pb-3 [scrollbar-color:#2F4470_transparent] [scrollbar-width:thin]">
        {GROUPES_ROUTES.map((groupe) => {
          const entrees = visibles.filter((r) => r.groupe === groupe.id);
          if (entrees.length === 0) return null;
          return (
            <div key={groupe.id} className="flex flex-col gap-1">
              <p className="px-3 pb-1 text-[11px] font-bold tracking-[0.08em] text-navy-400 uppercase">
                {groupe.libelle}
              </p>
              <ul className="flex flex-col gap-1">
                {entrees.map((entree) => (
                  <LienBarreLaterale
                    key={entree.href}
                    entree={entree}
                    actif={active?.href === entree.href}
                    onClick={onNavigate}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

function LienBarreLaterale({
  entree,
  actif,
  onClick,
}: {
  entree: RouteDef;
  actif: boolean;
  onClick?: () => void;
}) {
  return (
    <li>
      <Link
        href={entree.href}
        onClick={onClick}
        aria-current={actif ? "page" : undefined}
        className={cn(
          "group/lien flex h-10 items-center gap-3 rounded-[12px] px-3 text-sm font-semibold transition-colors",
          actif
            ? "bg-navy-600 text-white"
            : "text-sidebar-foreground hover:bg-navy-600/70 hover:text-white",
        )}
        style={{ ["--focus-ring" as string]: "#ffffff" }}
      >
        <Icon
          name={entree.icone}
          className={cn(
            "size-[18px] shrink-0 transition-colors",
            actif ? "text-coral-400" : "text-navy-300 group-hover/lien:text-white",
          )}
        />
        <span className="flex-1 truncate">{entree.libelle}</span>
        {actif && (
          <span aria-hidden="true" className="h-[18px] w-1 shrink-0 rounded-full bg-coral-400" />
        )}
      </Link>
    </li>
  );
}
