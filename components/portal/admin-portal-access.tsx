"use client";

import { useState, useTransition } from "react";

import {
  inviteClientAccount,
  previewClientPortal,
  reactivateClientAccess,
  revokeClientAccess,
  type PortalActionResult,
} from "@/app/(app)/prospects/portal-actions";

export type PortalStatus = "none" | "invited" | "active" | "disabled";

const btn =
  "rounded-[10px] px-3 py-2 text-sm font-semibold disabled:opacity-60";
const btnPrimary = `${btn} bg-foreground text-background`;
const btnOutline = `${btn} border border-border hover:bg-muted`;
const btnDanger = `${btn} border border-red-200 bg-red-50 text-red-700 hover:bg-red-100`;

export function AdminPortalAccess({
  prospectId,
  status,
  email,
}: {
  prospectId: string;
  status: PortalStatus;
  email: string | null;
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: (id: string) => Promise<PortalActionResult>) =>
    start(async () => {
      setMsg(null);
      const r = await fn(prospectId);
      setMsg(r.error ?? "✓ Fait.");
    });

  const label: Record<PortalStatus, string> = {
    none: "Aucun accès ouvert",
    invited: "Invitation envoyée — en attente d'activation",
    active: "Accès actif",
    disabled: "Accès désactivé",
  };

  return (
    <div className="flex flex-col gap-3 rounded-[14px] border border-border p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">Espace client</h3>
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
          {label[status]}
        </span>
      </div>
      {email ? (
        <p className="text-sm text-muted-foreground">
          Identifiant de connexion : <span className="font-medium">{email}</span>
        </p>
      ) : (
        <p className="text-sm text-amber-700">
          Renseignez un e-mail sur la fiche pour pouvoir inviter ce client.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {status !== "none" && (
          <button
            type="button"
            disabled={pending}
            className={btnOutline}
            onClick={() => start(() => previewClientPortal(prospectId))}
          >
            Voir son espace
          </button>
        )}
        {status === "none" && email && (
          <button
            type="button"
            disabled={pending}
            className={btnPrimary}
            onClick={() => run(inviteClientAccount)}
          >
            {pending ? "Envoi…" : "Inviter au portail"}
          </button>
        )}
        {(status === "invited" || status === "active") && (
          <>
            <button
              type="button"
              disabled={pending || !email}
              className={btnOutline}
              onClick={() => run(inviteClientAccount)}
            >
              {status === "invited" ? "Renvoyer l'invitation" : "Renvoyer un lien d'accès"}
            </button>
            <button
              type="button"
              disabled={pending}
              className={btnDanger}
              onClick={() => run(revokeClientAccess)}
            >
              Désactiver l&apos;accès
            </button>
          </>
        )}
        {status === "disabled" && (
          <button
            type="button"
            disabled={pending}
            className={btnOutline}
            onClick={() => run(reactivateClientAccess)}
          >
            Réactiver l&apos;accès
          </button>
        )}
      </div>

      {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
    </div>
  );
}
