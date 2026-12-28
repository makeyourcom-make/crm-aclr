/** « Créer avec Claude » (contrat, section 94) : les créations pas encore finies. */
import { ChevronRight, History } from "lucide-react";
import Link from "next/link";

import { CarteSection } from "@planner/components/commun/carte-section";
import type { mesCreations } from "@planner/lib/creation";
import { SOUHAITS } from "@planner/lib/creation/regles";

const ETATS: Record<string, string> = { demande: "Claude va répondre", en_cours: "Claude y travaille", a_relire: "À regarder" };

export function MesCreations({ creations }: { creations: Awaited<ReturnType<typeof mesCreations>> }) {
  if (creations.length === 0) return null;
  return (
    <CarteSection titre="En cours" icone={History} teinte="navy" description="Reprends où tu en étais.">
      <ul className="flex flex-col gap-2">
        {creations.map((c) => (
          <li key={c.id}>
            <Link href={`/planner/publications/creer/${c.id}`} className="flex min-h-14 min-w-0 items-center gap-3 rounded-[14px] border border-border px-3.5 py-2.5 hover:bg-muted">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-foreground">{c.debut}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {c.client} · {SOUHAITS[c.souhait].libelle}
                </span>
              </span>
              <span className="shrink-0 text-xs font-bold text-foreground">{ETATS[c.etat]}</span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </CarteSection>
  );
}
