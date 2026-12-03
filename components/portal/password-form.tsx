"use client";

import { useState, useTransition } from "react";

import {
  activateAccountAction,
  resetPortalPasswordAction,
} from "@/app/(portail)/espace-client/actions";

const field =
  "w-full rounded-[10px] border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-foreground/40";

/** Formulaire « choisir un mot de passe » — activation d'invitation OU reset. */
export function PasswordForm({
  token,
  kind,
}: {
  token: string;
  kind: "activate" | "reset";
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        if (password !== confirm) {
          setError("Les deux mots de passe ne correspondent pas.");
          return;
        }
        start(async () => {
          const r =
            kind === "activate"
              ? await activateAccountAction(token, password)
              : await resetPortalPasswordAction(token, password);
          if (r?.error) setError(r.error);
        });
      }}
      className="flex flex-col gap-3"
    >
      <label className="text-sm font-medium">Nouveau mot de passe</label>
      <input
        type="password"
        autoComplete="new-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={field}
        placeholder="Au moins 10 caractères"
      />
      <label className="text-sm font-medium">Confirmer le mot de passe</label>
      <input
        type="password"
        autoComplete="new-password"
        required
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        className={field}
      />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="mt-1 rounded-[10px] bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-60"
      >
        {pending
          ? "Enregistrement…"
          : kind === "activate"
            ? "Activer mon compte"
            : "Réinitialiser"}
      </button>
    </form>
  );
}
