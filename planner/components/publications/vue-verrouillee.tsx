"use client";

/**
 * Publication dont le contenu ne se modifie plus : envoi commencé, publiée,
 * en échec ou annulée. Lecture seule, avec pour chaque canal son état en mots
 * simples, le lien une fois en ligne, l'erreur et le bouton « Relancer », ou
 * « Marquer comme publiée » pour un canal publié à la main.
 *
 * Une publication en échec a trois sorties : relancer, dupliquer pour
 * corriger, annuler.
 */
import {
  Ban,
  CalendarCheck,
  Camera,
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  RotateCw,
  Send,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import { marquerCanalPublie, relancerCanal } from "@/app/(app)/planner/publications/actions";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_ERREUR_CHAMP,
  CLASSE_LIBELLE,
} from "@planner/components/commun/styles-formulaire";
import { TEINTES, type Teinte } from "@planner/components/commun/teintes";
import { ActionsArticle } from "@planner/components/publications/actions-article";
import { Apercus } from "@planner/components/publications/apercus";
import { DialogueConfirmation } from "@planner/components/publications/dialogues";
import { MenuActions } from "@planner/components/publications/menu-actions";
import { aVerifierAvantRelance, etatDuCanal } from "@planner/components/publications/textes";
import { Button } from "@planner/components/ui/button";
import { formatDateHeure } from "@planner/lib/format";
import { LIBELLES_FORMAT } from "@planner/lib/labels";
import type { CibleVue, MarqueResume, PublicationVue } from "@planner/lib/publications/vues";
import { reglagesAFaireALaMain } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export interface VueVerrouilleeProps {
  publication: PublicationVue;
  /** Clients vers lesquels on peut dupliquer. */
  marques: readonly MarqueResume[];
  /** Premier jour proposé pour une copie (« 2026-12-07T00:00 »). */
  minCopie?: string;
  /** Par cible : identifiant de la capture prise par la fenêtre connectée, s'il y en a une. */
  preuves?: Record<string, string>;
  /** Affiché sous les canaux (commentaires, historique). */
  apres?: ReactNode;
}

interface Bandeau {
  teinte: Teinte;
  icone: LucideIcon;
  titre: string;
  texte: string;
}

function bandeau(publication: PublicationVue): Bandeau {
  const enEchec = publication.cibles.filter((c) => c.statut === "ERREUR").length;
  switch (publication.etat) {
    case "publiee":
      return {
        teinte: "vert",
        icone: CircleCheck,
        titre: "Publiée sur tous les canaux",
        texte: publication.publieLe
          ? `Terminé le ${formatDateHeure(publication.publieLe, publication.fuseau)}. Pour la republier ou t'en inspirer, duplique-la.`
          : "Pour la republier ou t'en inspirer, duplique-la.",
      };
    case "partielle":
      return {
        teinte: "or",
        icone: TriangleAlert,
        titre: "Publiée en partie",
        texte: `${enEchec > 1 ? `${enEchec} canaux ont échoué` : "Un canal a échoué"}, le reste est en ligne. Tu peux relancer l'envoi en échec, dupliquer la publication pour la corriger, ou annuler ce qui reste.`,
      };
    case "echec":
      return {
        teinte: "rouge",
        icone: CircleAlert,
        titre: "La publication a échoué",
        texte:
          "Rien n'est en ligne. Trois sorties possibles : relancer l'envoi tel quel, dupliquer la publication pour la corriger, ou l'annuler.",
      };
    case "annulee":
      return {
        teinte: "navy",
        icone: Ban,
        titre: "Publication annulée",
        texte: "Elle ne partira pas. Son contenu est gardé : tu peux la dupliquer pour repartir de là.",
      };
    case "deposee":
      return {
        teinte: "turquoise",
        icone: CalendarCheck,
        titre: "Programmée d'avance",
        texte: `${publication.dateProgrammee ? `Sortie prévue le ${formatDateHeure(publication.dateProgrammee, publication.fuseau)}. ` : ""}L'envoi d'avance a commencé : le contenu ne se modifie plus. Le détail de chaque compte, plus bas, dit si le réseau a déjà le post.`,
      };
    case "en_cours":
      return {
        teinte: "bleu",
        icone: Send,
        titre: "Publication en cours",
        texte:
          "L'heure est arrivée : le post part, ou le Planner vérifie qu'il est bien sorti. Le contenu ne se modifie plus. Actualise la page pour suivre l'avancée.",
      };
    default:
      return {
        teinte: "bleu",
        icone: Lock,
        titre: "Le contenu ne se modifie plus",
        texte: "L'envoi a commencé. Pour changer quelque chose, duplique la publication.",
      };
  }
}

export function VueVerrouillee({ publication, marques, minCopie, preuves, apres }: VueVerrouilleeProps) {
  const router = useRouter();
  const [actualisation, actualiser] = useTransition();
  const b = bandeau(publication);
  const enEchec = publication.etat === "echec" || publication.etat === "partielle";

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)] xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="min-w-0 space-y-5">
        <Encart teinte={b.teinte} icone={b.icone} titre={b.titre}>
          <p>{b.texte}</p>
          {(publication.etat === "en_cours" || publication.etat === "deposee") && (
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="mt-2"
              disabled={actualisation}
              onClick={() => actualiser(() => router.refresh())}
            >
              <RefreshCw aria-hidden="true" className={cn(actualisation && "animate-spin")} />
              {actualisation ? "Actualisation…" : "Actualiser"}
            </Button>
          )}
        </Encart>

        <CarteSection
          titre="Canal par canal"
          icone={Send}
          teinte="navy"
          description="Où en est la publication sur chaque canal."
        >
          <ul className="space-y-3">
            {publication.cibles.map((cible) => (
              <li key={cible.id}>
                <CarteCanal cible={cible} publication={publication} preuveId={preuves?.[cible.id]} />
              </li>
            ))}
          </ul>
        </CarteSection>

        <MenuActions
          publication={publication}
          marques={marques}
          minCopie={minCopie}
          enBoutons
          libelleDupliquer={enEchec ? "Dupliquer pour corriger" : "Dupliquer"}
        />
      </div>

      {/* Sur téléphone, le contenu vient avant les commentaires et l'historique. */}
      <aside
        aria-label="Aperçu"
        className="min-w-0 lg:sticky lg:top-4 lg:row-span-2 lg:self-start"
      >
        <h2 className="mb-3 font-display text-lg font-extrabold tracking-[-0.02em] text-foreground">
          {publication.statut === "PUBLIE" ? "Ce qui a été publié" : "Contenu"}
        </h2>
        <Apercus
          canaux={publication.cibles.map((cible) => ({
            canalId: cible.canalId,
            reseau: cible.reseau,
            libelle: cible.canalLibelle,
            format: cible.format,
            texte: cible.texte,
            titre: cible.titre,
            options: cible.options,
          }))}
          texte={publication.texte}
          medias={publication.medias}
          marque={publication.marque}
          heureLocale={publication.heureLocale}
          fuseau={publication.fuseau}
          premierCommentaire={publication.premierCommentaire}
        />
      </aside>

      {apres && <div className="min-w-0 space-y-5 lg:col-start-1">{apres}</div>}
    </div>
  );
}

// ───────────────────────── Un canal ─────────────────────────

function CarteCanal({
  cible,
  publication,
  preuveId,
}: {
  cible: CibleVue;
  publication: PublicationVue;
  preuveId?: string;
}) {
  const id = useId();
  const etat = etatDuCanal(cible, publication);
  const teinte = TEINTES[etat.teinte];
  const [enCours, demarrer] = useTransition();
  const [confirmation, setConfirmation] = useState(false);
  const [lien, setLien] = useState("");
  const [erreurLien, setErreurLien] = useState<string | null>(null);
  const aVerifier = aVerifierAvantRelance(cible);
  const relancable = cible.statut === "ERREUR" && publication.statut !== "ANNULE";

  // À publier à la main : les réglages à reprendre, comme dans l'e-mail de rappel.
  const aLaMain =
    cible.statut === "A_PUBLIER_MANUELLEMENT" ? reglagesAFaireALaMain(cible.reseau, cible.format, cible.options) : [];

  function relancer() {
    demarrer(async () => {
      const resultat = await relancerCanal({ cibleId: cible.id });
      setConfirmation(false);
      if (resultat.ok) {
        toast.success(`Envoi relancé pour ${cible.canalLibelle} : il repartira au prochain passage.`);
      } else {
        toast.error(resultat.erreur);
      }
    });
  }

  function marquerPubliee() {
    setErreurLien(null);
    demarrer(async () => {
      const resultat = await marquerCanalPublie({ cibleId: cible.id, urlPublique: lien });
      if (resultat.ok) {
        toast.success(`${cible.canalLibelle} : marquée comme publiée.`);
      } else {
        setErreurLien(resultat.erreur);
      }
    });
  }

  return (
    <article
      aria-label={`${cible.canalLibelle} : ${etat.titre}`}
      className="min-w-0 rounded-[14px] border border-border bg-card p-3.5"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2">
        <PastilleReseau reseau={cible.reseau} taille="md" />
        <div className="min-w-[8rem] flex-1">
          <p className="truncate text-sm font-extrabold text-foreground">{cible.canalLibelle}</p>
          <p className="truncate text-xs font-semibold text-muted-foreground">
            {LIBELLES_FORMAT[cible.format]}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-bold",
            teinte.fond,
            teinte.texte,
          )}
        >
          {etat.titre}
        </span>
      </div>

      <p
        className={cn(
          "mt-2.5 text-[13px] leading-relaxed break-words",
          cible.statut === "ERREUR" ? "font-semibold text-alert-700" : "text-muted-foreground",
        )}
      >
        {etat.detail}
      </p>

      {aLaMain.length > 0 && (
        <dl className="mt-2 space-y-1 text-[13px] leading-snug">
          {aLaMain.map((ligne) => (
            <div key={`${ligne.libelle}-${ligne.valeur}`} className="break-words">
              <dt className="inline font-bold text-foreground">{ligne.libelle} : </dt>
              <dd className="inline whitespace-pre-line text-muted-foreground">{ligne.valeur}</dd>
            </div>
          ))}
        </dl>
      )}

      {cible.statut === "ERREUR" && (cible.tentatives ?? 0) > 1 && (
        <p className="mt-1 text-xs font-medium text-muted-foreground">
          {cible.tentatives} essais ont déjà été faits.
        </p>
      )}

      {cible.statut === "PUBLIE" && cible.urlPublique && (
        <a
          href={cible.urlPublique}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-[10px] text-[13px] font-bold text-info-700 underline-offset-2 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          <ExternalLink aria-hidden="true" className="size-4" />
          Voir la publication en ligne
          <span className="sr-only"> (nouvel onglet)</span>
        </a>
      )}

      {cible.reseau === "SITE_WEB" && <ActionsArticle cible={cible} publicationId={publication.id} />}

      {preuveId && (
        <a
          href={`/api/planner/poste/preuve/${preuveId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 flex min-h-10 w-fit items-center gap-1.5 rounded-[10px] text-[13px] font-bold text-info-700 underline-offset-2 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          <Camera aria-hidden="true" className="size-4" />
          Voir la capture de la fenêtre
          <span className="sr-only"> pour {cible.canalLibelle} (nouvel onglet)</span>
        </a>
      )}

      {relancable && (
        <div className="mt-3 space-y-2">
          {aVerifier && (
            <p className="flex items-start gap-1.5 text-[13px] leading-snug font-semibold text-gold-700">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              Avant de relancer, vérifie sur le réseau que la publication n&apos;est pas déjà en
              ligne : elle partirait en double.
            </p>
          )}
          <Button
            type="button"
            size="lg"
            disabled={enCours}
            onClick={() => (aVerifier ? setConfirmation(true) : relancer())}
          >
            {enCours ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <RotateCw aria-hidden="true" />
            )}
            {enCours ? "Relance…" : "Relancer"}
            <span className="sr-only"> l&apos;envoi pour {cible.canalLibelle}</span>
          </Button>
        </div>
      )}

      {cible.statut === "A_PUBLIER_MANUELLEMENT" && (
        <form
          noValidate
          className="mt-3 space-y-2.5 border-t border-border pt-3"
          onSubmit={(evenement) => {
            evenement.preventDefault();
            marquerPubliee();
          }}
        >
          <div>
            <label htmlFor={`${id}-lien`} className={CLASSE_LIBELLE}>
              Lien de la publication (facultatif)
            </label>
            <input
              id={`${id}-lien`}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={lien}
              onChange={(e) => setLien(e.target.value)}
              disabled={enCours}
              aria-invalid={erreurLien ? true : undefined}
              aria-describedby={erreurLien ? `${id}-lien-erreur` : `${id}-lien-aide`}
              className={CLASSE_CHAMP}
            />
            {erreurLien ? (
              <p id={`${id}-lien-erreur`} role="alert" className={CLASSE_ERREUR_CHAMP}>
                {erreurLien}
              </p>
            ) : (
              <p id={`${id}-lien-aide`} className={CLASSE_AIDE}>
                Colle l&apos;adresse de la publication en ligne : le client pourra l&apos;ouvrir.
              </p>
            )}
          </div>
          <Button type="submit" size="lg" disabled={enCours}>
            {enCours ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <CircleCheck aria-hidden="true" />
            )}
            {enCours ? "Enregistrement…" : "Marquer comme publiée"}
          </Button>
        </form>
      )}

      <DialogueConfirmation
        ouvert={confirmation}
        onFermer={() => setConfirmation(false)}
        titre="As-tu vérifié sur le réseau ?"
        libelleConfirmer="Oui, relancer"
        libelleEnCours="Relance…"
        enCours={enCours}
        onConfirmer={relancer}
      >
        <p>
          L&apos;envoi précédent a peut-être abouti. Si la publication est déjà en ligne sur{" "}
          {cible.canalLibelle}, la relancer la publierait une seconde fois.
        </p>
      </DialogueConfirmation>
    </article>
  );
}
