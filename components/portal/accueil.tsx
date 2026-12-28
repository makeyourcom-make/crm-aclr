/** Blocs de l'« Accueil » de l'espace client. Composants serveur. */
import { ChevronRight, FileText, ImageIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import type { LigneAccueil } from "@/lib/portal-accueil";
import { cn } from "@/lib/utils";
import { sansOptimisation } from "@planner/lib/images";

export function LignesAccueil({ lignes }: { lignes: readonly LigneAccueil[] }) {
  return (
    <ul className="-my-1 flex flex-col divide-y divide-border">
      {lignes.map((l) => (
        <li key={l.id}>
          {l.href ? (
            <Link
              href={l.href}
              className="-mx-2 flex items-center gap-3 rounded-[12px] px-2 py-3 outline-none hover:bg-muted focus-visible:ring-4 focus-visible:ring-navy-100"
            >
              <Contenu ligne={l} />
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          ) : (
            <div className="flex items-center gap-3 py-3">
              <Contenu ligne={l} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Contenu({ ligne: l }: { ligne: LigneAccueil }) {
  const Icone = l.detail.endsWith("Article de blog") ? FileText : ImageIcon;
  return (
    <>
      <span className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-muted text-muted-foreground">
        {l.vignette ? (
          <Image src={l.vignette} alt="" fill sizes="56px" className="object-cover" unoptimized={sansOptimisation(l.vignette)} />
        ) : (
          <Icone aria-hidden="true" className="size-5" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-muted-foreground">{l.quand}</span>
        <span className="line-clamp-2 text-sm font-semibold break-words">{l.titre}</span>
        <span className="block text-xs text-muted-foreground">
          {l.detail}
          {l.note && <span className="font-semibold text-[#8a6100]"> · {l.note}</span>}
        </span>
      </span>
    </>
  );
}

/** Le lien au bas d'un bloc, assez haut pour le doigt. */
export function LienBloc({ href, principal = false, children }: { href: string; principal?: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex min-h-11 w-full items-center justify-center rounded-[12px] px-4 text-sm font-bold outline-none focus-visible:ring-4 focus-visible:ring-navy-100 sm:w-auto",
        principal ? "bg-foreground text-background hover:bg-foreground/90" : "border border-border hover:bg-muted",
      )}
    >
      {children}
    </Link>
  );
}

/** La place d'un bloc pendant sa lecture. */
export function BlocEnLecture({ children }: { children: string }) {
  return (
    <p role="status" className="rounded-[20px] border border-border bg-card p-5 text-sm text-muted-foreground motion-safe:animate-pulse">
      {children}
    </p>
  );
}
