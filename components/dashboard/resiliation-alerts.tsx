"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { resolveResiliation } from "@/app/(app)/contrats/resiliation-actions";

export interface ResiliationAlertItem {
  id: string;
  raisonSociale: string;
  numero: string;
  prospectId: string;
  createdAtLabel: string;
  messageClient: string | null;
}

export function ResiliationAlerts({ items }: { items: ResiliationAlertItem[] }) {
  const [list, setList] = useState(items);
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (list.length === 0) return null;

  const act = (id: string, decision: "TRAITEE" | "REFUSEE") => {
    setBusyId(id);
    start(async () => {
      const r = await resolveResiliation(id, decision);
      if (r.ok) setList((l) => l.filter((x) => x.id !== id));
      setBusyId(null);
    });
  };

  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-red-300 bg-red-50 p-4">
      <div className="flex items-center gap-2">
        <span className="text-sm font-bold uppercase tracking-wide text-red-700">
          Demande{list.length > 1 ? "s" : ""} de résiliation ({list.length})
        </span>
      </div>
      {list.map((it) => (
        <div
          key={it.id}
          className="flex flex-col gap-2 rounded-[12px] border border-red-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-sm">
              <Link
                href={`/prospects/${it.prospectId}`}
                className="font-semibold text-red-800 underline-offset-2 hover:underline"
              >
                {it.raisonSociale}
              </Link>{" "}
              demande la résiliation du contrat{" "}
              <span className="font-medium">{it.numero}</span>.
            </p>
            <p className="text-xs text-muted-foreground">
              {it.createdAtLabel}
              {it.messageClient ? ` — « ${it.messageClient} »` : ""}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled={pending && busyId === it.id}
              onClick={() => act(it.id, "TRAITEE")}
              className="rounded-[10px] bg-foreground px-3 py-1.5 text-xs font-semibold text-background disabled:opacity-60"
            >
              Marquer traité
            </button>
            <button
              type="button"
              disabled={pending && busyId === it.id}
              onClick={() => act(it.id, "REFUSEE")}
              className="rounded-[10px] border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:opacity-60"
            >
              Refuser
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
