"use client";

/**
 * Le retour d'un client à traiter, en tête d'une publication : sa demande, la
 * correction proposée par Claude (avant, après, valider ou refuser), et un mot
 * au client, facultatif, écrit et envoyé par une personne de l'équipe.
 */
import { Check, Loader2, MessageSquareWarning, Send, Sparkles, X } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  accepterCorrection,
  envoyerQuestion,
  marquerRetourTraite,
  refuserCorrection,
  repondreAuRetour,
} from "@/app/(app)/planner/publications/actions-retours";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { TexteAvecExemples } from "@planner/components/exemples/liste-exemples";
import { Button } from "@planner/components/ui/button";
import { MediasPublication } from "@planner/components/validation/medias-publication";
import type { ResultatAction } from "@planner/lib/erreurs";
import { formatDateHeure } from "@planner/lib/format";
import { COMMENTAIRE_MAX } from "@planner/lib/publications/schemas";
import type { MediaVue } from "@planner/lib/publications/vues";
import type { RetourVue } from "@planner/lib/retours-client";
import { cn } from "@planner/lib/utils";

export interface PanneauRetourProps {
  publicationId: string;
  retour: RetourVue;
  /** Médias actuels, pour l'avant-après. */
  medias: MediaVue[];
}

function Colonne({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-[12px] border border-border bg-card p-3">
      <p className="mb-1.5 text-xs font-bold text-muted-foreground">{titre}</p>
      {children}
    </div>
  );
}

const CLASSE_TEXTE = "text-sm leading-relaxed break-words whitespace-pre-wrap text-foreground";

export function PanneauRetour({ publicationId, retour, medias }: PanneauRetourProps) {
  const id = useId();
  const [reponse, setReponse] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const p = retour.proposition;
  /** Textes proposés, tels que la personne les a retouchés. */
  const [retouches, setRetouches] = useState<Record<string, string>>({});
  const [question, setQuestion] = useState<string | null>(null);
  const retouche = p?.changements.some((c) => (retouches[c.cle] ?? c.apres) !== c.apres) ?? false;

  function lancer<T extends object>(geste: () => Promise<ResultatAction<T>>, succes: (r: T) => string) {
    setErreur(null);
    demarrer(async () => {
      const resultat = await geste();
      if (resultat.ok) toast.success(succes(resultat));
      else setErreur(resultat.erreur);
    });
  }

  return (
    <CarteSection
      titre="Retour du client"
      icone={MessageSquareWarning}
      teinte="violet"
      description={`${retour.auteurNom}, le ${formatDateHeure(retour.depuis)}`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <blockquote className="rounded-[14px] bg-info-50 px-3.5 py-3">
          <TexteAvecExemples texte={retour.texte} className={CLASSE_TEXTE} />
        </blockquote>

        {!retour.modifiable && (
          <Encart teinte="or">
            Cette publication est déjà partie, ou déposée chez le réseau : une correction se fait là-bas.
          </Encart>
        )}

        {retour.suspendue && (
          <Encart teinte="or" titre="Publication arrêtée">
            Le retour du client l&apos;a arrêtée : elle ne partira pas tant qu&apos;elle n&apos;est pas validée ici. Elle garde sa date.
          </Encart>
        )}

        {retour.attendClient && (
          <Encart titre="En attente de sa réponse">
            Ta question est partie, par e-mail et dans son espace. Dès qu&apos;il répond, Claude prépare la correction.
          </Encart>
        )}

        {p?.question && (
          <section aria-label="Question au client" className="flex min-w-0 flex-col gap-3 rounded-[14px] bg-navy-50 p-3.5">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
              <Sparkles aria-hidden="true" className="size-4 shrink-0 text-navy-500" />
              Il manque une précision
            </h3>
            <p className="text-sm leading-relaxed text-foreground">{p.resume}</p>
            <textarea
              aria-label="Question au client"
              value={question ?? p.question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={COMMENTAIRE_MAX}
              disabled={enCours}
              className={cn(CLASSE_ZONE_TEXTE, "field-sizing-content min-h-24")}
            />
            <Button
              type="button"
              size="lg"
              className="sm:self-start"
              disabled={enCours || (question ?? p.question).trim() === ""}
              onClick={() =>
                lancer(
                  () => envoyerQuestion({ publicationId, propositionId: p.id, texte: question ?? p.question }),
                  () => "Question envoyée au client.",
                )
              }
            >
              {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
              Envoyer la question au client
            </Button>
            <p className={CLASSE_AIDE}>Elle part à ton nom, par e-mail et dans son espace. La publication reste arrêtée jusqu&apos;à sa réponse.</p>
          </section>
        )}

        {p && !p.question && (
          <section aria-label="Proposition de Claude" className="flex min-w-0 flex-col gap-3 rounded-[14px] bg-navy-50 p-3.5">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
              <Sparkles aria-hidden="true" className="size-4 shrink-0 text-navy-500" />
              {p.aLaMain ? "Claude te laisse cette demande" : "Claude propose une correction"}
            </h3>
            <p className="text-sm leading-relaxed text-foreground">{p.resume}</p>
            {p.changements.map((c) => (
              <div key={c.cle} className="min-w-0">
                <p className="mb-1.5 text-[13px] font-bold text-foreground">{c.libelle}</p>
                <div className="grid min-w-0 gap-2 md:grid-cols-2">
                  <Colonne titre="Aujourd'hui">
                    <p className={CLASSE_TEXTE}>{c.avant || "(vide)"}</p>
                  </Colonne>
                  <Colonne titre={c.fixe ? "Proposé" : "Proposé (tu peux le modifier)"}>
                    {c.fixe ? (
                      <p className={CLASSE_TEXTE}>{c.apres}</p>
                    ) : (
                      <textarea
                        aria-label={`${c.libelle}, proposé`}
                        value={retouches[c.cle] ?? c.apres}
                        onChange={(e) => setRetouches((r) => ({ ...r, [c.cle]: e.target.value }))}
                        disabled={enCours}
                        className={cn(CLASSE_ZONE_TEXTE, "field-sizing-content min-h-20")}
                      />
                    )}
                  </Colonne>
                </div>
              </div>
            ))}
            {p.medias && (
              <div className="min-w-0">
                <p className="mb-1.5 text-[13px] font-bold text-foreground">Visuels</p>
                <div className="grid min-w-0 gap-2 md:grid-cols-2">
                  <Colonne titre="Aujourd'hui">
                    <MediasPublication medias={medias} taille="petite" />
                  </Colonne>
                  <Colonne titre="Proposé">
                    <MediasPublication medias={p.medias} taille="petite" />
                  </Colonne>
                </div>
              </div>
            )}
            {!p.aLaMain && (
              <>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    size="lg"
                    disabled={enCours}
                    onClick={() =>
                      lancer(
                        () => accepterCorrection({ publicationId, propositionId: p.id, retouches }),
                        (r) =>
                          r.aRenvoyer
                            ? "Correction appliquée. Renvoie la publication en validation."
                            : "Correction appliquée. Le client voit son retour traité.",
                      )
                    }
                  >
                    {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Check aria-hidden="true" />}
                    {retouche ? "Valider avec mes modifications" : "Valider la correction"}
                    {retour.suspendue && " et remettre en ligne"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={enCours}
                    onClick={() =>
                      lancer(
                        () => refuserCorrection({ publicationId, propositionId: p.id }),
                        () => "Proposition refusée. Corrige la publication à la main.",
                      )
                    }
                  >
                    <X aria-hidden="true" />
                    Refuser, je corrige moi-même
                  </Button>
                </div>
                <p className={CLASSE_AIDE}>
                  Si tu valides, le client voit sa publication à jour et son retour traité. Il ne voit pas cette proposition.
                  {p.imageCreee && " L'étiquette « contenu créé par IA » se pose toute seule sur Instagram et TikTok."}
                </p>
              </>
            )}
          </section>
        )}

        <form
          className="flex min-w-0 flex-col gap-3"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            lancer(
              () => repondreAuRetour({ publicationId, texte: reponse }),
              () => "Réponse envoyée, retour traité.",
            );
          }}
        >
          <div>
            <label htmlFor={`${id}-reponse`} className={CLASSE_LIBELLE}>
              Un mot au client <span className="font-medium text-muted-foreground">(facultatif)</span>
            </label>
            <textarea
              id={`${id}-reponse`}
              value={reponse}
              onChange={(e) => setReponse(e.target.value)}
              rows={3}
              maxLength={COMMENTAIRE_MAX}
              disabled={enCours}
              aria-describedby={`${id}-aide`}
              className={CLASSE_ZONE_TEXTE}
            />
            <p id={`${id}-aide`} className={CLASSE_AIDE}>
              Il part à ton nom, par e-mail et dans son espace.
            </p>
          </div>
          {erreur && (
            <Encart teinte="rouge" alerte>
              {erreur}
            </Encart>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" variant={p && !p.aLaMain ? "outline" : "default"} size="lg" disabled={enCours || reponse.trim() === ""}>
              <Send aria-hidden="true" />
              {retour.suspendue ? "Répondre et valider telle quelle" : "Répondre et marquer traité"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="lg"
              disabled={enCours}
              onClick={() => lancer(() => marquerRetourTraite({ publicationId }), () => (retour.suspendue ? "Validée : elle partira à la date prévue." : "Retour traité."))}
            >
              {retour.suspendue ? "Valider telle quelle, sans répondre" : "Marquer traité sans répondre"}
            </Button>
          </div>
        </form>
      </div>
    </CarteSection>
  );
}
