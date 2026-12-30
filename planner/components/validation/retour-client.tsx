"use client";

/**
 * « Faire un retour » sous une publication du calendrier ou des publiées :
 * les échanges avec l'agence, où en est le retour, et le message à écrire.
 * Le serveur revérifie l'accès à chaque envoi.
 */
import { CircleCheck, Clock, Loader2, MessageSquarePlus, Send } from "lucide-react";
import { useId, useRef, useState } from "react";

import { CLASSE_AIDE, CLASSE_ERREUR_CHAMP, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { ChampExemples } from "@planner/components/exemples/champ-exemples";
import { Button } from "@planner/components/ui/button";
import { FilCommentaires } from "@planner/components/validation/fil-commentaires";
import type { ActionsValidation, PublicationLue } from "@planner/components/validation/types";
import { envoiEnCours, messageComplet, SANS_EXEMPLE } from "@planner/lib/exemples/regles";
import type { CommentaireVue } from "@planner/lib/publications/vues";
import { COMMENTAIRE_MAX } from "@planner/lib/publications/schemas";
import { cn } from "@planner/lib/utils";

const PANNE = "L'envoi n'a pas abouti. Vérifiez votre connexion, puis réessayez.";

export interface RetourClientProps {
  publication: Pick<PublicationLue, "id" | "commentaires" | "retour">;
  commenter: ActionsValidation["commenter"];
  preparerExemple: ActionsValidation["preparerExemple"];
  /** La publication est déjà en ligne. */
  partie: boolean;
}

export function RetourClient({ publication, commenter, preparerExemple, partie }: RetourClientProps) {
  const id = useId();
  const zone = useRef<HTMLTextAreaElement>(null);
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState("");
  const [exemples, setExemples] = useState(SANS_EXEMPLE);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [recus, setRecus] = useState<CommentaireVue[] | null>(null);

  // Après un envoi, la liste rendue par l'action fait foi jusqu'à ce que la page en apporte une aussi longue.
  const devance = recus !== null && recus.length > publication.commentaires.length;
  const commentaires = devance ? recus : publication.commentaires;
  const retour = devance ? "en_cours" : publication.retour;

  async function envoyer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (enCours) return;
    if (texte.trim() === "") {
      setErreur("Écrivez votre retour avant de l'envoyer.");
      zone.current?.focus();
      return;
    }
    const message = messageComplet(texte, exemples, true);
    if ("erreur" in message) {
      setErreur(message.erreur);
      return;
    }
    setErreur(null);
    setEnCours(true);
    try {
      const resultat = await commenter({ id: publication.id, texte: message.texte });
      if (resultat.ok) {
        setRecus(resultat.commentaires);
        setTexte("");
        setExemples(SANS_EXEMPLE);
        setOuvert(false);
      } else setErreur(resultat.erreur);
    } catch {
      setErreur(PANNE);
    } finally {
      setEnCours(false);
    }
  }

  return (
    <section aria-label="Vos retours" className="flex min-w-0 flex-col gap-3 border-t border-border pt-3">
      <FilCommentaires commentaires={commentaires} />
      {retour && (
        <p
          role="status"
          className={cn(
            "inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-[13px] font-extrabold",
            retour === "traite" ? "bg-win-50 text-win-700" : "bg-info-50 text-info-700",
          )}
        >
          {retour === "traite" ? (
            <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
          ) : (
            <Clock aria-hidden="true" className="size-4 shrink-0" />
          )}
          {retour === "traite" ? "Retour traité" : "Retour transmis"}
        </p>
      )}

      {ouvert ? (
        <form onSubmit={envoyer} noValidate className="flex min-w-0 flex-col gap-3">
          <div>
            <label htmlFor={`${id}-texte`} className={CLASSE_LIBELLE}>
              Votre retour
            </label>
            <textarea
              id={`${id}-texte`}
              ref={zone}
              value={texte}
              onChange={(e) => {
                setTexte(e.target.value);
                if (erreur) setErreur(null);
              }}
              rows={4}
              maxLength={COMMENTAIRE_MAX}
              disabled={enCours}
              aria-invalid={erreur ? "true" : undefined}
              aria-describedby={`${id}-aide`}
              className={CLASSE_ZONE_TEXTE}
              placeholder="Par exemple : remplacer ce mot, changer la photo, corriger l'horaire…"
            />
            {erreur ? (
              <p id={`${id}-aide`} role="alert" className={CLASSE_ERREUR_CHAMP}>
                {erreur}
              </p>
            ) : (
              <p id={`${id}-aide`} className={CLASSE_AIDE}>
                {partie
                  ? "L'agence reçoit votre message et vous répond ici."
                  : "L'agence reçoit votre message et vous répond ici. La publication est mise en attente jusque-là."}
              </p>
            )}
          </div>
          <ChampExemples vous valeur={exemples} changer={setExemples} preparer={(f) => preparerExemple({ id: publication.id, ...f })} disabled={enCours} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" size="lg" disabled={enCours || envoiEnCours(exemples)}>
              {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
              {enCours ? "Envoi en cours…" : "Envoyer le retour"}
            </Button>
            <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={() => setOuvert(false)}>
              Annuler
            </Button>
          </div>
        </form>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="self-start"
          onClick={() => {
            setOuvert(true);
            // La zone de texte n'existe qu'au rendu suivant.
            requestAnimationFrame(() => zone.current?.focus());
          }}
        >
          <MessageSquarePlus aria-hidden="true" />
          {commentaires.length > 0 ? "Écrire un autre message" : "Faire un retour"}
        </Button>
      )}
    </section>
  );
}
