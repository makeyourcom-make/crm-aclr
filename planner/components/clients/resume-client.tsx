/**
 * « Ce qui tourne » sous le nom du client (contrat, section 68) : une phrase et une
 * pastille par activité. Vert : en place ; or : en place, à surveiller ; gris : pas
 * en place, un clic ouvre l'onglet où le régler. Équipe seulement.
 */
import Link from "next/link";

import type { EtatPoint, Resume } from "@planner/lib/resume-client/regles";
import { cn } from "@planner/lib/utils";

const STYLE: Record<EtatPoint, string> = {
  actif: "border-win-500/25 bg-win-50 text-win-700",
  partiel: "border-gold-500/30 bg-gold-50 text-gold-700",
  absent: "border-border bg-navy-50/60 text-muted-foreground",
};
const PUCE: Record<EtatPoint, string> = { actif: "bg-win-500", partiel: "bg-gold-500", absent: "bg-navy-300" };
const LIBELLE_ETAT: Record<EtatPoint, string> = { actif: "en place", partiel: "à surveiller", absent: "pas en place" };

export function ResumeClient({ marqueId, resume }: { marqueId: string; resume: Resume }) {
  return (
    <section aria-label="Ce qui tourne pour ce client" className="-mt-2 mb-5 flex flex-col gap-2.5">
      <p className="text-sm leading-relaxed text-foreground">{resume.phrase}</p>
      <ul className="flex flex-wrap gap-1.5">
        {resume.points.map((p) => (
          <li key={p.cle}>
            <Link
              href={`/planner/clients/${marqueId}?onglet=${p.onglet}`}
              title={`${p.titre} : ${LIBELLE_ETAT[p.etat]}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs leading-none transition-colors hover:border-foreground/30",
                STYLE[p.etat],
              )}
            >
              <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", PUCE[p.etat])} />
              <span className="font-bold">{p.titre}</span>
              <span>· {p.detail}</span>
              <span className="sr-only">({LIBELLE_ETAT[p.etat]})</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
