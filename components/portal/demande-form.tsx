"use client";

/**
 * Formulaire « Nouvelle demande » de l'espace client. Le client choisit ce que
 * concerne sa demande et la décrit ; l'équipe la reçoit comme une tâche.
 */
import { useState, useTransition } from "react";

import { creerDemandeAction } from "@/app/(portail)/espace-client/actions";

export function DemandeForm({
  types,
  readOnly,
}: {
  types: { cle: string; libelle: string }[];
  readOnly: boolean;
}) {
  const [type, setType] = useState("");
  const [message, setMessage] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoyee, setEnvoyee] = useState(false);
  const [enCours, demarrer] = useTransition();

  if (envoyee) {
    return (
      <div className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5">
        <p className="font-semibold">Demande envoyée, merci.</p>
        <p className="text-sm text-muted-foreground">
          Elle est arrivée dans notre planning. Vous suivez son avancement juste
          en dessous.
        </p>
        <button
          type="button"
          onClick={() => {
            setEnvoyee(false);
            setType("");
            setMessage("");
          }}
          className="self-start rounded-[10px] border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
        >
          Faire une autre demande
        </button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setErreur(null);
        demarrer(async () => {
          const r = await creerDemandeAction(type, message);
          if (r.error) setErreur(r.error);
          else setEnvoyee(true);
        });
      }}
    >
      <fieldset className="flex flex-col gap-2" disabled={readOnly || enCours}>
        <legend className="mb-1 text-sm font-semibold">
          Votre demande concerne
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {types.map((t) => (
            <label
              key={t.cle}
              className={
                type === t.cle
                  ? "flex cursor-pointer items-center gap-2 rounded-[12px] border-2 border-foreground px-3 py-3 text-sm font-medium"
                  : "flex cursor-pointer items-center gap-2 rounded-[12px] border border-border px-3 py-3 text-sm hover:bg-muted"
              }
            >
              <input
                type="radio"
                name="type"
                value={t.cle}
                checked={type === t.cle}
                onChange={() => setType(t.cle)}
                className="size-4"
              />
              {t.libelle}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-semibold">Ce que vous souhaitez</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={5}
          maxLength={5000}
          disabled={readOnly || enCours}
          placeholder="Exemple : changer nos horaires d'ouverture pour les fêtes, du 24.12 au 2.01."
          className="rounded-[12px] border border-border bg-background px-3 py-2 text-base"
        />
      </label>

      {erreur && <p className="text-sm font-medium text-[#c8323a]">{erreur}</p>}

      <button
        type="submit"
        disabled={readOnly || enCours}
        className="min-h-11 rounded-[12px] bg-foreground px-4 py-2 text-sm font-semibold text-background disabled:opacity-50"
      >
        {readOnly
          ? "Aperçu admin : envoi désactivé"
          : enCours
            ? "Envoi..."
            : "Envoyer ma demande"}
      </button>
      <p className="text-xs text-muted-foreground">
        Les modifications sont incluses dans votre abonnement.
      </p>
    </form>
  );
}
