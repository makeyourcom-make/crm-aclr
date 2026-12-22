"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";

import { portalLoginAction } from "@/app/(portail)/espace-client/actions";

const field =
  "w-full rounded-[10px] border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-foreground/40";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [totpRequired, setTotpRequired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const sp = useSearchParams();
  const resetOk = sp.get("reset") === "ok";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await portalLoginAction(
            email.trim(),
            password,
            totpRequired ? totp.trim() : undefined,
            sp.get("suite"),
          );
          if (r?.totpRequired) setTotpRequired(true);
          if (r?.error) setError(r.error);
        });
      }}
      className="flex flex-col gap-3"
    >
      {resetOk && (
        <p className="rounded-[10px] bg-green-50 px-3 py-2 text-sm text-green-700">
          Mot de passe mis à jour. Vous pouvez vous connecter.
        </p>
      )}
      <label className="text-sm font-medium">E-mail</label>
      <input
        type="email"
        autoComplete="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className={field}
        placeholder="vous@entreprise.ch"
      />
      <label className="text-sm font-medium">Mot de passe</label>
      <input
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={field}
      />
      {totpRequired && (
        <>
          <label className="text-sm font-medium">Code de vérification</label>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            value={totp}
            onChange={(e) => setTotp(e.target.value)}
            className={field}
            placeholder="123456"
          />
          <p className="-mt-1 text-xs text-muted-foreground">
            Code à 6 chiffres de votre application d&apos;authentification (ou un
            code de secours).
          </p>
        </>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="mt-1 rounded-[10px] bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-60"
      >
        {pending ? "Connexion…" : "Se connecter"}
      </button>
      <Link
        href="/espace-client/mot-de-passe-oublie"
        className="text-center text-sm text-muted-foreground underline-offset-2 hover:underline"
      >
        Mot de passe oublié ?
      </Link>
    </form>
  );
}
