import Link from "next/link";

import { cn } from "@/lib/utils";

/** Un choix en haut d'une page de l'espace client (une entité, une liste). `nombre` : ce qui attend le client. */
export function Pastille({
  href,
  actif,
  nombre = 0,
  children,
}: {
  href: string;
  actif: boolean;
  nombre?: number;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={actif ? "true" : undefined}
      className={cn(
        "inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold outline-none focus-visible:ring-4 focus-visible:ring-navy-100",
        actif ? "bg-foreground text-background" : "border border-border bg-card hover:bg-muted",
      )}
    >
      {children}
      {nombre > 0 && (
        <span className="rounded-full bg-[#e95256] px-1.5 text-xs font-bold text-white">
          {nombre}
          <span className="sr-only"> en attente de votre réponse</span>
        </span>
      )}
    </Link>
  );
}
