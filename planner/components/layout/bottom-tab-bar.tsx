"use client";

/**
 * Barre d'onglets du bas, visible uniquement sur téléphone (`md:hidden`) :
 * Accueil · Calendrier · NOUVELLE (bouton coral surélevé) · Publications ·
 * Menu (ouvre la barre latérale complète).
 * Tient compte de la zone sûre des téléphones (env(safe-area-inset-bottom)).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import type { Role } from "@myc/planner-prisma";

import { Icon, type NomIcone } from "@planner/components/icon";
import { CLASSES_TIROIR } from "@planner/components/layout/mobile-nav";
import { Sidebar } from "@planner/components/layout/sidebar";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@planner/components/ui/sheet";
import { cn } from "@planner/lib/utils";

interface Onglet {
  href: string;
  libelle: string;
  icone: NomIcone;
}

const ONGLETS_GAUCHE: Onglet[] = [
  { href: "/", libelle: "Accueil", icone: "LayoutDashboard" },
  { href: "/planner/clients", libelle: "Clients", icone: "Building2" },
];

const ONGLET_CENTRAL: Onglet = {
  href: "/planner/publications/nouvelle",
  libelle: "Nouvelle",
  icone: "Plus",
};

const ONGLETS_DROITE: Onglet[] = [
  { href: "/planner/publications", libelle: "Publications", icone: "Send" },
];

export function BottomTabBar({ role }: { role: Role }) {
  const chemin = usePathname();
  const [menuOuvert, setMenuOuvert] = useState(false);

  const centralActif = chemin === ONGLET_CENTRAL.href;
  const estActif = (href: string) => {
    if (href === "/") return chemin === "/";
    if (href === "/planner/publications") {
      return chemin === href || (chemin.startsWith(`${href}/`) && !centralActif);
    }
    return chemin === href || chemin.startsWith(`${href}/`);
  };

  return (
    <>
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 shadow-[0_-8px_24px_rgba(14,25,54,0.06)] backdrop-blur-md md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Navigation rapide"
      >
        <div className="mx-auto flex h-16 max-w-lg items-stretch px-1">
          {ONGLETS_GAUCHE.map((o) => (
            <LienOnglet key={o.href} onglet={o} actif={estActif(o.href)} />
          ))}

          {/* Onglet central : nouvelle publication, bouton coral surélevé. */}
          <Link
            href={ONGLET_CENTRAL.href}
            aria-current={centralActif ? "page" : undefined}
            aria-label="Nouvelle publication"
            className="group relative flex min-w-0 flex-1 flex-col items-center justify-end gap-1 pb-2 text-[11px] font-bold text-foreground"
          >
            <span
              aria-hidden="true"
              className={cn(
                "absolute -top-5 flex size-14 items-center justify-center rounded-full bg-gradient-coral text-white shadow-[0_10px_24px_rgba(233,82,86,0.45)] ring-4 ring-card transition-transform duration-150 group-active:scale-95",
                centralActif && "ring-coral-100",
              )}
            >
              <Icon name={ONGLET_CENTRAL.icone} className="size-6" />
            </span>
            <span className={cn(centralActif && "text-coral-600")}>{ONGLET_CENTRAL.libelle}</span>
          </Link>

          {ONGLETS_DROITE.map((o) => (
            <LienOnglet key={o.href} onglet={o} actif={estActif(o.href)} />
          ))}

          <button
            type="button"
            onClick={() => setMenuOuvert(true)}
            className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Ouvrir le menu"
          >
            <span className="flex h-7 w-12 items-center justify-center rounded-full">
              <Icon name="Menu" className="size-5" />
            </span>
            Menu
          </button>
        </div>
      </nav>

      <Sheet open={menuOuvert} onOpenChange={setMenuOuvert}>
        <SheetContent side="left" showCloseButton={false} className={CLASSES_TIROIR}>
          <SheetHeader className="sr-only">
            <SheetTitle>Menu</SheetTitle>
          </SheetHeader>
          <Sidebar
            role={role}
            onNavigate={() => setMenuOuvert(false)}
            onClose={() => setMenuOuvert(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function LienOnglet({ onglet, actif }: { onglet: Onglet; actif: boolean }) {
  return (
    <Link
      href={onglet.href}
      aria-current={actif ? "page" : undefined}
      className={cn(
        "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors",
        actif ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <span
        className={cn(
          "relative flex h-7 w-12 items-center justify-center rounded-full transition-colors",
          actif && "bg-navy-50",
        )}
      >
        <Icon name={onglet.icone} className={cn("size-5", actif && "text-coral-600")} />
      </span>
      <span className="max-w-full truncate px-0.5">{onglet.libelle}</span>
    </Link>
  );
}
