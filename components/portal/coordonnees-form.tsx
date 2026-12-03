"use client";

import { useState, useTransition } from "react";

import {
  updateClientCoordonnees,
  type CoordonneesInput,
} from "@/app/(portail)/espace-client/actions";

const field =
  "w-full rounded-[10px] border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-foreground/40 disabled:opacity-60";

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
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={field}
      />
    </label>
  );
}

export function CoordonneesForm({
  initial,
  readOnly,
}: {
  initial: CoordonneesInput;
  readOnly: boolean;
}) {
  const [v, setV] = useState<CoordonneesInput>(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const set = (k: keyof CoordonneesInput) => (val: string) =>
    setV((prev) => ({ ...prev, [k]: val }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setMsg(null);
        setErr(null);
        start(async () => {
          const r = await updateClientCoordonnees(v);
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="E-mail de facturation" type="email" value={v.emailFacturation ?? ""} onChange={set("emailFacturation")} disabled={readOnly} placeholder="compta@entreprise.ch" />
          <Field label="Téléphone" value={v.telephone ?? ""} onChange={set("telephone")} disabled={readOnly} />
          <Field label="Mobile" value={v.telephoneMobile ?? ""} onChange={set("telephoneMobile")} disabled={readOnly} />
        </div>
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
          <Field label="Numéro IDE" value={v.numeroIDE ?? ""} onChange={set("numeroIDE")} disabled={readOnly} placeholder="CHE-123.456.789" />
          <Field label="Numéro TVA" value={v.numeroTVA ?? ""} onChange={set("numeroTVA")} disabled={readOnly} />
          <Field label="Site web" value={v.siteWeb ?? ""} onChange={set("siteWeb")} disabled={readOnly} />
        </div>
      </fieldset>

      {err && <p className="text-sm text-red-600">{err}</p>}
      {msg && <p className="text-sm text-green-700">{msg}</p>}

      {!readOnly && (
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
