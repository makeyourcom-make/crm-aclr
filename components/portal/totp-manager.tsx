"use client";

import { useState, useTransition } from "react";

import {
  confirmPortalTotpEnrollment,
  disablePortalTotp,
  startPortalTotpEnrollment,
} from "@/app/(portail)/espace-client/actions";

const field =
  "w-full rounded-[10px] border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-foreground/40";
const btnPrimary =
  "rounded-[10px] bg-foreground px-4 py-2.5 text-sm font-semibold text-background disabled:opacity-60";
const btnDanger =
  "rounded-[10px] border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60";

export function TotpManager({
  enabled,
  readOnly,
}: {
  enabled: boolean;
  readOnly: boolean;
}) {
  const [state, setState] = useState<"idle" | "enrolling" | "enabled">(
    enabled ? "enabled" : "idle",
  );
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (readOnly) {
    return (
      <p className="text-sm text-muted-foreground">
        La gestion de la double authentification est indisponible en mode aperçu.
      </p>
    );
  }

  const begin = () =>
    start(async () => {
      setError(null);
      const r = await startPortalTotpEnrollment();
      if (r.error) setError(r.error);
      else {
        setQr(r.qrDataUrl ?? null);
        setSecret(r.secret ?? null);
        setState("enrolling");
      }
    });

  const confirm = () =>
    start(async () => {
      setError(null);
      const r = await confirmPortalTotpEnrollment(code.trim());
      if (r.error) setError(r.error);
      else {
        setRecovery(r.recoveryCodes ?? null);
        setState("enabled");
        setCode("");
        setQr(null);
        setSecret(null);
      }
    });

  const disable = () =>
    start(async () => {
      setError(null);
      const r = await disablePortalTotp(code.trim());
      if (r.error) setError(r.error);
      else {
        setState("idle");
        setCode("");
        setRecovery(null);
      }
    });

  return (
    <div className="flex flex-col gap-4">
      {recovery && (
        <div className="flex flex-col gap-2 rounded-[12px] border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900">
            Vos codes de secours — notez-les maintenant
          </p>
          <p className="text-xs text-amber-800">
            Chacun est utilisable une seule fois, si vous perdez votre téléphone.
            Ils ne seront plus affichés ensuite.
          </p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
            {recovery.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <button
            type="button"
            className="self-start rounded-[10px] border border-amber-300 px-3 py-1.5 text-xs font-semibold"
            onClick={() => setRecovery(null)}
          >
            J&apos;ai noté mes codes
          </button>
        </div>
      )}

      {state === "idle" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            Ajoutez une couche de sécurité : en plus de votre mot de passe, un
            code temporaire sera demandé à la connexion (via une application
            comme Google Authenticator).
          </p>
          <button
            type="button"
            className={btnPrimary + " self-start"}
            disabled={pending}
            onClick={begin}
          >
            {pending ? "…" : "Activer la double authentification"}
          </button>
        </div>
      )}

      {state === "enrolling" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            1. Scannez ce QR code avec votre application d&apos;authentification :
          </p>
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr}
              alt="QR code 2FA"
              width={180}
              height={180}
              className="rounded-[10px] border border-border"
            />
          )}
          {secret && (
            <p className="text-xs text-muted-foreground">
              Ou saisissez cette clé manuellement :{" "}
              <span className="font-mono">{secret}</span>
            </p>
          )}
          <p className="text-sm">2. Entrez le code à 6 chiffres affiché :</p>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={field + " max-w-[160px]"}
            placeholder="123456"
          />
          <button
            type="button"
            className={btnPrimary + " self-start"}
            disabled={pending}
            onClick={confirm}
          >
            {pending ? "Vérification…" : "Confirmer l'activation"}
          </button>
        </div>
      )}

      {state === "enabled" && !recovery && (
        <div className="flex flex-col gap-3">
          <p className="rounded-[10px] bg-green-50 px-3 py-2.5 text-sm font-medium text-green-700">
            La double authentification est activée sur votre compte.
          </p>
          <p className="text-sm text-muted-foreground">
            Pour la désactiver, entrez un code de votre application (ou un code de
            secours) :
          </p>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={field + " max-w-[160px]"}
            placeholder="123456"
          />
          <button
            type="button"
            className={btnDanger + " self-start"}
            disabled={pending}
            onClick={disable}
          >
            {pending ? "…" : "Désactiver la 2FA"}
          </button>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
