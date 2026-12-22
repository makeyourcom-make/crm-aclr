"use client";

/**
 * Commentaires d'une publication, côté équipe : les messages visibles du
 * client et les notes internes, clairement distingués, et le formulaire pour
 * en ajouter. Par défaut, on écrit une note interne : rien ne part chez le
 * client par mégarde.
 */
import { Eye, Loader2, Lock, MessageSquarePlus } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { commenterPublication } from "@/app/(app)/planner/publications/actions";
import {
  CLASSE_AIDE,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_ZONE_TEXTE,
} from "@planner/components/commun/styles-formulaire";
import { TexteAvecExemples } from "@planner/components/exemples/liste-exemples";
import { Button } from "@planner/components/ui/button";
import { formatDateHeure } from "@planner/lib/format";
import { COMMENTAIRE_MAX } from "@planner/lib/publications/schemas";
import type { CommentaireVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

export interface CommentairesProps {
  publicationId: string;
  commentaires: readonly CommentaireVue[];
  /** Le client voit-il cette publication ? (Sinon son commentaire attendra l'envoi en validation.) */
  visibleDuClient: boolean;
}

export function Commentaires({ publicationId, commentaires, visibleDuClient }: CommentairesProps) {
  const id = useId();
  const [texte, setTexte] = useState("");
  const [interne, setInterne] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function envoyer() {
    if (texte.trim() === "") {
      setErreur("Écris quelques mots avant d'ajouter.");
      return;
    }
    setErreur(null);
    demarrer(async () => {
      const resultat = await commenterPublication({ id: publicationId, texte, interne });
      if (resultat.ok) {
        setTexte("");
        toast.success(interne ? "Note interne ajoutée." : "Commentaire ajouté.");
      } else {
        setErreur(resultat.erreur);
      }
    });
  }

  return (
    <div className="space-y-5">
      {commentaires.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Aucun commentaire pour le moment. Laisse une note pour l&apos;équipe, ou un mot pour le
          client.
        </p>
      ) : (
        <ul className="space-y-3">
          {commentaires.map((commentaire) => (
            <li
              key={commentaire.id}
              className={cn(
                "rounded-[14px] border px-3.5 py-3",
                commentaire.interne
                  ? "border-dashed border-gold-500/60 bg-gold-50"
                  : "border-border bg-card",
              )}
            >
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="text-[13px] font-extrabold text-foreground">
                  {commentaire.deMoi ? "Toi" : commentaire.auteurNom}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
                    commentaire.interne ? "bg-card text-gold-700" : "bg-info-50 text-info-700",
                  )}
                >
                  {commentaire.interne ? (
                    <Lock aria-hidden="true" className="size-3" />
                  ) : (
                    <Eye aria-hidden="true" className="size-3" />
                  )}
                  {commentaire.interne ? "Note interne" : "Visible par le client"}
                </span>
                <time
                  dateTime={commentaire.creeLe}
                  className="ml-auto text-xs font-semibold text-muted-foreground tabular-nums"
                >
                  {formatDateHeure(commentaire.creeLe)}
                </time>
              </div>
              <TexteAvecExemples texte={commentaire.texte} className="mt-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground" />
            </li>
          ))}
        </ul>
      )}

      <form
        className="space-y-3 border-t border-border pt-4"
        onSubmit={(evenement) => {
          evenement.preventDefault();
          envoyer();
        }}
      >
        <fieldset className="min-w-0 border-0 p-0">
          <legend className={CLASSE_LIBELLE}>Qui pourra lire ce message ?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              {
                valeur: true,
                icone: Lock,
                titre: "Note interne",
                detail: "L'équipe seulement",
              },
              {
                valeur: false,
                icone: Eye,
                titre: "Visible par le client",
                detail: "Le client le lira dans son espace",
              },
            ].map(({ valeur, icone: Icone, titre, detail }) => (
              <label
                key={titre}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[12px] border px-3 py-2 transition-colors has-focus-visible:border-navy-700 has-focus-visible:ring-4 has-focus-visible:ring-navy-100",
                  interne === valeur
                    ? "border-navy-700 bg-navy-50"
                    : "border-border-strong bg-card hover:bg-navy-50",
                )}
              >
                <input
                  type="radio"
                  name={`${id}-portee`}
                  checked={interne === valeur}
                  onChange={() => setInterne(valeur)}
                  disabled={enCours}
                  className="size-4 shrink-0 accent-navy-700"
                />
                <Icone aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0">
                  <span className="block text-[13px] leading-tight font-bold text-foreground">
                    {titre}
                  </span>
                  <span className="block text-xs text-muted-foreground">{detail}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${id}-texte`} className={CLASSE_LIBELLE}>
            {interne ? "Ta note" : "Ton message au client"}
          </label>
          <textarea
            id={`${id}-texte`}
            value={texte}
            onChange={(e) => {
              setTexte(e.target.value);
              if (erreur) setErreur(null);
            }}
            maxLength={COMMENTAIRE_MAX}
            rows={3}
            disabled={enCours}
            aria-invalid={erreur ? true : undefined}
            aria-describedby={erreur ? `${id}-erreur` : `${id}-aide`}
            className={CLASSE_ZONE_TEXTE}
          />
          {erreur ? (
            <p id={`${id}-erreur`} role="alert" className={CLASSE_ERREUR_CHAMP}>
              {erreur}
            </p>
          ) : (
            <p id={`${id}-aide`} className={CLASSE_AIDE}>
              {interne
                ? "Le client ne verra jamais cette note."
                : visibleDuClient
                  ? "Le client le lira dans son espace. Un e-mail part seulement aux contacts qui ont déjà écrit sur cette publication."
                  : "Le client ne voit pas encore cette publication : il lira ce message une fois qu'elle lui sera envoyée en validation."}
            </p>
          )}
        </div>

        <Button type="submit" variant="outline" size="lg" disabled={enCours}>
          {enCours ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : (
            <MessageSquarePlus aria-hidden="true" />
          )}
          {enCours ? "Ajout en cours…" : interne ? "Ajouter la note" : "Ajouter le commentaire"}
        </Button>
      </form>
    </div>
  );
}
