/**
 * Carte d'une publication en lecture seule (onglets « Calendrier » et
 * « Publiées ») : quand, état dans les mots du client, texte, visuels, canaux
 * et, une fois publiée, le lien vers la publication sur chaque canal.
 *
 * Rien de technique ici : un échec se lit « Pas encore publiée », sans détail.
 * Composant serveur.
 */
import { ArrowRight, ExternalLink } from "lucide-react";
import Link from "next/link";

import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { BadgeEtatClient } from "@planner/components/validation/badge-etat-client";
import { dateEnClair } from "@planner/components/validation/calendrier";
import { etatPourClient } from "@planner/components/validation/etat-client";
import { MediasPublication } from "@planner/components/validation/medias-publication";
import { RetourClient } from "@planner/components/validation/retour-client";
import { TexteRepliable } from "@planner/components/validation/texte-repliable";
import type { ActionsValidation, PublicationLue } from "@planner/components/validation/types";
import { formatHeure } from "@planner/lib/format";
import type { EtatCombine } from "@planner/lib/publications/etat";
import type { CibleVue } from "@planner/lib/publications/vues";
import { estAdresseWeb } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

/** États pour lesquels une phrase d'explication aide le client. */
const ETATS_EXPLIQUES: ReadonlySet<EtatCombine> = new Set([
  "validation_en_retard",
  "modifs_demandees",
  "partielle",
  "echec",
]);

/** Où en est ce canal, dit simplement (une fois la publication partie). */
function suiviCanal(cible: CibleVue): string {
  if (cible.statut === "PUBLIE") return "Publiée";
  if (cible.statut === "ANNULE") return "Non publiée";
  return "Pas encore publiée";
}

export interface CarteLectureProps {
  publication: PublicationLue;
  commenter: ActionsValidation["commenter"];
  preparerExemple: ActionsValidation["preparerExemple"];
  /** `heure` sous un titre de jour (calendrier) ; `date` dans une liste (publiées). */
  enTete?: "heure" | "date";
  /** Lien vers la carte de validation, pour une publication qui attend l'accord du client. */
  hrefValider?: string;
  className?: string;
}

export function CarteLecture({
  publication,
  commenter,
  preparerExemple,
  enTete = "heure",
  hrefValider,
  className,
}: CarteLectureProps) {
  const titre = (publication.titre ?? "").trim();
  const texte = publication.texte.trim();
  const partie = publication.statut === "PUBLIE" || publication.statut === "PARTIEL";
  const instant =
    enTete === "date" ? (publication.publieLe ?? publication.dateProgrammee) : publication.dateProgrammee;
  const quand =
    enTete === "date"
      ? dateEnClair(instant, publication.fuseau)
      : instant
        ? formatHeure(instant, publication.fuseau)
        : null;
  const enAttente = publication.etat === "en_attente" || publication.etat === "validation_en_retard";
  const lienDe = (cible: CibleVue) =>
    cible.statut === "PUBLIE" && estAdresseWeb(cible.urlPublique) ? cible.urlPublique : null;
  // Tant que rien n'est parti, les canaux tiennent sur une ligne ; ensuite,
  // un canal par ligne, avec son lien ou son suivi.
  const enLignes = partie || publication.cibles.some((c) => lienDe(c) !== null);

  return (
    <article
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-[16px] border border-border bg-card p-4 text-card-foreground shadow-[0_1px_2px_rgba(14,25,54,0.04)]",
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {quand && (
          <time
            dateTime={instant ?? undefined}
            className={cn(
              "font-extrabold text-foreground tabular-nums",
              enTete === "date" ? "font-display text-[15px] leading-snug" : "text-sm",
            )}
          >
            {quand}
          </time>
        )}
        <BadgeEtatClient etat={publication.etat} />
      </div>

      {ETATS_EXPLIQUES.has(publication.etat) && (
        <p className="text-xs leading-relaxed font-medium text-muted-foreground">
          {etatPourClient(publication.etat).detail}
        </p>
      )}

      {titre && <p className="text-xs font-bold text-muted-foreground">{titre}</p>}
      {texte && <TexteRepliable texte={publication.texte} />}

      <MediasPublication medias={publication.medias} taille="petite" />

      {publication.cibles.length > 0 && (
        <ul
          className={cn(
            "flex min-w-0 border-t border-border pt-3",
            enLignes ? "flex-col gap-1" : "flex-wrap gap-x-3.5 gap-y-1.5",
          )}
          aria-label="Canaux"
        >
          {publication.cibles.map((cible) => {
            const lien = lienDe(cible);
            return (
              <li
                key={cible.id}
                className={cn(
                  "flex min-w-0 items-center",
                  enLignes && "min-h-9 flex-wrap justify-between gap-x-3 gap-y-0.5",
                )}
              >
                <PastilleReseau reseau={cible.reseau} taille="sm" avecLibelle libelle={cible.canalLibelle} />
                {lien ? (
                  <a
                    href={lien}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="-mr-1.5 inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[10px] px-1.5 text-[13px] font-bold text-info-700 underline-offset-4 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
                  >
                    Voir la publication
                    <ExternalLink aria-hidden="true" className="size-3.5" />
                    <span className="sr-only"> sur {cible.canalLibelle} (nouvel onglet)</span>
                  </a>
                ) : (
                  partie && (
                    <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                      {suiviCanal(cible)}
                    </span>
                  )
                )}
              </li>
            );
          })}
        </ul>
      )}

      {enAttente && hrefValider && (
        <Link
          href={hrefValider}
          className="-ml-1.5 inline-flex min-h-10 items-center gap-1.5 self-start rounded-[10px] px-1.5 text-[13px] font-bold text-info-700 underline-offset-4 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          Donner votre avis
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </Link>
      )}

      {/* Une publication qui attend son accord se commente dans « À valider ». */}
      {!enAttente && <RetourClient publication={publication} commenter={commenter} preparerExemple={preparerExemple} partie={partie} />}
    </article>
  );
}
