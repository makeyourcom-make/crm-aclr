"use client";

import { useState } from "react";

import type { Role } from "@myc/planner-prisma";

import { Icon } from "@planner/components/icon";
import { Sidebar } from "@planner/components/layout/sidebar";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@planner/components/ui/sheet";

/** Classes du tiroir mobile qui accueille la barre latérale navy. */
export const CLASSES_TIROIR =
  "gap-0 border-r-0 bg-sidebar p-0 text-sidebar-foreground data-[side=left]:w-[min(85vw,19rem)]";

/** Bouton « menu » de la barre du haut (téléphone) et son tiroir. */
export function MobileNav({ role }: { role: Role }) {
  const [ouvert, setOuvert] = useState(false);

  return (
    <Sheet open={ouvert} onOpenChange={setOuvert}>
      <SheetTrigger
        className="relative flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-border bg-card text-foreground shadow-[0_1px_2px_rgba(14,25,54,0.04)] transition-colors hover:border-border-strong md:hidden"
        aria-label="Ouvrir le menu"
      >
        <Icon name="Menu" className="size-5" />
      </SheetTrigger>
      <SheetContent side="left" showCloseButton={false} className={CLASSES_TIROIR}>
        <SheetHeader className="sr-only">
          <SheetTitle>Menu</SheetTitle>
        </SheetHeader>
        <Sidebar
          role={role}
          onNavigate={() => setOuvert(false)}
          onClose={() => setOuvert(false)}
        />
      </SheetContent>
    </Sheet>
  );
}
