"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { requestPortalResetAction } from "@/app/(portail)/espace-client/actions";

const field =
  "w-full rounded-[10px] border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-foreground/40";

export function ResetRequestForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();

  if (sent) {
    return (
      <p className="rounded-[10px] bg-muted px-3 py-3 text-sm">
        Si un compte existe pour cette adresse, un e-mail de réinitialisation
        vient d&apos;être envoyé (valable 1&nbsp;heure). Pensez à vérifier vos
        spams.
      </p>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          await requestPortalResetAction(email.trim());
          setSent(true);
        });
      }}
      className="flex flex-col gap-3"
    >
      <label className="text-sm font-medium">Votre e-mail</label>
      <input
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={field}
        placeholder="vous@entreprise.ch"
      />
      <button
        type="submit"
        disabled={pending}
        className="mt-1 rounded-[10px] bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-60"
      >
        {pending ? "Envoi…" : "Recevoir le lien"}
      </button>
      <Link
        href="/espace-client/login"
        className="text-center text-sm text-muted-foreground underline-offset-2 hover:underline"
      >
        Retour à la connexion
      </Link>
    </form>
  );
}
