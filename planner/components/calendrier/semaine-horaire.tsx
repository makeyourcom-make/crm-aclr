"use client";

/**
 * Calendrier d'un client, semaine par semaine et heure par heure (fiche du
 * client, onglet « Calendrier ») : sept colonnes, une ligne par heure, chaque
 * publication posée à son heure avec les réseaux qu'elle vise.
 *
 * « Meilleurs moments » (contrat, section 26) teinte chaque heure à la couleur
 * du réseau choisi, d'autant plus fort que l'audience du compte est en ligne ;
 * l'interrupteur « Afficher en pourcentage » écrit le chiffre dans la case
 * (100 % = l'heure la plus chargée de la semaine). Un compte sans mesure
 * n'affiche rien, et la raison est écrite sous la barre.
 *
 * Un clic sur une publication l'ouvre ; un clic sur une heure à venir ouvre
 * une nouvelle publication à ce jour et à cette heure. Tirer une publication
 * la déplace : autre jour, autre heure, au quart d'heure (contrat, section 71).
 */
import {
  DndContext,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
} from "@dnd-kit/core";
import { ChevronLeft, ChevronRight, Clock, Info, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useOptimistic, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { BadgeStatut } from "@planner/components/commun/badge-statut";
import { MiniatureMedia } from "@planner/components/commun/miniature-media";
import { PastilleReseau, PastillesReseaux } from "@planner/components/commun/pastille-reseau";
import { Button, buttonVariants } from "@planner/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@planner/components/ui/dropdown-menu";
import { formatDateHeure, pluriel } from "@planner/lib/format";
import type { MomentsCompte } from "@planner/lib/moments";
import { nomPublication } from "@planner/lib/publications/nom";
import { lienPublication } from "@planner/lib/publications/retour";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { RESEAUX } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

import {
  ajouterJours,
  avecNouvelleHeure,
  estDeplacable,
  estJourPasse,
  formaterJour,
  heureApresGlisser,
  heureLocaleDe,
  PAS_MINUTES,
  titrePeriode,
} from "./calcul";
import { CarteCalendrier, idGlisser } from "./carte-calendrier";
import { useChangerHeure, type Deplacement } from "./changer-heure";
import { quandEnClair } from "./dialogue-date";
import {
  ANNONCES_HORAIRE,
  bloquerClicApresGlisser,
  CapteurPointeur,
  CONSIGNES_HORAIRE,
  DEFILEMENT_DOUX,
  detecterJour,
  idJour,
  jourDepuisId,
} from "./glisser";

/** Hauteur d'une heure, en pixels. */
const HAUTEUR_HEURE = 52;
/** Hauteur d'une carte de publication, en pixels. */
const HAUTEUR_CARTE = 46;
/** Heure montrée en haut de la grille à l'ouverture. */
const PREMIERE_HEURE_VISIBLE = 6;
const HEURES = Array.from({ length: 24 }, (_, heure) => heure);
const AUCUN = "aucun";
/** Déplacement au clavier : jours et minutes de chaque flèche. */
const FLECHES: Record<string, { jours: number; minutes: number }> = {
  ArrowUp: { jours: 0, minutes: -PAS_MINUTES },
  ArrowDown: { jours: 0, minutes: PAS_MINUTES },
  ArrowLeft: { jours: -1, minutes: 0 },
  ArrowRight: { jours: 1, minutes: 0 },
};

export interface SemaineHoraireProps {
  marque: { id: string; nom: string };
  /** Les sept jours affichés, du lundi au dimanche (AAAA-MM-JJ). */
  jours: string[];
  /** Maintenant, dans le fuseau du client (« 2026-12-11T17:05 »). */
  maintenantLocal: string;
  publications: PublicationVue[];
  moments: MomentsCompte[];
  /** Début de l'adresse de la même fiche pour une autre semaine : on y ajoute un jour de cette semaine. */
  baseSemaine: string;
  jourPrecedent: string;
  jourSuivant: string;
  /** Faux pour un client archivé ou sans canal : les heures ne proposent pas de nouvelle publication. */
  peutPublier: boolean;
  erreurLecture?: string | null;
}

interface CartePlacee {
  publication: PublicationVue;
  /** Minutes depuis minuit. */
  minutes: number;
  heure: string;
  colonne: number;
  colonnes: number;
}

/** Range côte à côte les publications d'un même jour qui se chevauchent. */
function placer(publications: { publication: PublicationVue; minutes: number; heure: string }[]): CartePlacee[] {
  const dureeCarte = (HAUTEUR_CARTE / HAUTEUR_HEURE) * 60;
  const triees = [...publications].sort((a, b) => a.minutes - b.minutes);
  const placees: CartePlacee[] = [];
  let groupe: CartePlacee[] = [];
  let finDuGroupe = -1;
  const fermer = () => {
    const colonnes = Math.max(1, ...groupe.map((c) => c.colonne + 1));
    for (const carte of groupe) carte.colonnes = colonnes;
    placees.push(...groupe);
    groupe = [];
  };
  for (const entree of triees) {
    if (groupe.length > 0 && entree.minutes >= finDuGroupe) fermer();
    // Première colonne libre : celle dont la dernière carte est déjà finie.
    const occupees = new Map<number, number>();
    for (const carte of groupe) occupees.set(carte.colonne, Math.max(occupees.get(carte.colonne) ?? 0, carte.minutes + dureeCarte));
    let colonne = 0;
    while ((occupees.get(colonne) ?? -1) > entree.minutes) colonne++;
    groupe.push({ ...entree, colonne, colonnes: 1 });
    finDuGroupe = Math.max(finDuGroupe, entree.minutes + dureeCarte);
  }
  if (groupe.length > 0) fermer();
  return placees;
}

function teinte(couleur: string, pourcentage: number): string | undefined {
  if (pourcentage <= 0) return undefined;
  const hex = couleur.replace("#", "");
  const [r, v, b] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  if ([r, v, b].some(Number.isNaN)) return undefined;
  return `rgba(${r}, ${v}, ${b}, ${(0.05 + (pourcentage / 100) * 0.5).toFixed(3)})`;
}

/** Minutes depuis minuit d'une heure murale (« 2026-12-11T17:05 »). */
const minutesDe = (local: string) => Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));

/** Affichage immédiat d'un déplacement, avant la réponse du serveur. */
function appliquerDeplacement(publications: PublicationVue[], { id, heureLocale }: Deplacement): PublicationVue[] {
  return publications.map((p) => (p.id === id ? avecNouvelleHeure(p, heureLocale) : p));
}

function publicationGlissee(donnees: unknown): PublicationVue | null {
  return (donnees as { publication?: PublicationVue } | undefined)?.publication ?? null;
}

/** Où tomberait la carte tirée si on la lâchait maintenant. */
interface Cible {
  publication: PublicationVue;
  heureLocale: string;
  /** Heure déjà passée : le dépôt sera refusé. */
  passee: boolean;
  /** Déplacement au clavier : la grille suit l'aperçu. */
  auClavier: boolean;
}

/** Colonne d'un jour ; un jour passé n'accepte pas de dépôt. */
function ColonneJour({ jour, aujourdhui, children }: { jour: string; aujourdhui: string; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: idJour(jour), data: { jour }, disabled: estJourPasse(jour, aujourdhui) });
  return (
    <div
      ref={setNodeRef}
      data-jour={jour}
      className={cn("relative border-l border-border", jour === aujourdhui && "ring-1 ring-navy-700/40 ring-inset")}
    >
      {children}
    </div>
  );
}

/** Carte posée à son heure : un clic l'ouvre, la tirer la déplace (si elle peut encore l'être). */
function CarteHoraire({
  carte,
  retour,
  deplacable,
  saisie,
  onTouche,
  onQuitter,
}: {
  carte: CartePlacee;
  retour: string;
  deplacable: boolean;
  /** Tenue au clavier. */
  saisie: boolean;
  onTouche(evenement: KeyboardEvent, publication: PublicationVue): void;
  onQuitter(): void;
}) {
  const { publication, minutes, heure, colonne, colonnes } = carte;
  const vignette = publication.medias[0];
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: idGlisser(publication.id),
    data: { publication },
    disabled: !deplacable,
  });
  return (
    <Link
      ref={setNodeRef}
      href={lienPublication(publication.id, retour)}
      draggable={false}
      data-publication={publication.id}
      aria-label={`${heure} · ${nomPublication(publication, 80)}`}
      {...(deplacable
        ? {
            ...listeners,
            "aria-describedby": attributes["aria-describedby"],
            onKeyDown: (evenement: KeyboardEvent) => onTouche(evenement, publication),
            onBlur: onQuitter,
          }
        : {})}
      title={deplacable ? "Clique pour ouvrir, tire pour changer le jour et l'heure" : undefined}
      style={{
        top: (minutes / 60) * HAUTEUR_HEURE + 1,
        height: HAUTEUR_CARTE,
        left: `calc(${(colonne / colonnes) * 100}% + 3px)`,
        width: `calc(${100 / colonnes}% - 6px)`,
      }}
      className={cn(
        "absolute z-10 flex min-w-0 items-stretch gap-1.5 overflow-hidden rounded-[8px] bg-card px-1.5 py-1 shadow-[0_1px_6px_rgba(15,23,42,0.18)] ring-1 ring-border transition-transform outline-none hover:z-[11] hover:scale-[1.02] focus-visible:ring-2 focus-visible:ring-ring",
        deplacable && "cursor-grab select-none",
        publication.statut === "ANNULE" && "opacity-60",
        (isDragging || saisie) && "opacity-40",
      )}
    >
      {vignette && colonnes <= 2 && (
        <MiniatureMedia media={vignette} tailles="36px" avecDuree={false} className="h-full w-8 rounded-[6px]" />
      )}
      <span className="flex min-w-0 flex-1 flex-col justify-between">
        <span className="flex min-w-0 items-center gap-1">
          <PastillesReseaux reseaux={publication.cibles.map((c) => c.reseau)} taille="xs" max={colonnes > 1 ? 2 : 4} />
          <span className="ml-auto shrink-0 text-[11px] leading-none font-extrabold text-foreground tabular-nums">
            {heure}
          </span>
          <BadgeStatut etat={publication.etat} variante="icone" taille="sm" />
        </span>
        <span
          className={cn(
            "truncate text-[11px] leading-tight font-medium text-muted-foreground",
            publication.statut === "ANNULE" && "line-through",
          )}
        >
          {nomPublication(publication, 90)}
        </span>
      </span>
    </Link>
  );
}

/** Place visée pendant un déplacement, avec l'heure qui sera enregistrée. */
function ApercuDepot({ cible }: { cible: Cible }) {
  const place = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (cible.auClavier) place.current?.scrollIntoView({ block: "nearest" });
  }, [cible]);
  return (
    <span
      ref={place}
      aria-hidden="true"
      data-apercu-depot={cible.heureLocale}
      style={{ top: (minutesDe(cible.heureLocale) / 60) * HAUTEUR_HEURE + 1, height: HAUTEUR_CARTE }}
      className={cn(
        "pointer-events-none absolute inset-x-[3px] z-[13] flex scroll-mt-12 flex-col justify-center overflow-hidden rounded-[8px] bg-card px-2 shadow-arena-lg ring-2",
        cible.passee ? "ring-destructive" : "ring-navy-700",
      )}
    >
      <span className={cn("text-[13px] leading-tight font-extrabold tabular-nums", cible.passee ? "text-destructive" : "text-foreground")}>
        {cible.heureLocale.slice(11, 16)}
        {cible.passee && " · déjà passé"}
      </span>
      <span className="truncate text-[11px] leading-tight font-medium text-muted-foreground">
        {nomPublication(cible.publication, 90)}
      </span>
    </span>
  );
}

const deuxChiffres = (n: number) => String(n).padStart(2, "0");

export function SemaineHoraire({
  marque,
  jours,
  maintenantLocal,
  publications: publicationsServeur,
  moments,
  baseSemaine,
  jourPrecedent,
  jourSuivant,
  peutPublier,
  erreurLecture,
}: SemaineHoraireProps) {
  const [publications, deplacer] = useOptimistic(publicationsServeur, appliquerDeplacement);
  const { enCours: enDeplacement, changerHeure } = useChangerHeure(deplacer);
  const [cible, setCible] = useState<Cible | null>(null);
  const aujourdhui = maintenantLocal.slice(0, 10);
  const hrefSemaine = (jour: string) => `${baseSemaine}${jour}`;
  // Depuis une publication, on revient à la semaine affichée ici.
  const retour = hrefSemaine(jours[0]);
  const minutesMaintenant = minutesDe(maintenantLocal);

  const [choix, setChoix] = useState<string>(() => moments.find((m) => m.pourcentages)?.canalId ?? AUCUN);
  const [enPourcentage, setEnPourcentage] = useState(true);
  const compte = moments.find((m) => m.canalId === choix) ?? null;
  const couleur = compte ? RESEAUX[compte.reseau].couleur : null;

  const defilement = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (defilement.current) defilement.current.scrollTop = PREMIERE_HEURE_VISIBLE * HAUTEUR_HEURE;
  }, []);

  const parJour = useMemo(() => {
    const rangees = new Map<string, { publication: PublicationVue; minutes: number; heure: string }[]>(
      jours.map((jour) => [jour, []]),
    );
    for (const publication of publications) {
      const local = heureLocaleDe(publication);
      if (!local) continue;
      const liste = rangees.get(local.slice(0, 10));
      if (!liste) continue;
      const heure = local.slice(11, 16);
      liste.push({ publication, heure, minutes: Number(heure.slice(0, 2)) * 60 + Number(heure.slice(3, 5)) });
    }
    return new Map([...rangees].map(([jour, liste]) => [jour, placer(liste)]));
  }, [jours, publications]);

  // Téléphone : les publications de chaque jour, en liste (la grille 880px n'y tient pas).
  const parJourListe = useMemo(() => {
    const rangees = new Map<string, { publication: PublicationVue; minutes: number }[]>(
      jours.map((jour) => [jour, []]),
    );
    for (const publication of publications) {
      const local = heureLocaleDe(publication);
      if (!local) continue;
      const liste = rangees.get(local.slice(0, 10));
      if (!liste) continue;
      liste.push({ publication, minutes: Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16)) });
    }
    return new Map(
      [...rangees].map(([jour, liste]) => [
        jour,
        liste.sort((a, b) => a.minutes - b.minutes).map((entree) => entree.publication),
      ]),
    );
  }, [jours, publications]);

  const capteurs = useSensors(useSensor(CapteurPointeur, { activationConstraint: { distance: 6 } }));

  // Hors de la grille visible, aucun jour n'est visé : lâcher là annule le déplacement.
  const detecter = useCallback<CollisionDetection>((args) => {
    const cadre = defilement.current?.getBoundingClientRect();
    const pointeur = args.pointerCoordinates;
    if (
      cadre &&
      pointeur &&
      (pointeur.x < cadre.left || pointeur.x > cadre.right || pointeur.y < cadre.top || pointeur.y > cadre.bottom)
    ) {
      return [];
    }
    return detecterJour(args);
  }, []);

  /** `delta` tient compte du défilement de la grille pendant le déplacement. */
  function cibleDe({ active, over, delta }: Pick<DragMoveEvent, "active" | "over" | "delta">): Cible | null {
    const publication = publicationGlissee(active.data.current);
    const jour = jourDepuisId(over?.id);
    if (!publication || !jour) return null;
    const heureLocale = heureApresGlisser(publication, jour, (delta.y / HAUTEUR_HEURE) * 60);
    return heureLocale ? { publication, heureLocale, passee: heureLocale <= maintenantLocal, auClavier: false } : null;
  }

  /** Espace saisit puis dépose, les flèches déplacent, Échap annule ; Entrée ouvre tant que rien n'est saisi. */
  function auClavier(evenement: KeyboardEvent, publication: PublicationVue) {
    const tenue = cible?.auClavier && cible.publication.id === publication.id ? cible : null;
    if (!tenue) {
      const heureLocale = heureLocaleDe(publication);
      if (evenement.code !== "Space" || !heureLocale) return;
      evenement.preventDefault();
      setCible({ publication, heureLocale, passee: false, auClavier: true });
      return;
    }
    if (evenement.code === "Escape") {
      setCible(null);
    } else if (evenement.code === "Space" || evenement.code === "Enter") {
      evenement.preventDefault();
      deposer(tenue);
    } else if (FLECHES[evenement.code]) {
      evenement.preventDefault();
      const fleche = FLECHES[evenement.code];
      const jour = ajouterJours(tenue.heureLocale.slice(0, 10), fleche.jours);
      if (!jours.includes(jour) || estJourPasse(jour, aujourdhui)) return;
      const heureLocale = heureApresGlisser(avecNouvelleHeure(publication, tenue.heureLocale), jour, fleche.minutes);
      if (heureLocale) setCible({ ...tenue, heureLocale, passee: heureLocale <= maintenantLocal });
    }
  }

  function auDepot(evenement: DragEndEvent) {
    bloquerClicApresGlisser();
    deposer(cibleDe(evenement));
  }

  function deposer(visee: Cible | null) {
    setCible(null);
    if (!visee || visee.heureLocale === heureLocaleDe(visee.publication)) return;
    if (visee.passee) {
      toast.error("Cette heure est déjà passée. Choisis une heure à venir.");
      return;
    }
    changerHeure(visee.publication, visee.heureLocale, true);
  }

  const nouvelle = (jour: string, heure: number) =>
    `/planner/publications/nouvelle?marque=${encodeURIComponent(marque.id)}&date=${jour}&heure=${deuxChiffres(heure)}:00`;

  return (
    <section aria-label={`Calendrier de ${marque.nom}`} className="flex flex-col gap-3">
      {/* ── Barre : semaine, meilleurs moments, nouvelle publication ── */}
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={hrefSemaine(aujourdhui)}
          scroll={false}
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          Aujourd&apos;hui
        </Link>
        <div className="flex items-center rounded-[14px] bg-card shadow-arena">
          <Link
            href={hrefSemaine(jourPrecedent)}
            scroll={false}
            aria-label="Semaine précédente"
            className={buttonVariants({ variant: "ghost", size: "icon-lg" })}
          >
            <ChevronLeft aria-hidden="true" />
          </Link>
          <h2 className="min-w-0 px-2 text-sm font-extrabold text-foreground tabular-nums sm:text-[15px]">
            {titrePeriode("semaine", jours[0])}
          </h2>
          <Link
            href={hrefSemaine(jourSuivant)}
            scroll={false}
            aria-label="Semaine suivante"
            className={buttonVariants({ variant: "ghost", size: "icon-lg" })}
          >
            <ChevronRight aria-hidden="true" />
          </Link>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2 max-md:hidden">
          {moments.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" variant="outline" size="lg" />}>
                {compte ? <PastilleReseau reseau={compte.reseau} taille="xs" /> : <Clock aria-hidden="true" />}
                Meilleurs moments
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuRadioGroup value={choix} onValueChange={(valeur) => setChoix(String(valeur))}>
                  <DropdownMenuRadioItem value={AUCUN} closeOnClick className="min-h-10 px-2.5 font-semibold">
                    Aucun
                  </DropdownMenuRadioItem>
                  {moments.map((m) => (
                    <DropdownMenuRadioItem key={m.canalId} value={m.canalId} closeOnClick className="min-h-10 gap-2 px-2.5 font-semibold">
                      <PastilleReseau reseau={m.reseau} taille="xs" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{`${RESEAUX[m.reseau].libelle} · ${m.libelle}`}</span>
                        {!m.pourcentages && (
                          <span className="text-[11px] leading-tight font-medium text-muted-foreground">pas encore de mesure</span>
                        )}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={enPourcentage}
                  onCheckedChange={(coche) => setEnPourcentage(Boolean(coche))}
                  closeOnClick={false}
                  className="min-h-10 px-2.5 font-semibold"
                >
                  Afficher en pourcentage
                </DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {erreurLecture && (
        <p role="alert" className="rounded-[12px] bg-gold-50 px-3 py-2 text-[13px] font-semibold text-gold-700">
          {erreurLecture}
        </p>
      )}

      {compte && (
        <p className="flex items-start gap-2 text-[13px] leading-snug font-medium text-muted-foreground max-md:hidden">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            {compte.pourcentages
              ? `Heures où les abonnés de ${compte.libelle} sont en ligne : 100 % est l'heure la plus chargée de la semaine. Moyenne sur ${pluriel(compte.jours ?? 0, "jour")}${compte.releveLe ? `, relevée le ${formatDateHeure(compte.releveLe)}` : ""}.`
              : compte.motif}
          </span>
        </p>
      )}

      {/* ── Grille (ordinateur) ── */}
      <p role="status" className="sr-only">
        {enDeplacement ? "Enregistrement de la nouvelle date…" : cible ? quandEnClair(cible.heureLocale) : ""}
      </p>
      <DndContext
        id="semaine-glisser"
        sensors={capteurs}
        collisionDetection={detecter}
        // Seule la grille défile, jamais la page autour.
        autoScroll={{ ...DEFILEMENT_DOUX, canScroll: (element) => element === defilement.current }}
        accessibility={{ announcements: ANNONCES_HORAIRE, screenReaderInstructions: CONSIGNES_HORAIRE }}
        onDragMove={(evenement) => {
          const visee = cibleDe(evenement);
          setCible((avant) => (avant?.heureLocale === visee?.heureLocale ? avant : visee));
        }}
        onDragEnd={auDepot}
        onDragCancel={() => setCible(null)}
      >
        <div className="hidden overflow-hidden rounded-[18px] bg-card shadow-arena md:block">
          <div ref={defilement} className="max-h-[min(74dvh,820px)] overflow-auto">
            <div className="min-w-[880px]">
              {/* En-tête des jours, collée en haut */}
              <div className="sticky top-0 z-20 grid grid-cols-[52px_repeat(7,minmax(0,1fr))] border-b border-border bg-card">
                <span />
                {jours.map((jour) => {
                  const estAujourdhui = jour === aujourdhui;
                  const nom = formaterJour(jour, "EEEE d");
                  return (
                    <span
                      key={jour}
                      aria-current={estAujourdhui ? "date" : undefined}
                      className={cn(
                        "flex h-10 items-center justify-center border-l border-border text-[13px] font-bold first-letter:uppercase",
                        estAujourdhui ? "bg-navy-700 text-white" : "text-foreground",
                      )}
                    >
                      {nom.charAt(0).toUpperCase() + nom.slice(1)}
                    </span>
                  );
                })}
              </div>

              <div className="relative grid grid-cols-[52px_repeat(7,minmax(0,1fr))]">
                {/* Colonne des heures */}
                <div>
                  {HEURES.map((heure) => (
                    <div
                      key={heure}
                      style={{ height: HAUTEUR_HEURE }}
                      className="border-b border-border/60 pt-1 pr-2 text-right text-[11px] font-semibold text-muted-foreground tabular-nums"
                    >
                      {`${heure}:00`}
                    </div>
                  ))}
                </div>

                {jours.map((jour, indexJour) => {
                  const estAujourdhui = jour === aujourdhui;
                  const cartes = parJour.get(jour) ?? [];
                  const pourcentages = compte?.pourcentages?.[indexJour] ?? null;
                  return (
                    <ColonneJour key={jour} jour={jour} aujourdhui={aujourdhui}>
                      {HEURES.map((heure) => {
                        const valeur = pourcentages?.[heure] ?? 0;
                        const aVenir = jour > aujourdhui || (estAujourdhui && heure * 60 + 59 >= minutesMaintenant);
                        const contenu =
                          pourcentages && enPourcentage ? (
                            <span className="text-[11px] font-semibold text-foreground/45 italic tabular-nums">{`${valeur}%`}</span>
                          ) : null;
                        const classes = "flex items-center justify-center border-b border-border/60";
                        const style = {
                          height: HAUTEUR_HEURE,
                          backgroundColor: couleur && pourcentages ? teinte(couleur, valeur) : undefined,
                        };
                        return peutPublier && aVenir ? (
                          <Link
                            key={heure}
                            href={nouvelle(jour, heure)}
                            tabIndex={-1}
                            aria-label={`Nouvelle publication ${formaterJour(jour, "EEEE d MMMM")} à ${heure} h`}
                            title="Nouvelle publication à cette heure"
                            style={style}
                            className={cn(classes, "transition-shadow hover:shadow-[inset_0_0_0_2px_var(--color-navy-300)]")}
                          >
                            {contenu}
                          </Link>
                        ) : (
                          <div key={heure} style={style} className={classes}>
                            {contenu}
                          </div>
                        );
                      })}

                      {cartes.map((carte) => (
                        <CarteHoraire
                          key={carte.publication.id}
                          carte={carte}
                          retour={retour}
                          deplacable={peutPublier && estDeplacable(carte.publication)}
                        saisie={cible?.auClavier === true && cible.publication.id === carte.publication.id}
                        onTouche={auClavier}
                        onQuitter={() => setCible((avant) => (avant?.auClavier ? null : avant))}
                        />
                      ))}

                      {cible?.heureLocale.slice(0, 10) === jour && <ApercuDepot cible={cible} />}

                      {estAujourdhui && (
                        <span
                          aria-hidden="true"
                          style={{ top: (minutesMaintenant / 60) * HAUTEUR_HEURE }}
                          className="pointer-events-none absolute inset-x-0 z-[12] h-0.5 bg-navy-700"
                        />
                      )}
                    </ColonneJour>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </DndContext>

      {/* ── Téléphone : agenda en liste, jour par jour (pas la grille 880px) ── */}
      <div className="flex flex-col gap-5 md:hidden">
        {jours.map((jour) => {
          const estAujourdhui = jour === aujourdhui;
          const passe = jour < aujourdhui;
          const liste = parJourListe.get(jour) ?? [];
          const nom = formaterJour(jour, "EEEE d MMMM");
          const nomMaj = nom.charAt(0).toUpperCase() + nom.slice(1);
          return (
            <div key={jour} data-jour={jour} aria-current={estAujourdhui ? "date" : undefined}>
              <div className="mb-2 flex min-h-10 items-center gap-2">
                {estAujourdhui && (
                  <span className="inline-flex h-6 items-center rounded-full bg-navy-700 px-2.5 text-xs font-extrabold text-white">
                    Aujourd&apos;hui
                  </span>
                )}
                <h3 className={cn("min-w-0 flex-1 text-sm font-extrabold", passe ? "text-muted-foreground" : "text-foreground")}>
                  {nomMaj}
                </h3>
                {peutPublier && !passe && (
                  <Link
                    href={nouvelle(jour, 9)}
                    aria-label={`Nouvelle publication ${nom}`}
                    className="inline-flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-border-strong bg-card text-foreground outline-none transition-colors hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100"
                  >
                    <Plus aria-hidden="true" className="size-5" />
                  </Link>
                )}
              </div>
              {liste.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {liste.map((publication) => (
                    <li key={publication.id}>
                      <CarteCalendrier publication={publication} variante="liste" avecMarque={false} avecVille={false} retour={retour} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-[14px] border border-dashed border-border-strong px-3.5 py-3 text-[13px] font-medium text-muted-foreground">
                  Rien de prévu.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
