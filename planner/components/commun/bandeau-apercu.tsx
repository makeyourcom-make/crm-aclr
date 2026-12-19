/**
 * Bandeau de l'aperçu « Voir comme » (contrat, section 21) : rappelle à
 * l'administrateur qu'il regarde le Planner comme quelqu'un d'autre, en lecture
 * seule, et lui permet de revenir à son compte. Flottant, en bas : la page
 * elle-même reste exactement celle que voit la personne. Rien hors aperçu.
 */
import { Eye, Undo2 } from "lucide-react";

import { quitterApercu } from "@/app/(app)/planner/equipe/actions";
import { AccordApercu } from "@planner/components/commun/accord-apercu";
import { LIBELLES_ROLE } from "@planner/lib/labels";
import { apercuCourant } from "@planner/lib/session";
import { cn } from "@planner/lib/utils";

export async function BandeauApercu({
  auDessusDesOnglets = false,
}: {
  /** Écrans de l'équipe : sur téléphone, laisser la place de la barre d'onglets. */
  auDessusDesOnglets?: boolean;
}) {
  const apercu = await apercuCourant();
  if (!apercu) return <AccordApercu cibleId="" />;

  return (
    <>
      <AccordApercu cibleId={apercu.cible.id} />
      {/* Réserve la place du bandeau en bas de page : il ne cache pas la dernière ligne. */}
      <div aria-hidden="true" className="h-28 md:h-20" />
      <div
        role="status"
        className={cn(
          "pointer-events-none fixed inset-x-0 z-[70] flex justify-center px-3",
          auDessusDesOnglets
            ? "bottom-[calc(6rem+env(safe-area-inset-bottom))] md:bottom-5"
            : "bottom-[calc(1rem+env(safe-area-inset-bottom))] md:bottom-5",
        )}
      >
        <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-[18px] bg-navy-700 px-4 py-3 text-white shadow-[0_14px_40px_rgba(14,25,54,0.35)] ring-1 ring-white/10">
          <p className="flex min-w-0 items-center gap-2.5 text-sm leading-snug font-medium">
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-gold-500 text-navy-700">
              <Eye aria-hidden="true" className="size-[18px]" />
            </span>
            <span className="min-w-0">
              Tu vois le Planner comme{" "}
              <strong className="font-extrabold">{apercu.cible.nom}</strong>{" "}
              <span className="text-white/70">
                ({LIBELLES_ROLE[apercu.cible.role].toLowerCase()})
              </span>
              <span className="text-white/70"> · lecture seule</span>
            </span>
          </p>
          <form action={quitterApercu}>
            <button
              type="submit"
              className="inline-flex h-9 items-center gap-1.5 rounded-[12px] bg-white px-3.5 text-sm font-bold text-navy-700 transition-colors outline-none hover:bg-navy-50 focus-visible:ring-3 focus-visible:ring-white/60"
            >
              <Undo2 aria-hidden="true" className="size-4" />
              Revenir à mon compte
            </button>
          </form>
        </div>
      </div>
    </>
  );
}
