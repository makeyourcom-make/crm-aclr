"use client";

/**
 * Factures de la fiche : cinq lignes, celles à encaisser d'abord, et une année à
 * la fois. Un client de dix ans garde ainsi une fiche courte.
 */
import { useState } from "react";

import { DocumentPreviewButton } from "@/components/common/document-preview-button";
import { cn } from "@/lib/utils";

import { Filtre, VOIR_PLUS } from "./pastilles";

export interface FactureFiche {
  id: string;
  numero: string;
  annee: number;
  libelleStatut: string;
  couleurStatut: string;
  detail: string;
  montant: string;
  aEncaisser: boolean;
}

const VISIBLES = 5;

/** `factures` : de la plus récente à la plus ancienne. */
export function FacturesFiche({ factures }: { factures: FactureFiche[] }) {
  const [vue, setVue] = useState<"dernieres" | "dues" | number>("dernieres");
  const [tout, setTout] = useState(false);
  const choisir = (v: typeof vue) => {
    setVue(v);
    setTout(false);
  };

  const dues = factures.filter((f) => f.aEncaisser);
  const annees = [...new Set(factures.map((f) => f.annee))].sort((a, b) => b - a);
  const liste =
    vue === "dernieres"
      ? [...dues, ...factures.filter((f) => !f.aEncaisser)].slice(0, Math.max(VISIBLES, dues.length))
      : vue === "dues"
        ? dues
        : factures.filter((f) => f.annee === vue);
  const vues = tout ? liste : liste.slice(0, VISIBLES);

  return (
    <div className="flex flex-col gap-3">
      {factures.length > VISIBLES && (
        <div className="flex flex-wrap gap-1.5">
          <Filtre actif={vue === "dernieres"} onClick={() => choisir("dernieres")}>
            Les dernières
          </Filtre>
          <Filtre actif={vue === "dues"} onClick={() => choisir("dues")}>
            À encaisser {dues.length}
          </Filtre>
          <select
            aria-label="Choisir une année"
            value={typeof vue === "number" ? vue : ""}
            onChange={(e) => choisir(e.target.value ? Number(e.target.value) : "dernieres")}
            className={cn("h-9 rounded-full px-3 text-[13px] font-bold", typeof vue === "number" ? "bg-navy-700 text-white" : "bg-navy-50 text-foreground")}
          >
            <option value="">Par année</option>
            {annees.map((a) => (
              <option key={a} value={a}>
                {a} ({factures.filter((f) => f.annee === a).length})
              </option>
            ))}
          </select>
        </div>
      )}
      {vues.length === 0 ? (
        <p className="text-[13px] font-semibold text-muted-foreground">Rien à encaisser.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {vues.map((f) => (
            <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 @2xl/fiche:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto_auto]">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-[13px] font-extrabold">{f.numero}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", f.couleurStatut)}>{f.libelleStatut}</span>
              </span>
              <span className="text-xs font-semibold text-muted-foreground @max-2xl/fiche:order-3">{f.detail}</span>
              <span className="text-right font-display text-[15px] font-extrabold tabular-nums">{f.montant}</span>
              <span className="justify-self-end @max-2xl/fiche:order-4">
                <DocumentPreviewButton url={`/api/factures-clients/${f.id}/pdf`} filename={`${f.numero}.pdf`} label="Voir" className="h-9 rounded-[10px] px-3 text-xs" />
              </span>
            </li>
          ))}
        </ul>
      )}
      {liste.length > VISIBLES && (
        <button type="button" onClick={() => setTout((v) => !v)} className={VOIR_PLUS}>
          {tout ? "Réduire" : `Voir les ${liste.length} factures${typeof vue === "number" ? ` de ${vue}` : ""}`}
        </button>
      )}
    </div>
  );
}
