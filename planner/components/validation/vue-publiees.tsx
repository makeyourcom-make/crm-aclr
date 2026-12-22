/**
 * Onglet « Publiées » : ce qui est parti, du plus récent au plus ancien, avec
 * le lien vers la publication sur chaque canal quand il est connu.
 * Composant serveur.
 */
import { CalendarDays, ChevronLeft, ChevronRight, Send } from "lucide-react";
import Link from "next/link";

import { EtatVide } from "@planner/components/commun/etat-vide";
import { buttonVariants } from "@planner/components/ui/button";
import { CarteLecture } from "@planner/components/validation/carte-lecture";
import type { ActionsValidation, DonneesPubliees } from "@planner/components/validation/types";
import { pluriel } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

export function VuePubliees({
  donnees,
  base,
  commenter,
  preparerExemple,
}: {
  donnees: DonneesPubliees;
  base: string;
  commenter: ActionsValidation["commenter"];
  preparerExemple: ActionsValidation["preparerExemple"];
}) {
  const { publications, total, page, nbPages } = donnees;
  const hrefPage = (cible: number) =>
    cible <= 1 ? `${base}?onglet=publiees` : `${base}?onglet=publiees&page=${cible}`;

  if (publications.length === 0) {
    return (
      <EtatVide
        icone={Send}
        teinte="bleu"
        className="bg-card"
        titre={page > 1 ? "Il n'y a rien de plus ancien" : "Aucune publication n'est encore partie"}
        description={
          page > 1
            ? "Vous êtes arrivé au bout de la liste."
            : "Dès qu'une publication est en ligne, elle apparaît ici avec son lien."
        }
        action={
          page > 1 ? (
            <Link href={hrefPage(1)} className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
              Revenir aux plus récentes
            </Link>
          ) : (
            <Link
              href={`${base}?onglet=calendrier`}
              className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
            >
              <CalendarDays aria-hidden="true" />
              Voir le calendrier
            </Link>
          )
        }
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <p className="text-sm font-medium text-muted-foreground">
        <strong className="font-extrabold text-foreground">{pluriel(total, "publication")}</strong>{" "}
        {total > 1 ? "publiées" : "publiée"}, de la plus récente à la plus ancienne.
      </p>

      <ul className="flex min-w-0 flex-col gap-3">
        {publications.map((publication) => (
          <li key={publication.id} className="min-w-0">
            <CarteLecture publication={publication} commenter={commenter} preparerExemple={preparerExemple} enTete="date" />
          </li>
        ))}
      </ul>

      {nbPages > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-2">
          {page > 1 ? (
            <Link href={hrefPage(page - 1)} className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
              <ChevronLeft aria-hidden="true" />
              Plus récentes
            </Link>
          ) : (
            <span />
          )}
          <p className="text-xs font-bold text-muted-foreground tabular-nums">
            Page {page} sur {nbPages}
          </p>
          {page < nbPages ? (
            <Link href={hrefPage(page + 1)} className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
              Plus anciennes
              <ChevronRight aria-hidden="true" />
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
