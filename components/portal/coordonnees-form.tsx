"use client";

import { useState, useTransition } from "react";

import {
  updateClientCoordonnees,
  type CoordonneesInput,
} from "@/app/(portail)/espace-client/actions";

const field =
  "w-full rounded-[10px] border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-foreground/40 disabled:cursor-not-allowed disabled:bg-muted/60 disabled:text-foreground/80";

function Field({
  label,
  value,
  onChange,
  disabled,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <input
        type={type}
        value={value}
        disabled={disabled}
        placeholder={disabled ? undefined : placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={field}
      />
    </label>
  );
}

export function CoordonneesForm({
  entrepriseId,
  initial,
  readOnly,
  identifiant,
}: {
  entrepriseId: string;
  initial: CoordonneesInput;
  readOnly: boolean;
  /** E-mail de connexion, qui ne change pas ici ; null si l'espace n'est pas ouvert. */
  identifiant: string | null;
}) {
  const [v, setV] = useState<CoordonneesInput>(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const set = (k: Exclude<keyof CoordonneesInput, "memeEmail">) => (val: string) =>
    setV((prev) => ({ ...prev, [k]: val }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        setErr(null);
        start(async () => {
          const r = await updateClientCoordonnees(entrepriseId, v);
          if (r.error) setErr(r.error);
          else setMsg("Coordonnées enregistrées.");
        });
      }}
      className="flex flex-col gap-5"
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">Contact</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Prénom" value={v.contactPrenom ?? ""} onChange={set("contactPrenom")} disabled={readOnly} />
          <Field label="Nom" value={v.contactNom ?? ""} onChange={set("contactNom")} disabled={readOnly} />
          <Field label="Fonction" value={v.contactFonction ?? ""} onChange={set("contactFonction")} disabled={readOnly} />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Téléphone" value={v.telephone ?? ""} onChange={set("telephone")} disabled={readOnly} />
          <Field label="Mobile" value={v.telephoneMobile ?? ""} onChange={set("telephoneMobile")} disabled={readOnly} />
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">E-mails</legend>
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
          <Field label="E-mail" type="email" value={v.email ?? ""} onChange={set("email")} disabled={readOnly} placeholder="contact@entreprise.ch" />
          <Field
            label="E-mail de facturation"
            type="email"
            value={v.memeEmail ? (v.email ?? "") : (v.emailFacturation ?? "")}
            onChange={set("emailFacturation")}
            disabled={readOnly || v.memeEmail}
            placeholder="compta@entreprise.ch"
          />
        </div>
        <label className="flex min-h-11 items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={v.memeEmail}
            disabled={readOnly}
            onChange={(e) => {
              const memeEmail = e.target.checked;
              setV((prev) => ({ ...prev, memeEmail }));
            }}
            className="size-5 shrink-0 accent-navy-700"
          />
          Recevoir les factures à la même adresse
        </label>
        {identifiant && (
          <p className="text-xs text-muted-foreground">
            Votre identifiant de connexion reste {identifiant}, même si vous changez ces adresses.
          </p>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">Adresse</legend>
        <Field label="Adresse" value={v.adresse ?? ""} onChange={set("adresse")} disabled={readOnly} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field label="Code postal" value={v.codePostal ?? ""} onChange={set("codePostal")} disabled={readOnly} />
          <Field label="Ville" value={v.ville ?? ""} onChange={set("ville")} disabled={readOnly} />
          <Field label="Canton" value={v.canton ?? ""} onChange={set("canton")} disabled={readOnly} />
          <Field label="Pays" value={v.pays ?? ""} onChange={set("pays")} disabled={readOnly} />
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-semibold">Entreprise</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Numéro IDE ou SIRET" value={v.numeroIDE ?? ""} onChange={set("numeroIDE")} disabled={readOnly} placeholder="CHE-123.456.789" />
          <Field label="Numéro TVA" value={v.numeroTVA ?? ""} onChange={set("numeroTVA")} disabled={readOnly} />
          <Field label="Site web" value={v.siteWeb ?? ""} onChange={set("siteWeb")} disabled={readOnly} />
        </div>
      </fieldset>

      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      {msg && <p role="status" className="text-sm text-green-700">{msg}</p>}

      {readOnly ? (
        <p className="rounded-[12px] bg-info-50 px-4 py-3 text-sm text-info-700">
          Tu es en lecture seule. Le client, lui, peut tout modifier ici et enregistrer.
        </p>
      ) : (
        <button
          type="submit"
          disabled={pending}
          className="self-start rounded-[10px] bg-foreground px-5 py-2.5 text-sm font-semibold text-background disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Enregistrer mes coordonnées"}
        </button>
      )}
    </form>
  );
}
