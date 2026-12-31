"use client";

/**
 * Carte détaillée d'une publication à valider : date en clair, canaux, texte
 * entier, médias, aperçu par canal, commentaires, puis les gestes
 * (approuver, demander une modification, commenter).
 *
 * La même carte sert à /espace et à /p/[jeton] : seules les actions reçues
 * changent. Les boutons affichés dépendent du `mode` ; le serveur revérifie de
 * toute façon le droit à chaque geste.
 */
import {
  CalendarDays,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Eye,
  Loader2,
  MessageSquarePlus,
  PencilLine,
  Send,
} from "lucide-react";
import { useId, useRef, useState } from "react";

import { ApercuReseau } from "@planner/components/commun/apercu-reseau";
import { Encart } from "@planner/components/commun/encart";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import {
  CLASSE_AIDE,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_ZONE_TEXTE,
} from "@planner/components/commun/styles-formulaire";
import { ChampExemples } from "@planner/components/exemples/champ-exemples";
import { Button } from "@planner/components/ui/button";
import { etatPourClient } from "@planner/components/validation/etat-client";
import { FilCommentaires } from "@planner/components/validation/fil-commentaires";
import { MediasPublication } from "@planner/components/validation/medias-publication";
import type {
  ActionsValidation,
  ModeValidation,
  PublicationAValider,
} from "@planner/components/validation/types";
import { JOURS_SANS_VALIDATION } from "@planner/lib/blog/delai";
import { formatDansFuseau } from "@planner/lib/dates";
import { envoiEnCours, messageComplet, SANS_EXEMPLE } from "@planner/lib/exemples/regles";
import { LIBELLES_FORMAT } from "@planner/lib/labels";
import type { CommentaireVue } from "@planner/lib/publications/vues";
import { RESEAUX, texteEffectif } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

type Geste = "approuver" | "modification" | "commentaire";

const PANNE =
  "La demande n'est pas partie. Vérifiez votre connexion à Internet, puis réessayez.";

export interface CarteValidationProps {
  publication: PublicationAValider;
  mode: ModeValidation;
  actions: Pick<ActionsValidation, "approuver" | "demanderModification" | "commenter" | "preparerExemple">;
  /** La publication quitte la file (approuvée, ou modification demandée). */
  onTraitee(id: string, geste: "approuvee" | "modification"): void;
  /** Une action d'ensemble est en cours : les boutons attendent. */
  enPause?: boolean;
}

export function CarteValidation({
  publication,
  mode,
  actions,
  onTraitee,
  enPause = false,
}: CarteValidationProps) {
  const id = useId();
  const zoneTexte = useRef<HTMLTextAreaElement>(null);

  // Texte propre à certains canaux : l'aperçu s'ouvre d'office, pour que la
  // personne lise ce qui partira vraiment.
  const variantes = publication.cibles.filter(
    (c) => c.texte !== null && c.texte.trim() !== "" && c.texte !== publication.texte,
  );
  const [apercuOuvert, setApercuOuvert] = useState(variantes.length > 0);
  const [panneau, setPanneau] = useState<"modification" | "commentaire" | null>(null);
  const [texte, setTexte] = useState("");
  const [exemples, setExemples] = useState(SANS_EXEMPLE);
  const [erreurChamp, setErreurChamp] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [enCours, setEnCours] = useState<Geste | null>(null);
  const [commentairesRecus, setCommentairesRecus] = useState<CommentaireVue[] | null>(null);

  // Après un envoi, la liste rendue par l'action fait foi jusqu'à ce que la
  // page rafraîchie en apporte une au moins aussi longue.
  const commentaires =
    commentairesRecus && commentairesRecus.length >= publication.commentaires.length
      ? commentairesRecus
      : publication.commentaires;

  const occupe = enCours !== null || enPause;
  const inactif = mode === "apercu";
  const texteCommun = publication.texte.trim();
  const titre = (publication.titre ?? "").trim();
  const enRetard = publication.etat === "validation_en_retard";
  // Date courte pour l'en-tête des aperçus, toujours dans le fuseau de la marque.
  const quandCourt = publication.dateProgrammee
    ? formatDansFuseau(new Date(publication.dateProgrammee), publication.fuseau, "EEE d MMM · HH:mm")
    : null;

  function ouvrirPanneau(lequel: "modification" | "commentaire") {
    setPanneau(lequel);
    setTexte("");
    setExemples(SANS_EXEMPLE);
    setErreurChamp(null);
    setErreur(null);
    setInfo(null);
    // La zone de texte n'existe qu'au rendu suivant.
    requestAnimationFrame(() => zoneTexte.current?.focus());
  }

  function fermerPanneau() {
    setPanneau(null);
    setTexte("");
    setErreurChamp(null);
  }

  async function approuver() {
    setErreur(null);
    setInfo(null);
    setEnCours("approuver");
    try {
      const resultat = await actions.approuver({ id: publication.id });
      if (resultat.ok) onTraitee(publication.id, "approuvee");
      else setErreur(resultat.erreur);
    } catch {
      setErreur(PANNE);
    } finally {
      setEnCours(null);
    }
  }

  async function envoyer(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    if (!panneau || occupe) return;
    if (texte.trim() === "") {
      setErreurChamp(
        panneau === "modification"
          ? "Dites ce qu'il faut changer : l'agence en a besoin pour corriger la publication."
          : "Écrivez votre commentaire avant de l'envoyer.",
      );
      zoneTexte.current?.focus();
      return;
    }
    const message = messageComplet(texte, exemples, true);
    if ("erreur" in message) {
      setErreurChamp(message.erreur);
      return;
    }
    setErreurChamp(null);
    setErreur(null);
    setInfo(null);
    setEnCours(panneau);
    try {
      if (panneau === "modification") {
        const resultat = await actions.demanderModification({ id: publication.id, texte: message.texte });
        if (resultat.ok) onTraitee(publication.id, "modification");
        else setErreurChamp(resultat.erreur);
      } else {
        const resultat = await actions.commenter({ id: publication.id, texte: message.texte });
        if (resultat.ok) {
          setCommentairesRecus(resultat.commentaires);
          setInfo("Votre commentaire est envoyé à l'agence.");
          fermerPanneau();
        } else {
          setErreurChamp(resultat.erreur);
        }
      }
    } catch {
      setErreurChamp(PANNE);
    } finally {
      setEnCours(null);
    }
  }

  return (
    <article
      id={`publication-${publication.id}`}
      aria-labelledby={`${id}-titre`}
      className="flex min-w-0 scroll-mt-24 flex-col rounded-[20px] border border-border bg-card text-card-foreground shadow-arena"
    >
      {/* Quand et où */}
      <header className="flex min-w-0 flex-col gap-2.5 border-b border-border px-4 py-4 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <CalendarDays aria-hidden="true" className="size-[18px] shrink-0 text-navy-500" />
          <h2
            id={`${id}-titre`}
            className="min-w-0 font-display text-[17px] leading-snug font-extrabold tracking-[-0.01em] text-foreground"
          >
            {publication.quand ?? "Date à confirmer"}
          </h2>
          {publication.quandRelatif && (
            <span className="rounded-full bg-info-50 px-2 py-0.5 text-xs font-bold text-info-700">
              {publication.quandRelatif}
            </span>
          )}
        </div>
        {publication.cibles.length > 0 && (
          <ul className="flex min-w-0 flex-wrap gap-x-3.5 gap-y-1.5" aria-label="Sera publiée sur">
            {publication.cibles.map((cible) => (
              <li key={cible.id} className="flex min-w-0 items-center gap-1.5">
                <PastilleReseau reseau={cible.reseau} taille="sm" avecLibelle libelle={cible.canalLibelle} />
                <span className="shrink-0 text-xs font-medium text-muted-foreground">
                  {LIBELLES_FORMAT[cible.format]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </header>

      {/* Ce qui sera publié */}
      <div className="flex min-w-0 flex-col gap-4 px-4 py-4 sm:px-5">
        {enRetard && (
          <Encart teinte="or" icone={CircleAlert}>
            {etatPourClient("validation_en_retard").detail}
            {publication.cibles.some((c) => c.format === "ARTICLE") &&
              ` Sans réponse de votre part, l'article est mis en ligne ${JOURS_SANS_VALIDATION} jours après la date prévue.`}
          </Encart>
        )}

        {titre && <p className="text-xs font-bold text-muted-foreground">{titre}</p>}

        {texteCommun ? (
          <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap text-foreground">
            {publication.texte}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground italic">
            Pas de texte commun : ouvrez l&apos;aperçu pour voir ce qui sera publié.
          </p>
        )}

        {variantes.length > 0 && texteCommun && (
          <p className="text-xs leading-relaxed font-medium text-muted-foreground">
            Le texte est adapté pour {variantes.map((c) => RESEAUX[c.reseau].libelle).join(", ")} : il
            se lit dans l&apos;aperçu ci-dessous.
          </p>
        )}

        <MediasPublication medias={publication.medias} />

        {publication.cibles.length > 0 && (
          <div className="min-w-0">
            <button
              type="button"
              aria-expanded={apercuOuvert}
              aria-controls={`${id}-apercu`}
              onClick={() => setApercuOuvert((o) => !o)}
              className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-[12px] px-2 text-sm font-bold text-info-700 outline-none transition-colors hover:bg-info-50 focus-visible:ring-4 focus-visible:ring-navy-100"
            >
              <Eye aria-hidden="true" className="size-4" />
              {apercuOuvert ? "Masquer l'aperçu" : "Voir l'aperçu"}
              <ChevronDown
                aria-hidden="true"
                className={cn("size-4 transition-transform", apercuOuvert && "rotate-180")}
              />
            </button>
            <div id={`${id}-apercu`} hidden={!apercuOuvert} className="mt-2">
              {apercuOuvert && (
                <ul className="grid min-w-0 gap-3 lg:grid-cols-2">
                  {publication.cibles.map((cible) => (
                    <li key={cible.id} className="min-w-0">
                      <ApercuReseau
                        reseau={cible.reseau}
                        format={cible.format}
                        compte={cible.canalLibelle}
                        texte={texteEffectif(publication, cible)}
                        titre={cible.titre}
                        medias={publication.medias}
                        options={cible.options}
                        marque={publication.marque}
                        quand={quandCourt}
                        premierCommentaire={publication.premierCommentaire}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {commentaires.length > 0 && (
          <section aria-labelledby={`${id}-fil`} className="min-w-0 border-t border-border pt-4">
            <h3 id={`${id}-fil`} className="mb-2.5 text-xs font-extrabold text-foreground">
              Échanges avec l&apos;agence
            </h3>
            <FilCommentaires commentaires={commentaires} />
          </section>
        )}
      </div>

      {/* Les gestes */}
      <footer className="flex min-w-0 flex-col gap-3 rounded-b-[20px] border-t border-border bg-navy-50/50 px-4 py-4 sm:px-5">
        <div role="status" aria-live="polite" className={info ? undefined : "sr-only"}>
          {info && (
            <Encart teinte="vert" icone={CircleCheck}>
              {info}
            </Encart>
          )}
        </div>
        {erreur && (
          <Encart teinte="rouge" icone={CircleAlert} alerte>
            {erreur}
          </Encart>
        )}

        {panneau ? (
          <form onSubmit={envoyer} noValidate className="flex min-w-0 flex-col gap-3">
            <div>
              <label htmlFor={`${id}-texte`} className={CLASSE_LIBELLE}>
                {panneau === "modification" ? "Que faut-il changer ?" : "Votre commentaire"}
              </label>
              <textarea
                id={`${id}-texte`}
                ref={zoneTexte}
                value={texte}
                onChange={(e) => {
                  setTexte(e.target.value);
                  if (erreurChamp) setErreurChamp(null);
                }}
                rows={4}
                maxLength={5000}
                required
                disabled={enCours !== null}
                aria-invalid={erreurChamp ? "true" : undefined}
                aria-describedby={erreurChamp ? `${id}-erreur` : `${id}-aide`}
                className={CLASSE_ZONE_TEXTE}
                placeholder={
                  panneau === "modification"
                    ? "Par exemple : remplacer la deuxième photo, corriger l'horaire…"
                    : "Votre message pour l'agence"
                }
              />
              {erreurChamp ? (
                <p id={`${id}-erreur`} role="alert" className={CLASSE_ERREUR_CHAMP}>
                  {erreurChamp}
                </p>
              ) : (
                <p id={`${id}-aide`} className={CLASSE_AIDE}>
                  {panneau === "modification"
                    ? "L'agence corrige la publication, puis vous la propose à nouveau."
                    : "Votre commentaire est lu par l'agence. La publication reste en attente de validation."}
                </p>
              )}
            </div>
            <ChampExemples vous valeur={exemples} changer={setExemples} preparer={(f) => actions.preparerExemple({ id: publication.id, ...f })} disabled={enCours !== null} />
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button type="submit" size="lg" disabled={occupe || envoiEnCours(exemples)} className="sm:flex-1">
                {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
                {enCours
                  ? "Envoi en cours…"
                  : panneau === "modification"
                    ? "Envoyer la demande"
                    : "Envoyer le commentaire"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={enCours !== null}
                onClick={fermerPanneau}
              >
                Annuler
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex min-w-0 flex-col gap-2">
            {mode !== "lecture" && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  size="lg"
                  disabled={occupe || inactif}
                  onClick={approuver}
                  className="sm:flex-1"
                >
                  {enCours === "approuver" ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <Check aria-hidden="true" />
                  )}
                  {enCours === "approuver" ? "Approbation en cours…" : "Approuver"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={occupe || inactif}
                  onClick={() => ouvrirPanneau("modification")}
                  className="sm:flex-1"
                >
                  <PencilLine aria-hidden="true" />
                  Demander une modification
                </Button>
              </div>
            )}
            <Button
              type="button"
              variant={mode === "lecture" ? "outline" : "ghost"}
              size="lg"
              disabled={occupe || inactif}
              onClick={() => ouvrirPanneau("commentaire")}
              className="sm:self-start"
            >
              <MessageSquarePlus aria-hidden="true" />
              Ajouter un commentaire
            </Button>
          </div>
        )}
      </footer>
    </article>
  );
}
