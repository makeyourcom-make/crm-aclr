"use client";

/**
 * « Ce qui reste à faire » : on coche ici, sans quitter la fiche. Mêmes actions
 * serveur que le planning et le tableau des projets (droits vérifiés là-bas).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { setTacheStatut } from "@/app/(app)/dossiers/planning/actions";
import { moveDossierStatut } from "@/app/(app)/dossiers/actions";
import { ajouterTacheFiche } from "@/app/(app)/prospects/fiche-actions";
import { fmtDayMonth } from "@/components/prospects/zurich-format";
import type { TacheFiche } from "@/lib/queries/fiche-taches";
import { cn } from "@/lib/utils";

const VISIBLES = 6;
const LIEN = "text-[13px] font-bold text-info-700 hover:underline";
const CHAMP = "h-10 min-w-0 rounded-[10px] border border-border-strong bg-card px-3 text-sm font-medium outline-none focus-visible:border-info-500 focus-visible:ring-3 focus-visible:ring-info-500/25";

export function ResteAFaire({
  prospectId,
  taches,
  aujourdhui,
  montrerQui,
}: {
  prospectId: string;
  taches: TacheFiche[];
  /** AAAA-MM-JJ, jour suisse. */
  aujourdhui: string;
  montrerQui: boolean;
}) {
  const router = useRouter();
  const [tout, setTout] = useState(false);
  const [coches, setCoches] = useState<Record<string, boolean>>({});
  const [ajout, setAjout] = useState(false);
  const [titre, setTitre] = useState("");
  const [date, setDate] = useState(aujourdhui);
  const [enCours, demarrer] = useTransition();

  const cocher = (t: TacheFiche, fait: boolean) => {
    setCoches((c) => ({ ...c, [t.id]: fait }));
    demarrer(async () => {
      // Décocher rend l'état d'avant ; si la page a été rechargée depuis, « à faire ».
      const avant = t.fait ? "A_FAIRE" : t.statut;
      const r = await (t.sorte === "tache"
        ? setTacheStatut(t.id, (fait ? "FAIT" : avant) as Parameters<typeof setTacheStatut>[1])
        : moveDossierStatut({ dossierId: t.id, newStatut: fait ? "TERMINE" : avant })
      ).catch(() => ({ ok: false, error: "Enregistrement impossible. Réessaie." }));
      if (!r.ok) toast.error(r.error ?? "Échec.");
      router.refresh();
      setCoches((c) => Object.fromEntries(Object.entries(c).filter(([id]) => id !== t.id)));
    });
  };

  const ajouter = (e: React.FormEvent) => {
    e.preventDefault();
    demarrer(async () => {
      const r = await ajouterTacheFiche({ prospectId, titre, date }).catch(() => ({ ok: false, error: "Enregistrement impossible. Réessaie." }));
      if (!r.ok) return void toast.error(r.error ?? "Échec.");
      toast.success("Tâche ajoutée.");
      setTitre("");
      setAjout(false);
      router.refresh();
    });
  };

  const vues = tout ? taches : taches.slice(0, VISIBLES);
  return (
    <div className="flex flex-col gap-3">
      {taches.length === 0 ? (
        <p className="text-[13px] font-semibold text-muted-foreground">Rien de prévu dans le mois qui vient.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {vues.map((t) => {
            const fait = coches[t.id] ?? t.fait;
            const infos = [t.sorte === "projet" && "Projet", t.etat, montrerQui && t.qui].filter(Boolean).join(" · ");
            return (
              <li key={t.id} className="flex items-start gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={fait}
                  disabled={!t.modifiable || enCours}
                  onChange={(e) => cocher(t, e.target.checked)}
                  aria-label={fait ? `Remettre à faire : ${t.titre}` : `Marquer comme fait : ${t.titre}`}
                  className="mt-0.5 size-[18px] shrink-0 cursor-pointer accent-win-700 disabled:cursor-default"
                />
                <div className="min-w-0 flex-1">
                  <Link href={t.href} className={cn("leading-snug font-semibold break-words hover:underline", fait && "text-muted-foreground line-through")}>
                    {t.titre}
                  </Link>
                  {(t.demande || infos) && (
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      {t.demande && <span className="rounded-full bg-gold-50 px-2 py-0.5 text-[11px] font-bold text-gold-700">Demande du client</span>}
                      {infos}
                    </p>
                  )}
                </div>
                {t.date && (
                  <span className={cn("shrink-0 text-[13px] font-semibold tabular-nums", t.retard && !fait ? "text-alert-700" : "text-muted-foreground")}>
                    {t.date === aujourdhui ? "aujourd'hui" : `${fmtDayMonth(t.date)}${t.retard && !fait ? " · en retard" : ""}`}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {!ajout && (
          <button type="button" onClick={() => setAjout(true)} className={LIEN}>
            + Ajouter une tâche
          </button>
        )}
        {taches.length > VISIBLES && (
          <button type="button" onClick={() => setTout((v) => !v)} className={LIEN}>
            {tout ? "Réduire" : `Voir les ${taches.length} lignes`}
          </button>
        )}
      </div>
      {ajout && (
        <form onSubmit={ajouter} className="flex flex-wrap gap-2">
          <input autoFocus value={titre} onChange={(e) => setTitre(e.target.value)} maxLength={200} placeholder="Quoi faire ?" aria-label="Tâche à ajouter" className={cn(CHAMP, "flex-[1_1_200px]")} />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Pour le" className={CHAMP} />
          <button type="submit" disabled={enCours || !titre.trim() || !date} className="h-10 rounded-[10px] bg-navy-700 px-3 text-[13px] font-bold text-white hover:bg-navy-600 disabled:opacity-50">
            Ajouter
          </button>
          <button type="button" onClick={() => setAjout(false)} className="h-10 px-2 text-[13px] font-bold text-muted-foreground hover:text-foreground">
            Annuler
          </button>
        </form>
      )}
    </div>
  );
}
