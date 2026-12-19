/**
 * Page provisoire d'une route du catalogue : en-tête + état vide « Bientôt
 * disponible ». Elle permet de vérifier la navigation et les gardes d'accès
 * avant que le module ne soit construit. Chaque module remplace la sienne.
 *
 *   <BientotDisponible chemin="/planner/calendrier" />
 *   <BientotDisponible chemin="/planner/espace" vouvoiement />
 */
import type { ReactNode } from "react";

import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PageShell } from "@planner/components/commun/page-shell";
import type { Teinte } from "@planner/components/commun/teintes";
import { iconeParNom } from "@planner/components/icon";
import { trouverRoute } from "@planner/lib/routes";

interface BientotDisponibleProps {
  /** Chemin du catalogue (lib/routes.ts), segments dynamiques entre crochets. */
  chemin: string;
  /** Titre à la place du libellé du catalogue. */
  titre?: string;
  teinte?: Teinte;
  /** Écran destiné aux clients : texte au vouvoiement. */
  vouvoiement?: boolean;
  filAriane?: ReactNode;
  children?: ReactNode;
}

export function BientotDisponible({
  chemin,
  titre,
  teinte = "bleu",
  vouvoiement = false,
  filAriane,
  children,
}: BientotDisponibleProps) {
  const route = trouverRoute(chemin);
  const Icone = iconeParNom(route?.icone ?? "Construction");
  return (
    <PageShell largeur="large">
      <EntetePage
        titre={titre ?? route?.libelle ?? "Page"}
        description={route?.description}
        icone={Icone}
        teinte={teinte}
        filAriane={filAriane}
      />
      <EtatVide
        icone={Icone}
        teinte={teinte}
        titre="Bientôt disponible"
        description={
          vouvoiement
            ? "Cette page est en préparation. Vous y retrouverez bientôt vos publications."
            : "Cette page est en préparation. Elle arrive avec la suite de la construction."
        }
      />
      {children}
    </PageShell>
  );
}
