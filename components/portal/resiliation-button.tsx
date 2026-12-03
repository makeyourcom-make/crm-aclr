"use client";

import { useState, useTransition } from "react";

import { requestResiliationAction } from "@/app/(portail)/espace-client/actions";

export function ResiliationButton({
  contractId,
  alreadyPending,
}: {
  contractId: string;
  alreadyPending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(alreadyPending);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (done) {
    return (
      <p className="rounded-[10px] bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
        Une demande de résiliation est en cours de traitement. Nous revenons
        vers vous rapidement.
      </p>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-[10px] border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100"
      >
        Demande de résiliation
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-[12px] border border-border p-4">
      <p className="text-sm font-medium">Demander la résiliation de ce contrat</p>
      <p className="text-xs text-muted-foreground">
        Votre demande sera transmise à notre équipe, qui vous recontactera. Le
        contrat n&apos;est pas résilié automatiquement.
      </p>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder="Motif (facultatif)"
        rows={3}
        className="w-full rounded-[10px] border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground/40"
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await requestResiliationAction(contractId, message);
              if (r?.error) setError(r.error);
              else setDone(true);
            })
          }
          className="rounded-[10px] bg-red-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Envoi…" : "Confirmer la demande"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-[10px] border border-border px-4 py-2.5 text-sm"
        >
          Annuler
        </button>
      </div>
    </div>
  );
}
