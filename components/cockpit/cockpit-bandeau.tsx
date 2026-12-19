/**
 * Bandeau du dashboard (admin) : les 3 priorités du jour du Cockpit et le
 * lien vers la vue 360. Chargé en streaming (Suspense) pour ne pas ralentir
 * le dashboard ; n'affiche rien si le cockpit ne répond pas.
 */
import { Gauge } from "lucide-react";
import Link from "next/link";

import { chargerCockpit } from "@/lib/cockpit";

const PASTILLE = {
  urgent: "bg-[#c8323a]",
  important: "bg-[#e8a317]",
  info: "bg-[#5b7cc4]",
} as const;

export async function CockpitBandeau({ userId }: { userId: string }) {
  const c = await chargerCockpit(userId).catch(() => null);
  if (!c) return null;
  const urgentes = c.priorites.filter((p) => p.gravite === "urgent").length;
  const top = c.priorites.slice(0, 3);
  return (
    <section
      aria-label="Priorités du jour"
      className="flex flex-col gap-3 rounded-[20px] border border-border bg-card p-4 shadow-arena sm:flex-row sm:items-center sm:justify-between sm:p-5"
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Gauge className="size-4" aria-hidden="true" />
          {c.priorites.length === 0
            ? "Cockpit : rien d'urgent aujourd'hui"
            : `Cockpit : ${c.priorites.length} point${c.priorites.length > 1 ? "s" : ""} à regarder${urgentes ? ` dont ${urgentes} urgent${urgentes > 1 ? "s" : ""}` : ""}`}
        </p>
        {top.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {top.map((p, i) => (
              <li key={i} className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`size-2 shrink-0 rounded-full ${PASTILLE[p.gravite]}`}
                />
                <Link href={p.href} className="truncate hover:underline">
                  {p.texte}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Link
        href="/cockpit"
        className="shrink-0 self-start rounded-[12px] bg-navy-700 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-600 sm:self-center"
      >
        Ouvrir le Cockpit
      </Link>
    </section>
  );
}
