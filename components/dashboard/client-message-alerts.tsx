"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { resolveClientMessage } from "@/app/(app)/client-messages-actions";

export interface ClientMessageAlertItem {
  id: string;
  raisonSociale: string;
  prospectId: string;
  message: string;
  numero: string | null;
  createdAtLabel: string;
}

export function ClientMessageAlerts({
  items,
}: {
  items: ClientMessageAlertItem[];
}) {
  const [list, setList] = useState(items);
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (list.length === 0) return null;

  const done = (id: string) => {
    setBusyId(id);
    start(async () => {
      const r = await resolveClientMessage(id);
      if (r.ok) setList((l) => l.filter((x) => x.id !== id));
      setBusyId(null);
    });
  };

  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-info-300 bg-info-50 p-4">
      <span className="text-sm font-bold uppercase tracking-wide text-info-700">
        Question{list.length > 1 ? "s" : ""} client{list.length > 1 ? "s" : ""} (
        {list.length})
      </span>
      {list.map((it) => (
        <div
          key={it.id}
          className="flex flex-col gap-2 rounded-[12px] border border-info-200 bg-white p-3 sm:flex-row sm:items-start sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-sm">
              <Link
                href={`/prospects/${it.prospectId}`}
                className="font-semibold text-info-800 underline-offset-2 hover:underline"
              >
                {it.raisonSociale}
              </Link>
              {it.numero ? ` — contrat ${it.numero}` : ""}
            </p>
            <p className="whitespace-pre-wrap text-sm text-foreground">
              « {it.message} »
            </p>
            <p className="text-xs text-muted-foreground">{it.createdAtLabel}</p>
          </div>
          <button
            type="button"
            disabled={pending && busyId === it.id}
            onClick={() => done(it.id)}
            className="shrink-0 rounded-[10px] bg-foreground px-3 py-1.5 text-xs font-semibold text-background disabled:opacity-60"
          >
            Marquer traité
          </button>
        </div>
      ))}
    </div>
  );
}
