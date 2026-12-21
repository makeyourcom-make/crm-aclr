"use client";

import { CircleAlert, Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { useActionState, useState } from "react";

import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { MOT_DE_PASSE_MAX, MOT_DE_PASSE_MIN } from "@planner/lib/comptes/regles";
import { cn } from "@planner/lib/utils";

import { choisirMotDePasseEtEntrer, entrerParLien, type EtatLien } from "../actions";
import { LienRefuse } from "./lien-refuse";

const ETAT_INITIAL: EtatLien = {};

function ErreurGenerale({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-[14px] bg-alert-50 px-3.5 py-3 text-[13px] leading-relaxed font-semibold text-alert-700"
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

/**
 * Confirmation d'un lien de connexion : qui se connecte, et un seul bouton.
 * Le lien n'est consommé qu'au clic (un robot de messagerie qui ouvre la page
 * ne connecte personne et n'use pas le lien).
 */
export function EntreeParLien({
  jeton,
  suite,
  nom,
  equipe,
}: {
  jeton: string;
  suite: string | null;
  nom: string;
  equipe: boolean;
}) {
  const [etat, action, enCours] = useActionState(entrerParLien, ETAT_INITIAL);
  const prenom = nom.trim().split(/\s+/)[0] ?? "";

  if (etat.refuse) return <LienRefuse motif="plus_valable" equipe={equipe} suite={suite} />;

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="jeton" value={jeton} />
      <input type="hidden" name="suite" value={suite ?? ""} />
      <div>
        <h1 className="font-display text-[28px] leading-tight font-extrabold tracking-[-0.02em] break-words">
          Bonjour{prenom ? ` ${prenom}` : ""}
        </h1>
        <p className="mt-2 text-sm leading-relaxed font-medium text-muted-foreground">
          {equipe ? "Tu vas te connecter en tant que " : "Vous allez vous connecter en tant que "}
          <strong className="font-bold wrap-anywhere text-foreground">{nom}</strong>
          {"."}
        </p>
      </div>

      {etat.erreur && <ErreurGenerale message={etat.erreur} />}

      <Button type="submit" variant="hero" size="xl" disabled={enCours} className="w-full">
        {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <LogIn aria-hidden="true" />}
        {enCours ? "Connexion en cours…" : "Se connecter"}
      </Button>

      <p className="text-center text-xs leading-relaxed font-medium text-muted-foreground">
        {equipe
          ? "Ce n'est pas toi ? Ferme cette page sans cliquer."
          : "Ce n'est pas vous ? Fermez cette page sans cliquer."}
      </p>
    </form>
  );
}

/**
 * Invitation d'un membre de l'équipe (ou lien « nouveau mot de passe ») : le
 * mot de passe se choisit ici, deux fois, puis la session s'ouvre.
 */
export function ChoixMotDePasse({
  jeton,
  suite,
  nom,
  premiereActivation,
}: {
  jeton: string;
  suite: string | null;
  nom: string;
  premiereActivation: boolean;
}) {
  const [etat, action, enCours] = useActionState(choisirMotDePasseEtEntrer, ETAT_INITIAL);
  const [visible, setVisible] = useState(false);
  const prenom = nom.trim().split(/\s+/)[0] ?? "";

  if (etat.refuse) return <LienRefuse motif="plus_valable" equipe suite={suite} />;

  const erreurMotDePasse = etat.erreursChamps?.motDePasse;
  const erreurConfirmation = etat.erreursChamps?.confirmation;
  const type = visible ? "text" : "password";

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="jeton" value={jeton} />
      <input type="hidden" name="suite" value={suite ?? ""} />
      <div>
        <h1 className="font-display text-[28px] leading-tight font-extrabold tracking-[-0.02em] break-words">
          {premiereActivation ? `Bienvenue${prenom ? ` ${prenom}` : ""}` : "Nouveau mot de passe"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed font-medium text-muted-foreground">
          {premiereActivation
            ? "Choisis ton mot de passe pour activer ton compte. La session s'ouvre tout de suite après."
            : `Choisis un nouveau mot de passe pour le compte de ${nom}. La session s'ouvre tout de suite après.`}
        </p>
      </div>

      <div>
        <label htmlFor="motDePasse" className={CLASSE_LIBELLE}>
          Mot de passe
        </label>
        <div className="relative">
          <input
            id="motDePasse"
            name="motDePasse"
            type={type}
            autoComplete="new-password"
            autoFocus
            required
            minLength={MOT_DE_PASSE_MIN}
            maxLength={MOT_DE_PASSE_MAX}
            aria-invalid={erreurMotDePasse ? "true" : undefined}
            aria-describedby={erreurMotDePasse ? "erreur-mot-de-passe" : "aide-mot-de-passe"}
            className={cn(CLASSE_CHAMP, "pr-12")}
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Masquer les mots de passe" : "Afficher les mots de passe"}
            aria-pressed={visible}
            className="absolute top-1/2 right-0.5 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:bg-navy-50 hover:text-foreground"
          >
            {visible ? (
              <EyeOff aria-hidden="true" className="size-[18px]" />
            ) : (
              <Eye aria-hidden="true" className="size-[18px]" />
            )}
          </button>
        </div>
        {erreurMotDePasse ? (
          <p id="erreur-mot-de-passe" role="alert" className={CLASSE_ERREUR_CHAMP}>
            {erreurMotDePasse}
          </p>
        ) : (
          <p id="aide-mot-de-passe" className={CLASSE_AIDE}>
            {`${MOT_DE_PASSE_MIN} caractères au moins. Une phrase facile à retenir fait très bien l'affaire.`}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="confirmation" className={CLASSE_LIBELLE}>
          Confirmation
        </label>
        <input
          id="confirmation"
          name="confirmation"
          type={type}
          autoComplete="new-password"
          required
          maxLength={MOT_DE_PASSE_MAX}
          aria-invalid={erreurConfirmation ? "true" : undefined}
          aria-describedby={erreurConfirmation ? "erreur-confirmation" : "aide-confirmation"}
          className={CLASSE_CHAMP}
        />
        {erreurConfirmation ? (
          <p id="erreur-confirmation" role="alert" className={CLASSE_ERREUR_CHAMP}>
            {erreurConfirmation}
          </p>
        ) : (
          <p id="aide-confirmation" className={CLASSE_AIDE}>
            Saisis le même mot de passe une seconde fois.
          </p>
        )}
      </div>

      {etat.erreur && <ErreurGenerale message={etat.erreur} />}

      <Button type="submit" variant="hero" size="xl" disabled={enCours} className="w-full">
        {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <LogIn aria-hidden="true" />}
        {enCours
          ? "Enregistrement…"
          : premiereActivation
            ? "Activer mon compte"
            : "Enregistrer et me connecter"}
      </Button>
    </form>
  );
}
