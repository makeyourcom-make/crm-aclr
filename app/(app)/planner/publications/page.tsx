import { ChevronLeft, ChevronRight, FilterX, Plus, Send } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PageShell } from "@planner/components/commun/page-shell";
import { EncartCreations } from "@planner/components/creation/mes-creations";
import { FiltresListe } from "@planner/components/publications/filtres-liste";
import { ListePublications } from "@planner/components/publications/liste-publications";
import {
  aDesFiltres,
  adresseListe,
  LIBELLES_ONGLET,
  lireCriteres,
  ONGLETS,
  versFiltres,
  VIDES_ONGLET,
} from "@planner/components/publications/onglets";
import { buttonVariants } from "@planner/components/ui/button";
import { formatNombre, pluriel } from "@planner/lib/format";
import { listerMarques, listerPublications } from "@planner/lib/publications/requetes";
import { exigerEquipe } from "@planner/lib/session";
import { cn } from "@planner/lib/utils";

export const metadata: Metadata = { title: "Publications" };

type Parametres = Promise<Record<string, string | string[] | undefined>>;

/**
 * Liste des publications : onglets d'état avec leur compte, filtres par
 * client, réseau et période, recherche, sélection multiple et pagination.
 * Tous les critères sont dans l'adresse.
 */
export default async function PagePublications({ searchParams }: { searchParams: Parametres }) {
  const acteur = await exigerEquipe();
  const criteres = lireCriteres(await searchParams);
  const maintenant = new Date();

  const [marques, page, ...comptes] = await Promise.all([
    listerMarques(acteur),
    listerPublications(acteur, versFiltres(criteres, maintenant), maintenant),
    // Compte de chaque onglet, avec les mêmes filtres.
    ...ONGLETS.map((onglet) =>
      listerPublications(
        acteur,
        // Le compte d'un onglet ne tient pas compte du filtre d'état précis (il est propre à un onglet).
        {
          ...versFiltres(
            { ...criteres, onglet, etats: onglet === criteres.onglet ? criteres.etats : [], page: 1 },
            maintenant,
          ),
          parPage: 1,
        },
        maintenant,
      ).then((resultat) => resultat.total),
    ),
  ]);

  // Page demandée au-delà de la dernière (liste raccourcie depuis) : on y ramène.
  if (page.total > 0 && criteres.page > page.nbPages) {
    redirect(adresseListe({ ...criteres, page: page.nbPages }));
  }

  const filtres = aDesFiltres(criteres);
  const toutes = comptes[ONGLETS.indexOf("toutes")];
  const rienDuTout = toutes === 0 && !filtres;

  return (
    <PageShell largeur="large">
      <EntetePage
        titre="Publications"
        icone={Send}
        teinte="coral"
        description={
          rienDuTout
            ? "Tout ce que l'équipe prépare, programme et publie."
            : `${pluriel(page.total, "publication")}${filtres ? " avec ces filtres" : ""}`
        }
      />

      <div className="mb-4 empty:hidden">
        <EncartCreations acteur={acteur} />
      </div>

      {rienDuTout ? (
        <EtatVide
          icone={Send}
          teinte="coral"
          titre="Aucune publication pour le moment"
          description="Choisis un client, écris le texte, ajoute les médias et programme : la première publication se prépare en quelques minutes."
          action={
            <Link href="/planner/publications/nouvelle" className={buttonVariants({ size: "lg" })}>
              <Plus aria-hidden="true" />
              Préparer la première publication
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Sur téléphone, les onglets passent sur deux lignes : tous restent visibles. */}
          <nav aria-label="États des publications">
            <ul className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-[14px] bg-navy-50 p-1">
              {ONGLETS.map((onglet, index) => {
                const actif = criteres.onglet === onglet;
                return (
                  <li key={onglet}>
                    <Link
                      href={adresseListe({ ...criteres, onglet, etats: [], page: 1 })}
                      aria-current={actif ? "page" : undefined}
                      scroll={false}
                      className={cn(
                        "inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2 text-[13px] font-bold whitespace-nowrap transition-colors outline-none focus-visible:ring-4 focus-visible:ring-navy-100 sm:px-3 sm:text-sm",
                        actif
                          ? "bg-card text-foreground shadow-[0_1px_2px_rgba(14,25,54,0.08)]"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {LIBELLES_ONGLET[onglet]}
                      <span
                        className={cn(
                          "inline-flex min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-extrabold tabular-nums",
                          actif ? "bg-navy-700 text-white" : "bg-card text-muted-foreground",
                          onglet === "echecs" && comptes[index] > 0 && !actif && "bg-alert-50 text-alert-700",
                        )}
                      >
                        {formatNombre(comptes[index])}
                        <span className="sr-only">
                          {comptes[index] > 1 ? " publications" : " publication"}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <FiltresListe criteres={criteres} marques={marques.map((m) => ({ id: m.id, nom: m.nom }))} />

          {page.total === 0 ? (
            filtres ? (
              <EtatVide
                icone={FilterX}
                teinte="navy"
                titre="Aucun résultat avec ces filtres"
                description="Essaie un autre mot, une autre période, ou retire les filtres pour tout revoir."
                action={
                  <Link
                    href={adresseListe({ onglet: criteres.onglet })}
                    className={buttonVariants({ variant: "outline", size: "lg" })}
                  >
                    Effacer les filtres
                  </Link>
                }
              />
            ) : (
              <EtatVide
                icone={Send}
                teinte="navy"
                titre={VIDES_ONGLET[criteres.onglet]}
                description="Les autres onglets rangent les publications selon leur état."
                action={
                  <Link
                    href={adresseListe()}
                    className={buttonVariants({ variant: "outline", size: "lg" })}
                  >
                    Voir toutes les publications
                  </Link>
                }
              />
            )
          ) : (
            <>
              <ListePublications publications={page.publications} />

              {page.nbPages > 1 && (
                <nav
                  aria-label="Pages"
                  className="flex flex-wrap items-center justify-between gap-3 pt-1"
                >
                  <p className="text-[13px] font-semibold text-muted-foreground tabular-nums">
                    Page {page.page} sur {page.nbPages}
                  </p>
                  <div className="flex items-center gap-2">
                    {page.page > 1 ? (
                      <Link
                        href={adresseListe({ ...criteres, page: page.page - 1 })}
                        className={buttonVariants({ variant: "outline", size: "lg" })}
                      >
                        <ChevronLeft aria-hidden="true" />
                        Précédente
                      </Link>
                    ) : (
                      <span
                        aria-disabled="true"
                        className={cn(
                          buttonVariants({ variant: "outline", size: "lg" }),
                          "pointer-events-none opacity-50",
                        )}
                      >
                        <ChevronLeft aria-hidden="true" />
                        Précédente
                      </span>
                    )}
                    {page.page < page.nbPages ? (
                      <Link
                        href={adresseListe({ ...criteres, page: page.page + 1 })}
                        className={buttonVariants({ variant: "outline", size: "lg" })}
                      >
                        Suivante
                        <ChevronRight aria-hidden="true" />
                      </Link>
                    ) : (
                      <span
                        aria-disabled="true"
                        className={cn(
                          buttonVariants({ variant: "outline", size: "lg" }),
                          "pointer-events-none opacity-50",
                        )}
                      >
                        Suivante
                        <ChevronRight aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </nav>
              )}
            </>
          )}
        </div>
      )}
    </PageShell>
  );
}
