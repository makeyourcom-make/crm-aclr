"use client";

import { CircleAlert, Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { useActionState, useState } from "react";

import {
  CLASSE_CHAMP,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { cn } from "@planner/lib/utils";

import { seConnecter, type EtatConnexion } from "./actions";

const ETAT_INITIAL: EtatConnexion = { ok: false };

/**
 * Formulaire de connexion de l'équipe : e-mail et mot de passe.
 * `suite` : page demandée avant la connexion (chemin interne déjà vérifié).
 */
export function FormulaireConnexion({ suite = null }: { suite?: string | null }) {
  const [etat, action, enCours] = useActionState(seConnecter, ETAT_INITIAL);
  const [motDePasseVisible, setMotDePasseVisible] = useState(false);

  const erreurEmail = etat.erreursChamps?.email;
  const erreurMotDePasse = etat.erreursChamps?.motDePasse;

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="suite" value={suite ?? ""} />
      <div>
        <label htmlFor="email" className={CLASSE_LIBELLE}>
          Adresse e-mail
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          defaultValue={etat.email ?? ""}
          aria-invalid={erreurEmail ? "true" : undefined}
          aria-describedby={erreurEmail ? "erreur-email" : undefined}
          className={CLASSE_CHAMP}
          placeholder="prenom@makeyourcom.ch"
        />
        {erreurEmail && (
          <p id="erreur-email" className={CLASSE_ERREUR_CHAMP}>
            {erreurEmail}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="motDePasse" className={CLASSE_LIBELLE}>
          Mot de passe
        </label>
        <div className="relative">
          <input
            id="motDePasse"
            name="motDePasse"
            type={motDePasseVisible ? "text" : "password"}
            autoComplete="current-password"
            required
            aria-invalid={erreurMotDePasse ? "true" : undefined}
            aria-describedby={erreurMotDePasse ? "erreur-mot-de-passe" : undefined}
            className={cn(CLASSE_CHAMP, "pr-12")}
          />
          <button
            type="button"
            onClick={() => setMotDePasseVisible((v) => !v)}
            aria-label={motDePasseVisible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            aria-pressed={motDePasseVisible}
            className="absolute top-1/2 right-0.5 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-navy-50 hover:text-foreground"
          >
            {motDePasseVisible ? (
              <EyeOff aria-hidden="true" className="size-[18px]" />
            ) : (
              <Eye aria-hidden="true" className="size-[18px]" />
            )}
          </button>
        </div>
        {erreurMotDePasse && (
          <p id="erreur-mot-de-passe" className={CLASSE_ERREUR_CHAMP}>
            {erreurMotDePasse}
          </p>
        )}
      </div>

      {etat.erreur && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[14px] bg-alert-50 px-3.5 py-3 text-[13px] leading-relaxed font-semibold text-alert-700"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{etat.erreur}</span>
        </div>
      )}

      <Button type="submit" variant="hero" size="xl" disabled={enCours} className="w-full">
        {enCours ? (
          <Loader2 aria-hidden="true" className="animate-spin" />
        ) : (
          <LogIn aria-hidden="true" />
        )}
        {enCours ? "Connexion en cours…" : "Se connecter"}
      </Button>
    </form>
  );
}
