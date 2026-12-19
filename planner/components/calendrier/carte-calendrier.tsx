"use client";

/**
 * Carte d'une publication dans le calendrier, en trois tailles :
 *
 *   mois     deux lignes : heure, réseaux, état ; puis client et titre
 *   semaine  vignette, heure, client, extrait, réseaux
 *   liste    agenda du téléphone, détail d'un jour
 *   compacte brouillon sans date : client, titre, menu
 *
 * Toute la carte est un lien vers la publication. `CarteDeplacable` y ajoute
 * le glisser-déposer : à la souris en tirant la carte, au clavier par la
 * poignée (la bande de couleur du client). Le menu « Changer la date » sert
 * aux écrans tactiles, où l'on ne glisse pas.
 */
import { useDraggable } from "@dnd-kit/core";
import { CalendarClock, EllipsisVertical, ExternalLink, GripVertical } from "lucide-react";
import Link from "next/link";
import type { KeyboardEventHandler, PointerEventHandler, ReactNode } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { BadgeStatut } from "@planner/components/commun/badge-statut";
import { useEcranActuel } from "@planner/components/commun/ecran-actuel";
import { MiniatureMedia } from "@planner/components/commun/miniature-media";
import { PastillesReseaux } from "@planner/components/commun/pastille-reseau";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@planner/components/ui/dropdown-menu";
import { couleurSure, texteLisibleSur } from "@planner/lib/couleurs";
import { LIBELLES_ETAT } from "@planner/lib/publications/etat";
import { nomPublication } from "@planner/lib/publications/nom";
import { lienPublication } from "@planner/lib/publications/retour";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

import { formaterJour, jourLocalDe, libelleHeure } from "./calcul";

export type VarianteCarte = "mois" | "semaine" | "liste" | "compacte";

/** Identifiant de glisser-déposer d'une publication. */
export function idGlisser(publicationId: string): string {
  return `pub:${publicationId}`;
}

interface PropsCarte {
  publication: PublicationVue;
  variante: VarianteCarte;
  /** Montrer le client (inutile quand le calendrier n'en affiche qu'un). */
  avecMarque: boolean;
  /** Ajouter la ville à l'heure quand le fuseau n'est pas celui de l'agence. */
  avecVille: boolean;
  /** Affiche le menu de la carte, avec « Changer la date ». */
  onChangerDate?: (publication: PublicationVue) => void;
  /** Écran où revenir depuis la publication ; absent : l'écran affiché. */
  retour?: string;
  className?: string;
}

/** Phrase complète lue par les lecteurs d'écran et affichée en infobulle. */
function resumeCarte(publication: PublicationVue, avecMarque: boolean): string {
  const jour = jourLocalDe(publication);
  const heure = libelleHeure(publication, true);
  const quand = jour && heure ? `${formaterJour(jour, "EEEE d MMMM")} à ${heure}` : "sans date";
  return [
    avecMarque ? publication.marque.nom : null,
    nomPublication(publication, 80),
    quand,
    LIBELLES_ETAT[publication.etat],
  ]
    .filter(Boolean)
    .join(", ");
}

const CADRE =
  "group/carte relative flex min-w-0 overflow-hidden border border-border bg-card text-left transition-[border-color,box-shadow] has-[:focus-visible]:border-navy-700 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-navy-100 hover:border-border-strong hover:shadow-[0_1px_3px_rgba(14,25,54,0.10)]";

const RAYONS: Record<VarianteCarte, string> = {
  mois: "rounded-[9px]",
  semaine: "rounded-[12px]",
  liste: "rounded-[14px]",
  compacte: "rounded-[12px]",
};

// ───────────────────────── Contenu ─────────────────────────

function ContenuMois({ publication, avecMarque, avecVille }: PropsCarte) {
  const heure = libelleHeure(publication, avecVille);
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 pr-1.5 pl-2.5">
      <span className="flex min-w-0 items-center gap-1">
        <span className="shrink-0 text-[11px] leading-none font-extrabold text-foreground tabular-nums">
          {heure ?? "Sans date"}
        </span>
        <span className="flex min-w-0 flex-1 overflow-hidden py-0.5 pl-0.5">
          <PastillesReseaux reseaux={publication.cibles.map((c) => c.reseau)} taille="xs" max={3} />
        </span>
        <BadgeStatut etat={publication.etat} variante="icone" taille="sm" />
      </span>
      <span
        className={cn(
          "truncate text-[11px] leading-tight font-semibold text-muted-foreground",
          publication.statut === "ANNULE" && "line-through",
        )}
      >
        {avecMarque && <span className="font-bold text-foreground">{publication.marque.nom}</span>}
        {avecMarque && " · "}
        {nomPublication(publication, 80)}
      </span>
    </span>
  );
}

function ContenuSemaine({ publication, avecMarque, avecVille, avecMenu }: PropsCarte & { avecMenu: boolean }) {
  const heure = libelleHeure(publication, avecVille);
  const vignette = publication.medias[0];
  const titre = (publication.titre ?? "").trim();
  const texte = publication.texte.replace(/\s+/g, " ").trim();
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1.5 py-2 pr-2 pl-3">
      {vignette && (
        <MiniatureMedia
          media={vignette}
          tailles="180px"
          avecDuree={false}
          className="h-16 w-full rounded-[8px]"
        />
      )}
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate text-xs leading-none font-extrabold text-foreground tabular-nums">
          {heure ?? "Sans date"}
        </span>
        <BadgeStatut etat={publication.etat} variante="icone" taille="sm" className="ml-auto" />
      </span>
      {avecMarque && (
        <span className="flex min-w-0 items-center gap-1.5">
          <AvatarMarque marque={publication.marque} taille={16} />
          <span className="truncate text-[11px] leading-tight font-bold text-foreground">
            {publication.marque.nom}
          </span>
        </span>
      )}
      <span
        className={cn(
          "line-clamp-3 text-xs leading-snug font-medium break-words hyphens-auto text-muted-foreground",
          publication.statut === "ANNULE" && "line-through",
        )}
      >
        {titre && <span className="font-bold text-foreground">{titre}</span>}
        {titre && texte && " · "}
        {texte || (titre ? "" : "Publication sans titre")}
      </span>
      <span className={cn("flex min-h-5 min-w-0 items-center overflow-hidden pl-0.5", avecMenu && "pr-7")}>
        <PastillesReseaux reseaux={publication.cibles.map((c) => c.reseau)} taille="xs" max={4} />
      </span>
    </span>
  );
}

function ContenuListe({ publication, avecMarque, avecVille, avecMenu }: PropsCarte & { avecMenu: boolean }) {
  const heure = libelleHeure(publication, avecVille);
  const vignette = publication.medias[0];
  return (
    <span className={cn("flex min-w-0 flex-1 items-start gap-3 py-3 pl-4", avecMenu ? "pr-12" : "pr-3")}>
      {avecMarque && <AvatarMarque marque={publication.marque} taille={36} />}
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <span className="shrink-0 text-[13px] leading-tight font-extrabold text-foreground tabular-nums">
            {heure ?? "Sans date"}
          </span>
          {avecMarque && (
            <span className="min-w-0 truncate text-[13px] leading-tight font-bold text-foreground">
              {publication.marque.nom}
            </span>
          )}
        </span>
        <span
          className={cn(
            "line-clamp-2 text-[13px] leading-snug font-medium break-words text-muted-foreground",
            publication.statut === "ANNULE" && "line-through",
          )}
        >
          {nomPublication(publication, 120)}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 pl-0.5">
          <PastillesReseaux reseaux={publication.cibles.map((c) => c.reseau)} taille="sm" max={5} />
          <BadgeStatut etat={publication.etat} taille="sm" />
        </span>
      </span>
      {vignette && !avecMenu && (
        <MiniatureMedia media={vignette} tailles="44px" avecDuree={false} className="size-11 rounded-[10px]" />
      )}
    </span>
  );
}

function ContenuCompacte({ publication, avecMarque, avecVille, avecMenu }: PropsCarte & { avecMenu: boolean }) {
  const heure = libelleHeure(publication, avecVille);
  const nom = nomPublication(publication, 80);
  return (
    <span className={cn("flex min-h-12 min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-3.5", avecMenu ? "pr-11" : "pr-2.5")}>
      {avecMarque && <AvatarMarque marque={publication.marque} taille={28} />}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[13px] leading-tight font-bold text-foreground">
          {avecMarque ? publication.marque.nom : nom}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 pl-0.5">
          <PastillesReseaux reseaux={publication.cibles.map((c) => c.reseau)} taille="xs" max={3} />
          <span className="truncate text-xs leading-tight font-medium text-muted-foreground">
            {avecMarque ? nom : (heure ?? "Sans date")}
          </span>
        </span>
      </span>
    </span>
  );
}

function Contenu(props: PropsCarte & { avecMenu: boolean }) {
  if (props.variante === "mois") return <ContenuMois {...props} />;
  if (props.variante === "semaine") return <ContenuSemaine {...props} />;
  if (props.variante === "compacte") return <ContenuCompacte {...props} />;
  return <ContenuListe {...props} />;
}

// ───────────────────────── Menu ─────────────────────────

function MenuCarte({
  publication,
  variante,
  onChangerDate,
  retour,
}: {
  publication: PublicationVue;
  variante: VarianteCarte;
  onChangerDate: (publication: PublicationVue) => void;
  retour?: string;
}) {
  const ecran = useEcranActuel();
  const nom = nomPublication(publication, 60);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-sans-glisser=""
        aria-label={`Actions pour « ${nom} »`}
        className={cn(
          "absolute z-10 inline-flex items-center justify-center rounded-[10px] text-muted-foreground transition-colors outline-none hover:bg-navy-50 hover:text-foreground focus-visible:ring-4 focus-visible:ring-navy-100 aria-expanded:bg-navy-50 aria-expanded:text-foreground",
          variante === "semaine"
            ? "right-0.5 bottom-0.5 size-8"
            : variante === "compacte"
              ? "top-1/2 right-0.5 size-10 -translate-y-1/2"
              : "top-1.5 right-1 size-10",
        )}
      >
        <EllipsisVertical aria-hidden="true" className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem
          className="min-h-10 gap-2 px-2.5 font-semibold"
          onClick={() => onChangerDate(publication)}
        >
          <CalendarClock aria-hidden="true" />
          {publication.dateProgrammee ? "Changer la date" : "Choisir une date"}
        </DropdownMenuItem>
        <DropdownMenuItem
          className="min-h-10 gap-2 px-2.5 font-semibold"
          render={<Link href={lienPublication(publication.id, retour ?? ecran)} />}
        >
          <ExternalLink aria-hidden="true" />
          Ouvrir la publication
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ───────────────────────── Cartes ─────────────────────────

function Bande({ couleur }: { couleur: string }) {
  return (
    <span
      aria-hidden="true"
      className="absolute inset-y-0 left-0 w-1.5"
      style={{ backgroundColor: couleurSure(couleur) }}
    />
  );
}

function LienCarte({
  publication,
  avecMarque,
  retour,
  children,
}: {
  publication: PublicationVue;
  avecMarque: boolean;
  retour?: string;
  children: ReactNode;
}) {
  const resume = resumeCarte(publication, avecMarque);
  const ecran = useEcranActuel();
  return (
    <Link
      href={lienPublication(publication.id, retour ?? ecran)}
      draggable={false}
      title={resume}
      aria-label={resume}
      className="flex min-w-0 flex-1 outline-none"
    >
      {children}
    </Link>
  );
}

/** Carte sans glisser-déposer (agenda du téléphone, détail d'un jour, publication verrouillée). */
export function CarteCalendrier(props: PropsCarte) {
  const { publication, variante, avecMarque, onChangerDate, retour, className } = props;
  return (
    <div
      data-publication={publication.id}
      className={cn(CADRE, RAYONS[variante], publication.statut === "ANNULE" && "opacity-70", className)}
    >
      <Bande couleur={publication.marque.couleur} />
      <LienCarte publication={publication} avecMarque={avecMarque} retour={retour}>
        <Contenu {...props} avecMenu={Boolean(onChangerDate)} />
      </LienCarte>
      {onChangerDate && (
        <MenuCarte publication={publication} variante={variante} onChangerDate={onChangerDate} retour={retour} />
      )}
    </div>
  );
}

/**
 * Carte que l'on peut déposer sur un autre jour. À placer sous le
 * `DndContext` du calendrier ; une publication n'y figure qu'une fois.
 */
export function CarteDeplacable(props: PropsCarte) {
  const { publication, variante, avecMarque, onChangerDate, retour, className } = props;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: idGlisser(publication.id),
    data: { publication },
    attributes: { roleDescription: "élément déplaçable" },
  });
  const couleur = couleurSure(publication.marque.couleur);

  return (
    <div
      ref={setNodeRef}
      data-publication={publication.id}
      data-deplacable=""
      onPointerDown={listeners?.onPointerDown as PointerEventHandler<HTMLDivElement> | undefined}
      className={cn(
        CADRE,
        RAYONS[variante],
        "cursor-grab select-none",
        isDragging && "opacity-40",
        className,
      )}
    >
      {/* Poignée du clavier : la bande de couleur du client, qui s'élargit au focus. */}
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        onKeyDown={listeners?.onKeyDown as KeyboardEventHandler<HTMLButtonElement> | undefined}
        aria-label={`Déplacer « ${nomPublication(publication, 60)} »`}
        className="group/poignee peer absolute inset-y-0 left-0 z-10 flex w-1.5 cursor-grab items-center justify-center outline-none focus-visible:w-5"
        style={{ backgroundColor: couleur, color: texteLisibleSur(couleur) }}
      >
        <GripVertical aria-hidden="true" className="hidden size-3.5 shrink-0 group-focus-visible/poignee:block" />
      </button>
      <span className="flex min-w-0 flex-1 transition-[padding] peer-focus-visible:pl-3.5">
        <LienCarte publication={publication} avecMarque={avecMarque} retour={retour}>
          <Contenu {...props} avecMenu={Boolean(onChangerDate)} />
        </LienCarte>
      </span>
      {onChangerDate && (
        <MenuCarte publication={publication} variante={variante} onChangerDate={onChangerDate} retour={retour} />
      )}
    </div>
  );
}

/** Copie de la carte qui suit le pointeur pendant un déplacement. */
export function CarteFantome({ publication, avecMarque, avecVille }: Omit<PropsCarte, "variante">) {
  return (
    <div
      className={cn(
        CADRE,
        RAYONS.mois,
        "w-44 cursor-grabbing border-navy-700 shadow-arena-lg",
      )}
    >
      <Bande couleur={publication.marque.couleur} />
      <ContenuMois
        publication={publication}
        variante="mois"
        avecMarque={avecMarque}
        avecVille={avecVille}
      />
    </div>
  );
}
