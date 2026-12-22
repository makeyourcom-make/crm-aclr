"use client";

import { useState, useTransition } from "react";

import { sendClientQuestion } from "@/app/(portail)/espace-client/actions";
import { ChoixSociete } from "@/components/portal/choix-societe";

export function QuestionForm({
  entreprises,
  readOnly,
}: {
  /** Une seule : la question n'est pas posée. */
  entreprises: { id: string; nom: string }[];
  readOnly: boolean;
}) {
  const [societe, setSociete] = useState(entreprises.length === 1 ? entreprises[0].id : "");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (readOnly) return null;

  if (sent) {
    return (
      <div className="rounded-[14px] border border-border p-5">
        <p className="rounded-[10px] bg-green-50 px-3 py-2.5 text-sm text-green-700">
          Votre message a bien été transmis. Nous revenons vers vous rapidement.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-border p-5">
      <h3 className="font-semibold">Une question ? Contactez votre conseiller</h3>
      <p className="text-xs text-muted-foreground">
        Une demande sur votre contrat, une facture, une modification à apporter ?
        Écrivez-nous, nous vous répondons rapidement.
      </p>
      <ChoixSociete entreprises={entreprises} valeur={societe} onChange={setSociete} disabled={pending} />
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        rows={3}
        placeholder="Votre message…"
        className="w-full rounded-[10px] border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground/40"
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await sendClientQuestion(message, societe);
            if (r.error) setError(r.error);
            else setSent(true);
          })
        }
        className="self-start rounded-[10px] bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-60"
      >
        {pending ? "Envoi…" : "Envoyer"}
      </button>
    </div>
  );
}
