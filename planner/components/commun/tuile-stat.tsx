/**
 * Tuile de chiffre (gabarit du CRM) : tuile d'icône + libellé, gros chiffre en
 * Bricolage, sous-texte. Cliquable si `href`.
 *
 *   <TuileStat libelle="À valider" valeur={3} teinte="or" icone={Hourglass}
 *              detail="par les clients" href="/planner/publications?etat=attente" />
 *
 * Utilisable côté serveur.
 */
import { ArrowUpRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { TEINTES, type Teinte } from "@planner/components/commun/teintes";
import { formatNombre } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

export interface TuileStatProps {
  libelle: string;
  /** Un nombre est mis au format suisse ; une chaîne est affichée telle quelle. */
  valeur: ReactNode;
  detail?: ReactNode;
  teinte?: Teinte;
  icone?: LucideIcon;
  href?: string;
  className?: string;
}

export function TuileStat({
  libelle,
  valeur,
  detail,
  teinte = "navy",
  icone: Icone,
  href,
  className,
}: TuileStatProps) {
  const t = TEINTES[teinte] ?? TEINTES.navy;
  const affiche = typeof valeur === "number" ? formatNombre(valeur) : valeur;

  const contenu = (
    <>
      <div className="flex items-center gap-2.5">
        {Icone && (
          <span
            aria-hidden="true"
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-[12px]",
              t.fond,
              t.texte,
            )}
          >
            <Icone className="size-[18px]" strokeWidth={2} />
          </span>
        )}
        <span className="min-w-0 flex-1 text-[13px] leading-tight font-bold text-muted-foreground">
          {libelle}
        </span>
        {href && (
          <ArrowUpRight
            aria-hidden="true"
            className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
          />
        )}
      </div>
      <div className="score-number text-[32px] break-words text-foreground sm:text-[38px]">
        {affiche}
      </div>
      {detail && <div className="text-xs font-semibold text-muted-foreground">{detail}</div>}
    </>
  );

  const base =
    "group flex min-w-0 flex-col gap-2.5 rounded-[16px] border border-border bg-card p-4 text-card-foreground shadow-[0_1px_2px_rgba(14,25,54,0.04)]";

  if (href) {
    return (
      <Link
        href={href}
        className={cn(
          base,
          "transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-arena",
          className,
        )}
      >
        {contenu}
      </Link>
    );
  }
  return <div className={cn(base, className)}>{contenu}</div>;
}
