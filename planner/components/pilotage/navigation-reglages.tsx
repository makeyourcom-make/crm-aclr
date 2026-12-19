/**
 * Sections des réglages : six liens (l'adresse porte la section, la page se
 * recharge côté serveur). Deux colonnes sur téléphone, une rangée au-delà.
 * Composant serveur.
 */
import { Activity, Database, HeartPulse, Mail, Plug, Send, type LucideIcon } from "lucide-react";
import Link from "next/link";

import {
  LIBELLES_SECTION,
  lienReglages,
  SECTIONS_REGLAGES,
  type SectionReglages,
} from "@planner/lib/pilotage/liens";
import { cn } from "@planner/lib/utils";

const ICONES: Record<SectionReglages, LucideIcon> = {
  publication: Send,
  emails: Mail,
  connecteur: Plug,
  systeme: HeartPulse,
  activite: Activity,
  donnees: Database,
};

export function NavigationReglages({ active }: { active: SectionReglages }) {
  return (
    <nav aria-label="Sections des réglages" className="mb-5">
      <ul className="grid grid-cols-2 gap-1.5 rounded-[16px] border border-border bg-card p-1.5 sm:inline-flex">
        {SECTIONS_REGLAGES.map((section) => {
          const Icone = ICONES[section];
          const courante = section === active;
          return (
            <li key={section} className="flex min-w-0">
              <Link
                href={lienReglages(section)}
                aria-current={courante ? "page" : undefined}
                className={cn(
                  "flex min-h-11 w-full items-center justify-center gap-2 rounded-[11px] px-3.5 text-[13px] font-bold outline-none transition-colors focus-visible:ring-4 focus-visible:ring-navy-100 sm:justify-start",
                  courante
                    ? "bg-navy-700 text-white"
                    : "text-muted-foreground hover:bg-navy-50 hover:text-foreground",
                )}
              >
                <Icone aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate">{LIBELLES_SECTION[section]}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
