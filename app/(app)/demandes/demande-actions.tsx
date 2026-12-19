"use client";

import { useState, useTransition } from "react";

import { changerStatutDemande, repondreDemande } from "./actions";

const STATUTS = [
  { cle: "RECUE", libelle: "Reçue" },
  { cle: "EN_COURS", libelle: "En cours" },
  { cle: "TERMINEE", libelle: "Terminée" },
  { cle: "CLOTUREE", libelle: "Close" },
] as const;

export function DemandeActions({
  id,
  statut,
  reponse,
}: {
  id: string;
  statut: string;
  reponse: string | null;
}) {
  const [texte, setTexte] = useState(reponse ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label="Avancement"
      >
        {STATUTS.map((s) => (
          <button
            key={s.cle}
            type="button"
            disabled={enCours || s.cle === statut}
            onClick={() =>
              demarrer(async () => {
                const r = await changerStatutDemande(id, s.cle);
                setMsg(r.ok ? null : (r.error ?? "Erreur."));
              })
            }
            className={
              s.cle === statut
                ? "rounded-full bg-foreground px-3 py-1 text-xs font-semibold text-background"
                : "rounded-full border border-border px-3 py-1 text-xs hover:bg-muted disabled:opacity-50"
            }
          >
            {s.libelle}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1.5 sm:flex-row">
        <textarea
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          rows={2}
          maxLength={4000}
          placeholder="Réponse visible par le client dans son espace (aucun e-mail envoyé)"
          className="min-w-0 flex-1 rounded-[10px] border border-border bg-background px-3 py-2 text-sm"
        />
        <button
          type="button"
          disabled={enCours}
          onClick={() =>
            demarrer(async () => {
              const r = await repondreDemande(id, texte);
              setMsg(r.ok ? "Réponse enregistrée." : (r.error ?? "Erreur."));
            })
          }
          className="rounded-[10px] border border-border px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50"
        >
          Enregistrer
        </button>
      </div>
      {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
    </div>
  );
}
