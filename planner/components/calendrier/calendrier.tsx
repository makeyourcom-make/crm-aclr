"use client";

/**
 * Le calendrier de l'équipe : barre d'outils, grille (mois ou semaine) sur
 * ordinateur, agenda en dessous de 1024 px, liste « Sans date », légende.
 *
 * Déplacer une carte sur un autre jour garde son heure : la carte bouge tout
 * de suite, le serveur confirme ensuite (ou refuse, et la carte revient à sa
 * place avec un message).
 */
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CalendarPlus, Globe, Plus, SearchX, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";

import { daterPublication, replanifierPublication } from "@/app/(app)/planner/calendrier/actions";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { buttonVariants } from "@planner/components/ui/button";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { villeDuFuseau } from "@planner/lib/dates";
import { formatNombre } from "@planner/lib/format";
import { nomPublication } from "@planner/lib/publications/nom";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

import { Agenda } from "./agenda";
import { BarreOutils } from "./barre-outils";
import {
  avecNouvelleHeure,
  heureApresDepot,
  heureLocaleDe,
  hrefCalendrier,
  hrefNouvellePublication,
  jourPourNouvelle,
  nombreDeFiltres,
  repartirParJour,
  type ParametresCalendrier,
} from "./calcul";
import { CarteFantome } from "./carte-calendrier";
import { DialogueDate, quandEnClair } from "./dialogue-date";
import { DialogueJour } from "./dialogue-jour";
import { ANNONCES, CapteurPointeur, CONSIGNES, coordonneesClavier, detecterJour, jourDepuisId } from "./glisser";
import { GrilleMois, GrilleSemaine } from "./grille";
import { Legende } from "./legende";
import { SansDate } from "./sans-date";
import type { MarqueCalendrier } from "./selecteur-client";

export interface PropsCalendrier {
  parametres: ParametresCalendrier;
  /** Jours affichés (« 2026-12-07 »), lundi en tête. */
  jours: string[];
  /** Aujourd'hui, dans le fuseau de l'agence. */
  aujourdhui: string;
  marques: MarqueCalendrier[];
  /** Publications datées de la période, déjà filtrées. */
  publications: PublicationVue[];
  /** La période contient plus de publications qu'on ne peut en afficher. */
  totalPeriode: number;
  limitePeriode: number;
  /** Brouillons sans date pour le filtre en cours. */
  sansDate: PublicationVue[];
  totalSansDate: number;
}

interface Listes {
  datees: PublicationVue[];
  sansDate: PublicationVue[];
}

/** Liste vide partagée : une référence stable pour un jour sans publication. */
const AUCUNE: PublicationVue[] = [];

interface Deplacement {
  id: string;
  heureLocale: string;
}

/** Affichage immédiat d'un déplacement, avant la réponse du serveur. */
function appliquerDeplacement(listes: Listes, deplacement: Deplacement): Listes {
  const source =
    listes.datees.find((p) => p.id === deplacement.id) ??
    listes.sansDate.find((p) => p.id === deplacement.id);
  if (!source) return listes;
  return {
    datees: [
      ...listes.datees.filter((p) => p.id !== deplacement.id),
      avecNouvelleHeure(source, deplacement.heureLocale),
    ],
    sansDate: listes.sansDate.filter((p) => p.id !== deplacement.id),
  };
}

export function Calendrier({
  parametres,
  jours,
  aujourdhui,
  marques,
  publications,
  totalPeriode,
  limitePeriode,
  sansDate,
  totalSansDate,
}: PropsCalendrier) {
  const router = useRouter();
  const [enNavigation, demarrerNavigation] = useTransition();
  const [enDeplacement, demarrerDeplacement] = useTransition();
  const [listes, deplacerDansListes] = useOptimistic<Listes, Deplacement>(
    { datees: publications, sansDate },
    appliquerDeplacement,
  );
  const [glissee, setGlissee] = useState<PublicationVue | null>(null);
  const [jourOuvert, setJourOuvert] = useState<string | null>(null);
  const [aDater, setADater] = useState<PublicationVue | null>(null);

  const parJour = useMemo(() => repartirParJour(listes.datees, jours), [listes.datees, jours]);
  const nbAffichees = useMemo(
    () => [...parJour.values()].reduce((total, liste) => total + liste.length, 0),
    [parJour],
  );

  const marqueChoisie = marques.find((m) => m.id === parametres.marque) ?? null;
  const avecMarque = marqueChoisie === null;
  // Tous les clients : la ville accompagne l'heure quand le fuseau diffère.
  const avecVille = marqueChoisie === null;
  const nbFiltres = nombreDeFiltres(parametres);
  const hrefNouvelle = hrefNouvellePublication({
    date: jourPourNouvelle(jours, aujourdhui),
    marque: parametres.marque,
  });

  const naviguer = useCallback(
    (href: string) => demarrerNavigation(() => router.push(href, { scroll: false })),
    [router],
  );

  const capteurs = useSensors(
    useSensor(CapteurPointeur, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: coordonneesClavier }),
  );

  /** Enregistre une nouvelle date ; `annulable` propose de revenir en arrière. */
  function changerHeure(publication: PublicationVue, heureLocale: string, annulable: boolean) {
    const avant = heureLocaleDe(publication);
    const nom = nomPublication(publication, 40);
    demarrerDeplacement(async () => {
      deplacerDansListes({ id: publication.id, heureLocale });
      const saisie = { id: publication.id, heureLocale };
      const resultat = publication.dateProgrammee
        ? await replanifierPublication(saisie)
        : await daterPublication(saisie);
      if (!resultat.ok) {
        // La carte revient d'elle-même à sa place : l'affichage immédiat est abandonné.
        toast.error(resultat.erreur);
        return;
      }
      const retenue = resultat.heureLocale ?? heureLocale;
      toast.success(`« ${nom} » : ${quandEnClair(retenue)}.`, {
        action:
          annulable && avant
            ? {
                label: "Annuler",
                onClick: () => changerHeure(avecNouvelleHeure(publication, retenue), avant, false),
              }
            : undefined,
      });
    });
  }

  function auDebut({ active }: DragStartEvent) {
    const publication = (active.data.current as { publication?: PublicationVue } | undefined)?.publication;
    setGlissee(publication ?? null);
  }

  function auDepot({ active, over }: DragEndEvent) {
    setGlissee(null);
    const publication = (active.data.current as { publication?: PublicationVue } | undefined)?.publication;
    const jour = jourDepuisId(over?.id);
    if (!publication || !jour) return;
    const heureLocale = heureApresDepot(publication, jour);
    if (heureLocale) changerHeure(publication, heureLocale, true);
  }

  function ouvrirDate(publication: PublicationVue) {
    setJourOuvert(null);
    setADater(publication);
  }

  const propsGrille = {
    jours,
    parJour,
    reference: parametres.date,
    aujourdhui,
    marque: parametres.marque,
    avecMarque,
    avecVille,
    glisseEnCours: glissee !== null,
    onOuvrirJour: setJourOuvert,
    onChangerDate: ouvrirDate,
  };

  const vide = nbAffichees === 0;

  return (
    <div className="pb-16 md:pb-0">
      <BarreOutils
        parametres={parametres}
        aujourdhui={aujourdhui}
        marques={marques}
        nbPublications={nbAffichees}
        naviguer={naviguer}
        enAttente={enNavigation}
      />

      <p role="status" className="sr-only">
        {enDeplacement ? "Enregistrement de la nouvelle date…" : ""}
      </p>

      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {totalPeriode > limitePeriode && (
          <Encart teinte="or" icone={TriangleAlert} titre="Tout n'est pas affiché">
            Cette période compte {formatNombre(totalPeriode)} publications ; seules les{" "}
            {formatNombre(limitePeriode)} premières sont affichées. Choisis un client ou passe à la
            semaine pour tout voir.
          </Encart>
        )}
        {marqueChoisie && marqueChoisie.fuseau !== FUSEAU_PAR_DEFAUT && (
          <Encart teinte="bleu" icone={Globe}>
            Les heures de {marqueChoisie.nom} sont affichées à l&apos;heure de{" "}
            {villeDuFuseau(marqueChoisie.fuseau)}.
          </Encart>
        )}
      </div>

      {vide && (
        <EtatVide
          className={cn("mb-4 py-7", nbFiltres === 0 && "lg:py-6")}
          icone={nbFiltres > 0 ? SearchX : CalendarPlus}
          teinte="violet"
          titre={nbFiltres > 0 ? "Aucune publication ne correspond" : "Rien de prévu sur cette période"}
          description={
            nbFiltres > 0
              ? "Aucune publication datée sur cette période avec ces filtres."
              : "Crée la première publication : elle apparaîtra ici, à son jour."
          }
          action={
            nbFiltres > 0 ? (
              <Link
                href={hrefCalendrier({ ...parametres, marque: null, reseau: null, etat: null }, aujourdhui)}
                scroll={false}
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Effacer les filtres
              </Link>
            ) : (
              <Link href={hrefNouvelle} className={buttonVariants({ variant: "default", size: "lg" })}>
                <Plus aria-hidden="true" />
                Créer une publication
              </Link>
            )
          }
        />
      )}

      <DndContext
        id="calendrier-glisser"
        sensors={capteurs}
        collisionDetection={detecterJour}
        accessibility={{ announcements: ANNONCES, screenReaderInstructions: CONSIGNES }}
        onDragStart={auDebut}
        onDragEnd={auDepot}
        onDragCancel={() => setGlissee(null)}
      >
        <div
          className={cn(
            "flex flex-col gap-4 transition-opacity 2xl:flex-row 2xl:items-start",
            enNavigation && "opacity-60",
          )}
          aria-busy={enNavigation}
        >
          {listes.sansDate.length > 0 && (
            <SansDate
              publications={listes.sansDate}
              total={totalSansDate}
              avecMarque={avecMarque}
              onChangerDate={ouvrirDate}
              className="max-lg:order-2 2xl:sticky 2xl:top-28 2xl:order-2 2xl:max-h-[calc(100dvh-8.5rem)] 2xl:w-64 2xl:shrink-0 2xl:overflow-y-auto"
            />
          )}

          <div className="min-w-0 flex-1 max-lg:order-1">
            <div className="hidden lg:block">
              {parametres.vue === "mois" ? <GrilleMois {...propsGrille} /> : <GrilleSemaine {...propsGrille} />}
              <Legende className="mt-4" />
            </div>
            {!vide && (
              <div className="lg:hidden">
                <Agenda
                  jours={jours}
                  parJour={parJour}
                  aujourdhui={aujourdhui}
                  marque={parametres.marque}
                  avecMarque={avecMarque}
                  avecVille={avecVille}
                  onChangerDate={ouvrirDate}
                />
              </div>
            )}
          </div>
        </div>

        <DragOverlay dropAnimation={null}>
          {glissee ? <CarteFantome publication={glissee} avecMarque={avecMarque} avecVille={avecVille} /> : null}
        </DragOverlay>
      </DndContext>

      {/* Téléphone : bouton flottant, au-dessus de la barre d'onglets. */}
      <Link
        href={hrefNouvelle}
        className={cn(
          buttonVariants({ variant: "default", size: "lg" }),
          "fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 rounded-full pr-5 pl-4 shadow-arena-lg md:hidden",
        )}
      >
        <Plus aria-hidden="true" />
        Nouvelle publication
      </Link>

      <DialogueJour
        jour={jourOuvert}
        publications={jourOuvert ? (parJour.get(jourOuvert) ?? AUCUNE) : AUCUNE}
        aujourdhui={aujourdhui}
        marque={parametres.marque}
        avecMarque={avecMarque}
        avecVille={avecVille}
        onChangerDate={ouvrirDate}
        onFermer={() => setJourOuvert(null)}
      />
      <DialogueDate publication={aDater} aujourdhui={aujourdhui} onFermer={() => setADater(null)} />
    </div>
  );
}
