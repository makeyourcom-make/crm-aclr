"use client";

/**
 * Liste des fichiers en cours d'envoi : progression réelle, annulation,
 * message clair pour chaque refus. Le résumé est annoncé aux lecteurs d'écran.
 */
import { CircleAlert, CircleCheck, CircleSlash, Clock, LoaderCircle, X } from "lucide-react";

import { Button } from "@planner/components/ui/button";
import { formatTaille, pluriel } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

import type { Envoi, FileDEnvois } from "./use-envois";

function resume(envois: readonly Envoi[]): string {
  const total = envois.length;
  const restants = envois.filter((e) => e.etat === "attente" || e.etat === "envoi").length;
  if (restants > 0) {
    const rang = total - restants + 1;
    return total > 1 ? `Envoi du fichier ${rang} sur ${total}…` : "Envoi en cours…";
  }
  const ajoutes = envois.filter((e) => e.etat === "termine").length;
  const refuses = envois.filter((e) => e.etat === "erreur").length;
  const annules = envois.filter((e) => e.etat === "annule").length;
  const morceaux: string[] = [];
  if (ajoutes > 0) morceaux.push(`${pluriel(ajoutes, "fichier ajouté", "fichiers ajoutés")}`);
  if (refuses > 0) morceaux.push(`${pluriel(refuses, "fichier non envoyé", "fichiers non envoyés")}`);
  if (annules > 0) morceaux.push(`${pluriel(annules, "envoi annulé", "envois annulés")}`);
  return morceaux.join(", ");
}

function LigneEnvoi({ envoi, surAnnulation }: { envoi: Envoi; surAnnulation(): void }) {
  const pourcent = Math.round(envoi.progression * 100);
  const actif = envoi.etat === "attente" || envoi.etat === "envoi";

  return (
    <li className="flex min-w-0 items-start gap-3 py-2.5">
      <span aria-hidden="true" className="mt-0.5 shrink-0">
        {envoi.etat === "envoi" && <LoaderCircle className="size-[18px] animate-spin text-info-700" />}
        {envoi.etat === "attente" && <Clock className="size-[18px] text-muted-foreground" />}
        {envoi.etat === "termine" && <CircleCheck className="size-[18px] text-win-700" />}
        {envoi.etat === "erreur" && <CircleAlert className="size-[18px] text-alert-700" />}
        {envoi.etat === "annule" && <CircleSlash className="size-[18px] text-muted-foreground" />}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <p className="min-w-0 truncate text-[13px] font-bold text-foreground" title={envoi.nom}>
            {envoi.nom}
          </p>
          <p className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
            {envoi.etat === "envoi" ? `${pourcent} %` : formatTaille(envoi.taille)}
          </p>
        </div>

        {envoi.etat === "envoi" && (
          <div
            role="progressbar"
            aria-label={`Envoi de ${envoi.nom}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pourcent}
            className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-navy-100"
          >
            <div
              className="h-full rounded-full bg-info-500 transition-[width] duration-150"
              style={{ width: `${Math.max(2, pourcent)}%` }}
            />
          </div>
        )}
        {envoi.etat === "attente" && <p className="mt-0.5 text-xs text-muted-foreground">En attente</p>}
        {envoi.etat === "termine" && (
          <p className="mt-0.5 text-xs font-semibold text-win-700">Ajouté à la médiathèque</p>
        )}
        {envoi.etat === "annule" && <p className="mt-0.5 text-xs text-muted-foreground">Envoi annulé</p>}
        {envoi.etat === "erreur" && (
          <p className="mt-0.5 text-xs leading-relaxed font-semibold text-alert-700">{envoi.erreur}</p>
        )}
      </div>

      {actif && (
        <button
          type="button"
          onClick={surAnnulation}
          aria-label={`Annuler l'envoi de ${envoi.nom}`}
          title="Annuler l'envoi"
          className="-my-1 flex size-10 shrink-0 items-center justify-center rounded-[12px] text-muted-foreground transition-colors outline-none hover:bg-alert-50 hover:text-alert-700 focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          <X aria-hidden="true" className="size-4" strokeWidth={2.5} />
        </button>
      )}
    </li>
  );
}

export function FileEnvois({ file, className }: { file: FileDEnvois; className?: string }) {
  if (file.envois.length === 0) {
    // La zone d'annonce reste dans la page : un lecteur d'écran entend le premier message.
    return <p role="status" aria-live="polite" className="sr-only" />;
  }

  return (
    <section
      aria-label="Envoi de fichiers"
      className={cn("min-w-0 rounded-[16px] border border-border bg-card px-4 py-3 shadow-arena", className)}
    >
      <div className="flex min-w-0 items-center justify-between gap-3">
        <p role="status" aria-live="polite" className="min-w-0 text-sm font-extrabold text-foreground">
          {resume(file.envois)}
        </p>
        {!file.actif && (
          <Button type="button" variant="ghost" size="sm" className="h-10 shrink-0 px-3" onClick={file.vider}>
            Masquer
          </Button>
        )}
      </div>
      <ul className="mt-1 divide-y divide-border">
        {file.envois.map((envoi) => (
          <LigneEnvoi key={envoi.id} envoi={envoi} surAnnulation={() => file.annuler(envoi.id)} />
        ))}
      </ul>
    </section>
  );
}
