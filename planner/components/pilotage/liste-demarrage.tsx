/**
 * Liste de démarrage du tableau de bord, tant qu'aucune publication n'existe :
 * créer un client, ajouter ses canaux, écrire la première publication. Une
 * seule étape est mise en avant, la prochaine à faire. Composant serveur.
 */
import { Check, Rocket } from "lucide-react";
import Link from "next/link";

import { CarteSection } from "@planner/components/commun/carte-section";
import { buttonVariants } from "@planner/components/ui/button";
import { LIEN_CLIENTS, LIEN_NOUVELLE_PUBLICATION } from "@planner/lib/pilotage/liens";
import type { TableauDeBord } from "@planner/lib/pilotage/types";
import { cn } from "@planner/lib/utils";

interface Etape {
  titre: string;
  detail: string;
  faite: boolean;
  href: string;
  bouton: string;
}

export function ListeDemarrage({
  demarrage,
  restreint,
}: {
  demarrage: TableauDeBord["demarrage"];
  /** Collaborateur limité à certains clients : il ne crée pas de client lui-même. */
  restreint: boolean;
}) {
  if (restreint && demarrage.nbClients === 0) {
    return (
      <CarteSection
        titre="Aucun client ne t'est encore attribué"
        icone={Rocket}
        teinte="coral"
        description="Demande à l'administrateur de te donner accès à tes clients : leurs publications apparaîtront ici."
      />
    );
  }

  const etapes: Etape[] = [
    {
      titre: "Crée un client",
      detail: "Son nom, sa couleur dans le calendrier, et s'il valide ses publications.",
      faite: demarrage.nbClients > 0,
      href: LIEN_CLIENTS,
      bouton: "Créer un client",
    },
    {
      titre: "Ajoute ses canaux",
      detail: "Les comptes sur lesquels tu publies pour lui : Instagram, LinkedIn, fiche Google…",
      faite: demarrage.nbCanaux > 0,
      href: LIEN_CLIENTS,
      bouton: "Ajouter des canaux",
    },
    {
      titre: "Écris la première publication",
      detail: "Texte, médias, date : elle part à l'heure prévue, après l'accord du client.",
      faite: demarrage.nbPublications > 0,
      href: LIEN_NOUVELLE_PUBLICATION,
      bouton: "Écrire une publication",
    },
  ];
  const prochaine = etapes.findIndex((etape) => !etape.faite);

  return (
    <CarteSection
      titre="Pour bien démarrer"
      icone={Rocket}
      teinte="coral"
      description="Trois étapes, et le tableau de bord se remplit tout seul."
    >
      <ol className="flex flex-col gap-3">
        {etapes.map((etape, rang) => {
          const active = rang === prochaine;
          return (
            <li
              key={etape.titre}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex flex-col gap-3 rounded-[14px] border px-4 py-3.5 sm:flex-row sm:items-center",
                active ? "border-border-strong bg-card" : "border-border bg-navy-50/60",
              )}
            >
              <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold",
                    etape.faite
                      ? "bg-win-50 text-win-700"
                      : active
                        ? "bg-navy-700 text-white"
                        : "bg-navy-100 text-navy-500",
                  )}
                >
                  {etape.faite ? <Check className="size-4" strokeWidth={3} /> : rang + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-extrabold text-foreground">
                    {etape.titre}
                    {etape.faite && <span className="font-bold text-win-700"> · fait</span>}
                  </p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                    {etape.detail}
                  </p>
                </div>
              </div>
              {active && (
                <Link
                  href={etape.href}
                  className={cn(buttonVariants({ variant: "default", size: "lg" }), "shrink-0")}
                >
                  {etape.bouton}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </CarteSection>
  );
}
