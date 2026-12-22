/**
 * Onglet « Calendrier » : le mois, où le client peut faire un retour sur chaque publication. Une petite grille montre
 * les jours qui ont des publications, la liste par jour donne le détail.
 * Tout est dans le fuseau de la marque. Composant serveur.
 */
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { EtatVide } from "@planner/components/commun/etat-vide";
import { buttonVariants } from "@planner/components/ui/button";
import {
  grilleDuMois,
  grouperParJour,
  JOURS_SEMAINE,
  moisVoisin,
  titreDuJour,
  titreDuMois,
} from "@planner/components/validation/calendrier";
import { CarteLecture } from "@planner/components/validation/carte-lecture";
import type { ActionsValidation, DonneesCalendrier } from "@planner/components/validation/types";
import { pluriel } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

function majuscule(texte: string): string {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

export function VueCalendrier({
  donnees,
  base,
  commenter,
  preparerExemple,
}: {
  donnees: DonneesCalendrier;
  base: string;
  commenter: ActionsValidation["commenter"];
  preparerExemple: ActionsValidation["preparerExemple"];
}) {
  const { mois, aujourdhui, publications } = donnees;
  const groupes = grouperParJour(publications);
  const parJour = new Map(groupes.map((g) => [g.jour, g.publications.length]));
  const semaines = grilleDuMois(mois);
  const titre = titreDuMois(mois);
  const hrefMois = (cible: string) => `${base}?onglet=calendrier&mois=${cible}`;
  const moisCourant = aujourdhui.slice(0, 7);
  const lienMois = cn(
    buttonVariants({ variant: "outline", size: "icon-lg" }),
    "shrink-0",
  );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Choix du mois */}
      <nav aria-label="Choix du mois" className="flex min-w-0 items-center gap-2">
        <Link href={hrefMois(moisVoisin(mois, -1))} className={lienMois} aria-label="Mois précédent">
          <ChevronLeft aria-hidden="true" />
        </Link>
        <h2 className="min-w-0 flex-1 text-center font-display text-lg font-extrabold tracking-[-0.01em] text-foreground sm:text-xl">
          {titre}
        </h2>
        <Link href={hrefMois(moisVoisin(mois, 1))} className={lienMois} aria-label="Mois suivant">
          <ChevronRight aria-hidden="true" />
        </Link>
      </nav>

      <div className="flex min-w-0 flex-col gap-5 md:grid md:grid-cols-[17rem_minmax(0,1fr)] md:items-start md:gap-6">
        {/* Grille du mois */}
        <div className="rounded-[16px] border border-border bg-card p-2.5 md:sticky md:top-20">
          <table className="w-full table-fixed border-separate border-spacing-0.5 text-center">
            <caption className="sr-only">
              {titre} : {pluriel(publications.length, "publication")}
            </caption>
            <thead>
              <tr>
                {JOURS_SEMAINE.map((jour) => (
                  <th
                    key={jour.long}
                    scope="col"
                    className="pb-1 text-[11px] font-bold text-muted-foreground"
                  >
                    <abbr title={jour.long} className="no-underline">
                      {jour.court}
                    </abbr>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {semaines.map((semaine, index) => (
                <tr key={index}>
                  {semaine.map((jour, colonne) => {
                    if (!jour) return <td key={colonne} />;
                    const nb = parJour.get(jour) ?? 0;
                    const numero = Number(jour.slice(8));
                    const estAujourdhui = jour === aujourdhui;
                    const commun = cn(
                      "flex h-10 flex-col items-center justify-center rounded-[10px] text-[13px] tabular-nums",
                      estAujourdhui && "ring-2 ring-navy-700 ring-inset",
                    );
                    return (
                      <td key={colonne} className="p-0">
                        {nb > 0 ? (
                          <a
                            href={`#jour-${jour}`}
                            aria-label={`${titreDuJour(jour)} : ${pluriel(nb, "publication")}${estAujourdhui ? " (aujourd'hui)" : ""}`}
                            className={cn(
                              commun,
                              "bg-info-50 font-extrabold text-info-700 outline-none transition-colors hover:bg-navy-100 focus-visible:ring-4 focus-visible:ring-navy-100",
                            )}
                          >
                            <span aria-hidden="true" className="leading-none">
                              {numero}
                            </span>
                            <span aria-hidden="true" className="mt-1 flex gap-0.5">
                              {Array.from({ length: Math.min(nb, 3) }, (_, i) => (
                                <span key={i} className="size-1 rounded-full bg-info-700" />
                              ))}
                            </span>
                          </a>
                        ) : (
                          <span className={cn(commun, "font-medium text-muted-foreground")}>
                            {numero}
                            {estAujourdhui && <span className="sr-only"> (aujourd&apos;hui)</span>}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Liste par jour */}
        {groupes.length === 0 ? (
          <EtatVide
            icone={CalendarDays}
            teinte="bleu"
            className="bg-card"
            titre={`Aucune publication en ${titre.toLowerCase()}`}
            description="Les publications apparaissent ici dès que l'agence vous les a présentées."
            action={
              mois !== moisCourant ? (
                <Link
                  href={hrefMois(moisCourant)}
                  className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
                >
                  Revenir au mois en cours
                </Link>
              ) : (
                <Link
                  href={hrefMois(moisVoisin(mois, 1))}
                  className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
                >
                  Voir le mois suivant
                  <ChevronRight aria-hidden="true" />
                </Link>
              )
            }
          />
        ) : (
          <ol className="flex min-w-0 flex-col gap-6">
            {groupes.map((groupe) => (
              <li key={groupe.jour} id={`jour-${groupe.jour}`} className="min-w-0 scroll-mt-24">
                <h3 className="mb-2.5 flex flex-wrap items-baseline gap-x-2 text-sm font-extrabold text-foreground">
                  {majuscule(titreDuJour(groupe.jour))}
                  {groupe.jour === aujourdhui && (
                    <span className="rounded-full bg-navy-700 px-2 py-0.5 text-[11px] font-bold text-white">
                      aujourd&apos;hui
                    </span>
                  )}
                </h3>
                <ul className="flex min-w-0 flex-col gap-3">
                  {groupe.publications.map((publication) => (
                    <li key={publication.id} className="min-w-0">
                      <CarteLecture
                        publication={publication}
                        commenter={commenter}
                        preparerExemple={preparerExemple}
                        hrefValider={`${base}?onglet=a-valider#publication-${publication.id}`}
                      />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
