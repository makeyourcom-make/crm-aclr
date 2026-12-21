"use client";

import { Loader2, MailCheck, Send } from "lucide-react";
import { useActionState, useState } from "react";

import { Encart } from "@planner/components/commun/encart";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { JETON_CONNEXION_MINUTES } from "@planner/lib/constants";

import { demanderLien, type EtatDemandeLien } from "./actions";

const ETAT_INITIAL: EtatDemandeLien = { envoye: false };

/**
 * Demande d'un lien de connexion par un contact client (vouvoiement).
 *
 * Après l'envoi, le message est toujours le même, que l'adresse corresponde à
 * un compte ou non : on ne révèle pas quels comptes existent.
 */
export function FormulaireLien({ suite }: { suite: string | null }) {
  const [etat, action, enCours] = useActionState(demanderLien, ETAT_INITIAL);
  // Permet de redemander un lien après la confirmation.
  const [confirmationFermee, setConfirmationFermee] = useState<EtatDemandeLien | null>(null);

  if (etat.envoye && confirmationFermee !== etat) {
    return (
      <div className="space-y-4">
        <Encart teinte="vert" icone={MailCheck} titre="Regardez votre boîte de réception" vivant>
          <p>
            {"Si l'adresse "}
            <strong className="wrap-anywhere">{etat.email}</strong>
            {` est bien celle d'un contact client, un lien de connexion vient de lui être envoyé. Il reste valable ${JETON_CONNEXION_MINUTES} minutes et ne sert qu'une fois.`}
          </p>
          <p>Rien reçu après quelques minutes ? Regardez dans les courriers indésirables.</p>
        </Encart>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="w-full"
          onClick={() => setConfirmationFermee(etat)}
        >
          Utiliser une autre adresse
        </Button>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="suite" value={suite ?? ""} />
      <div>
        <label htmlFor="emailLien" className={CLASSE_LIBELLE}>
          Votre e-mail
        </label>
        <input
          id="emailLien"
          name="emailLien"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={etat.envoye ? "" : (etat.email ?? "")}
          aria-invalid={etat.erreurEmail ? "true" : undefined}
          aria-describedby={etat.erreurEmail ? "erreur-email-lien" : "aide-email-lien"}
          className={CLASSE_CHAMP}
          placeholder="vous@votre-entreprise.ch"
        />
        {etat.erreurEmail ? (
          <p id="erreur-email-lien" role="alert" className={CLASSE_ERREUR_CHAMP}>
            {etat.erreurEmail}
          </p>
        ) : (
          <p id="aide-email-lien" className={CLASSE_AIDE}>
            L&apos;adresse à laquelle vous recevez les publications à valider.
          </p>
        )}
      </div>

      <Button type="submit" size="lg" disabled={enCours} className="w-full">
        {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
        {enCours ? "Envoi en cours…" : "Recevoir mon lien"}
      </Button>
    </form>
  );
}
