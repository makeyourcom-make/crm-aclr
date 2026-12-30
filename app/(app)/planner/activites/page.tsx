import { MessagesSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ListeActivites } from "@planner/components/activites/liste";
import { SuiviEnRetour } from "@planner/components/activites/suivi-en-retour";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PageShell } from "@planner/components/commun/page-shell";
import { comptesSuivis, listerActivitesParColonne } from "@planner/lib/activites";
import { avecReponsesProposees } from "@planner/lib/activites/reponses-avis";
import { pluriel } from "@planner/lib/format";
import { exigerEquipe } from "@planner/lib/session";
import { cn } from "@planner/lib/utils";

export const metadata: Metadata = { title: "Activité" };

type Parametres = Promise<Record<string, string | string[] | undefined>>;

const un = (valeur: string | string[] | undefined) => (Array.isArray(valeur) ? valeur[0] : valeur) ?? null;

const CLASSE_CHOIX = "inline-flex h-8 items-center rounded-[10px] px-3 text-[13px] font-bold whitespace-nowrap transition-colors";

/**
 * Activité (contrat, section 25) : qui a commenté, qui s'est abonné, et les gestes
 * faits en retour. Tout compte prêt est suivi d'office ; la liste « À traiter » est sur trois colonnes.
 */
export default async function PageActivites({ searchParams }: { searchParams: Parametres }) {
  const acteur = await exigerEquipe();
  const parametres = await searchParams;
  const canalId = un(parametres.compte);
  const tout = un(parametres.vue) === "tout";
  const [comptes, activites] = await Promise.all([
    comptesSuivis(acteur),
    listerActivitesParColonne(acteur, { canalId, vue: tout ? "tout" : "a_traiter" }).then(avecReponsesProposees),
  ]);
  // Tout compte prêt est suivi d'office : seuls ceux qui ne peuvent pas être lus sont signalés.
  const aRelier = comptes.filter((c) => !c.pret);
  const adresse = (vue: "a_traiter" | "tout", compte: string | null) => {
    const criteres = new URLSearchParams();
    if (vue === "tout") criteres.set("vue", "tout");
    if (compte) criteres.set("compte", compte);
    const suite = criteres.toString();
    return suite ? `/planner/activites?${suite}` : "/planner/activites";
  };

  return (
    <PageShell>
      <EntetePage
        titre="Activité"
        icone={MessagesSquare}
        teinte="violet"
        description="Avis, commentaires et nouveaux abonnés de tous les clients, et ce qui est fait en retour. Chaque compte est relu une fois par jour, tout seul."
      />

      <div className="flex flex-col gap-6">
        {aRelier.length > 0 && (
          <Encart teinte="or">
            <details>
            <summary className="cursor-pointer">
              <span className="font-bold">{pluriel(aRelier.length, "compte ne peut pas être lu", "comptes ne peuvent pas être lus")}</span> : à relier ou reconnecter depuis « Connexions ». Voir la liste
            </summary>
            <p className="mt-2 text-xs leading-relaxed">{aRelier.map((c) => `${c.libelle} (${c.marque})`).join(", ")}.</p>
          </details>
          </Encart>
        )}

        <SuiviEnRetour comptes={canalId ? comptes.filter((c) => c.canalId === canalId) : comptes} />

        <CarteSection
          titre={tout ? "Toutes les activités" : "À traiter"}
          icone={MessagesSquare}
          teinte="violet"
          action={
            <div className="flex flex-wrap items-center gap-1 rounded-[12px] border border-border bg-card p-1">
              {(
                [
                  ["a_traiter", "À traiter"],
                  ["tout", "Tout"],
                ] as const
              ).map(([vue, libelle]) => (
                <Link
                  key={vue}
                  href={adresse(vue, canalId)}
                  aria-current={(vue === "tout") === tout ? "page" : undefined}
                  className={cn(
                    CLASSE_CHOIX,
                    (vue === "tout") === tout ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-navy-50 hover:text-foreground",
                  )}
                >
                  {libelle}
                </Link>
              ))}
            </div>
          }
        >
          {canalId && (
            <Encart teinte="bleu">
              Liste limitée à un compte.{" "}
              <Link href={adresse(tout ? "tout" : "a_traiter", null)} className="font-bold underline">
                Voir tous les comptes
              </Link>
            </Encart>
          )}
          {activites.length === 0 ? (
            <EtatVide
              icone={MessagesSquare}
              titre={tout ? "Aucune activité relevée" : "Rien à traiter"}
              description="Les nouveaux avis, commentaires et abonnés apparaîtront ici après le prochain passage."
            />
          ) : (
            <ListeActivites
              activites={activites}
              comptes={comptes.map((c) => ({ canalId: c.canalId, reseau: c.reseau, libelle: c.libelle, marque: c.marque, sansSuiviEnRetour: c.sansSuiviEnRetour, sansAime: c.sansAime }))}
            />
          )}
        </CarteSection>
      </div>
    </PageShell>
  );
}
