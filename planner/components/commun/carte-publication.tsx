/**
 * Carte d'une publication, à partir d'une `PublicationVue`.
 *
 *   // Cellule de calendrier : une ligne d'heure et de réseaux, une ligne de texte.
 *   <CartePublication publication={p} variante="compacte" href={`/planner/publications/${p.id}`} />
 *
 *   // Liste, file de validation : client, date, extrait, vignette, badge, actions.
 *   <CartePublication publication={p} variante="detaillee" href={`/planner/espace/${m}/${p.id}`}
 *                     actions={<Button>Approuver</Button>} />
 *
 * L'heure est toujours celle du fuseau de la marque. Avec `href`, toute la
 * carte est cliquable (un seul lien, annoncé par le nom de la publication) ;
 * les `actions` restent utilisables par-dessus. Utilisable côté serveur.
 */
import { CalendarOff, Images, MessageSquare } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { BadgeStatut } from "@planner/components/commun/badge-statut";
import { MiniatureMedia } from "@planner/components/commun/miniature-media";
import { PastilleReseau, PastillesReseaux } from "@planner/components/commun/pastille-reseau";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { couleurSure } from "@planner/lib/couleurs";
import { formatDansFuseau, villeDuFuseau } from "@planner/lib/dates";
import { pluriel } from "@planner/lib/format";
import { LIBELLES_ETAT } from "@planner/lib/publications/etat";
import { nomPublication } from "@planner/lib/publications/nom";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export interface CartePublicationProps {
  publication: PublicationVue;
  variante?: "compacte" | "detaillee";
  /** Destination du clic sur la carte. */
  href?: string;
  /** Montrer le client (inutile sur un écran qui n'en affiche qu'un). */
  avecMarque?: boolean;
  /** Variante détaillée : boutons en bas de carte. */
  actions?: ReactNode;
  className?: string;
}

function extraitTexte(publication: PublicationVue): string {
  return publication.texte.replace(/\s+/g, " ").trim();
}

/** Heure dans le fuseau de la marque (« 09:00 »), ou null sans date. */
function heureDe(publication: PublicationVue): string | null {
  if (!publication.dateProgrammee) return null;
  return formatDansFuseau(new Date(publication.dateProgrammee), publication.fuseau, "HH:mm");
}

/** Date complète dans le fuseau de la marque, avec la ville si ce n'est pas le fuseau habituel. */
function dateDe(publication: PublicationVue): string | null {
  if (!publication.dateProgrammee) return null;
  const date = formatDansFuseau(
    new Date(publication.dateProgrammee),
    publication.fuseau,
    "EEE d MMM yyyy · HH:mm",
  );
  return publication.fuseau === FUSEAU_PAR_DEFAUT
    ? date
    : `${date} (heure de ${villeDuFuseau(publication.fuseau)})`;
}

const ANNEAU_FOCUS =
  "outline-none focus-visible:ring-4 focus-visible:ring-navy-100 focus-visible:border-navy-700";

export function CartePublication({
  publication,
  variante = "detaillee",
  href,
  avecMarque = true,
  actions,
  className,
}: CartePublicationProps) {
  return variante === "compacte" ? (
    <CarteCompacte publication={publication} href={href} avecMarque={avecMarque} className={className} />
  ) : (
    <CarteDetaillee
      publication={publication}
      href={href}
      avecMarque={avecMarque}
      actions={actions}
      className={className}
    />
  );
}

// ───────────────────────── Compacte ─────────────────────────

function CarteCompacte({
  publication,
  href,
  avecMarque,
  className,
}: Omit<CartePublicationProps, "variante" | "actions">) {
  const heure = heureDe(publication);
  const nom = nomPublication(publication, 80);
  const reseaux = publication.cibles.map((c) => c.reseau);
  const vignette = publication.medias[0];
  const estompee = publication.statut === "ANNULE";
  // Nom complet pour les lecteurs d'écran et l'infobulle.
  const resume = [
    avecMarque ? publication.marque.nom : null,
    nom,
    heure ?? "sans date",
    LIBELLES_ETAT[publication.etat],
  ]
    .filter(Boolean)
    .join(", ");

  const contenu = (
    <>
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-1"
        style={{ backgroundColor: couleurSure(publication.marque.couleur) }}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 text-[11px] leading-none font-extrabold text-foreground tabular-nums">
            {heure ?? "Sans date"}
          </span>
          <PastillesReseaux reseaux={reseaux} taille="xs" max={4} />
          <BadgeStatut etat={publication.etat} variante="icone" taille="sm" className="ml-auto" />
        </span>
        <span
          className={cn(
            "truncate text-[11px] leading-tight font-semibold text-muted-foreground",
            estompee && "line-through",
          )}
        >
          {avecMarque && <span className="font-bold text-foreground">{publication.marque.nom}</span>}
          {avecMarque && " · "}
          {nom}
        </span>
      </span>
      {vignette && (
        <MiniatureMedia
          media={vignette}
          tailles="32px"
          avecDuree={false}
          className="size-8 rounded-[7px]"
        />
      )}
    </>
  );

  const classes = cn(
    "relative flex min-w-0 items-center gap-1.5 overflow-hidden rounded-[9px] border border-border bg-card py-1 pr-1.5 pl-2.5 text-left",
    estompee && "opacity-70",
    className,
  );

  if (href) {
    return (
      <Link
        href={href}
        title={resume}
        aria-label={resume}
        className={cn(
          classes,
          ANNEAU_FOCUS,
          "transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-[0_1px_3px_rgba(14,25,54,0.10)]",
        )}
      >
        {contenu}
      </Link>
    );
  }
  return (
    <div title={resume} className={classes}>
      {contenu}
    </div>
  );
}

// ───────────────────────── Détaillée ─────────────────────────

function CarteDetaillee({
  publication,
  href,
  avecMarque,
  actions,
  className,
}: Omit<CartePublicationProps, "variante">) {
  const titre = (publication.titre ?? "").trim();
  const texte = extraitTexte(publication);
  const date = dateDe(publication);
  const vignette = publication.medias[0];
  const nbMedias = publication.medias.length;
  const reseaux = LISTE_RESEAUX.filter((r) => publication.cibles.some((c) => c.reseau === r));
  const estompee = publication.statut === "ANNULE";
  // Avec un libellé : libellé en titre, texte dessous. Sans libellé : le texte
  // tient lieu de titre (pas de répétition).
  const enTete = titre || texte || "Publication sans titre";
  const lien = "rounded-[4px] outline-none after:absolute after:inset-0 after:rounded-[16px] after:content-['']";

  return (
    <article
      className={cn(
        "relative flex min-w-0 flex-col gap-3 rounded-[16px] border border-border bg-card p-4 text-card-foreground shadow-[0_1px_2px_rgba(14,25,54,0.04)]",
        href &&
          "transition-[border-color,box-shadow] focus-within:border-navy-700 focus-within:ring-4 focus-within:ring-navy-100 hover:border-border-strong hover:shadow-arena",
        estompee && "opacity-75",
        className,
      )}
    >
      {/* En-tête : client, date, état */}
      {/* Sur un écran étroit, le badge passe sous le nom plutôt que de le tronquer. */}
      <div className="flex min-w-0 flex-wrap items-start gap-x-2.5 gap-y-2">
        {avecMarque && <AvatarMarque marque={publication.marque} taille={36} />}
        <div className="min-w-[9.5rem] flex-1">
          {avecMarque && (
            <p className="truncate text-[13px] leading-tight font-extrabold text-foreground">
              {publication.marque.nom}
            </p>
          )}
          <p
            className={cn(
              "flex items-center gap-1 text-xs font-semibold text-muted-foreground",
              avecMarque && "mt-0.5",
            )}
          >
            {date ? (
              <time dateTime={publication.dateProgrammee ?? undefined} className="tabular-nums">
                {date}
              </time>
            ) : (
              <>
                <CalendarOff aria-hidden="true" className="size-3.5 shrink-0" />
                Pas encore de date
              </>
            )}
          </p>
        </div>
        <BadgeStatut etat={publication.etat} />
      </div>

      {/* Corps : vignette, titre, extrait */}
      <div className="flex min-w-0 gap-3">
        {vignette && (
          <MiniatureMedia
            media={vignette}
            tailles="72px"
            className="size-[72px] rounded-[12px] border border-border"
          />
        )}
        <div className="min-w-0 flex-1">
          <h3
            className={cn(
              "break-words text-foreground",
              titre
                ? "line-clamp-2 text-sm leading-snug font-extrabold"
                : "line-clamp-4 text-[13px] leading-relaxed font-medium",
              !titre && !texte && "text-muted-foreground italic",
              estompee && "line-through",
            )}
          >
            {href ? (
              <Link href={href} className={lien}>
                {enTete}
              </Link>
            ) : (
              enTete
            )}
          </h3>
          {titre && texte && (
            <p className="mt-1 line-clamp-3 text-[13px] leading-relaxed break-words text-muted-foreground">
              {texte}
            </p>
          )}
        </div>
      </div>

      {/* Pied : réseaux, médias, commentaires */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        {reseaux.length > 0 ? (
          <ul className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5" aria-label="Réseaux">
            {reseaux.map((reseau) => (
              <li key={reseau} className="flex min-w-0">
                <PastilleReseau reseau={reseau} taille="sm" avecLibelle />
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-xs font-semibold text-muted-foreground">Aucun canal choisi</span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-3 text-xs font-bold text-muted-foreground">
          {nbMedias > 1 && (
            <span className="inline-flex items-center gap-1" title={pluriel(nbMedias, "média")}>
              <Images aria-hidden="true" className="size-3.5" />
              <span aria-hidden="true">{nbMedias}</span>
              <span className="sr-only">{pluriel(nbMedias, "média")}</span>
            </span>
          )}
          {publication.nbCommentaires > 0 && (
            <span
              className="inline-flex items-center gap-1"
              title={pluriel(publication.nbCommentaires, "commentaire")}
            >
              <MessageSquare aria-hidden="true" className="size-3.5" />
              <span aria-hidden="true">{publication.nbCommentaires}</span>
              <span className="sr-only">{pluriel(publication.nbCommentaires, "commentaire")}</span>
            </span>
          )}
        </span>
      </div>

      {actions && (
        // Au-dessus du lien qui couvre la carte, pour rester cliquables.
        <div className="relative z-10 flex flex-wrap items-center gap-2 border-t border-border pt-3">
          {actions}
        </div>
      )}
    </article>
  );
}
