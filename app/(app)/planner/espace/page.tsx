import { ChevronRight, Eye, Hourglass, RotateCw } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { Encart } from "@planner/components/commun/encart";
import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PageShell } from "@planner/components/commun/page-shell";
import { buttonVariants } from "@planner/components/ui/button";
import { chargerMarques } from "@planner/components/validation/chargement";
import { NOM_AGENCE } from "@planner/lib/constants";
import { pluriel } from "@planner/lib/format";
import { estEquipe } from "@planner/lib/permissions";
import { exigerClient } from "@planner/lib/session";
import { cn } from "@planner/lib/utils";

export const metadata: Metadata = { title: "Votre espace" };

/**
 * Accueil de l'espace client. Une seule marque : on y va tout droit. Plusieurs :
 * un choix simple, avec ce qui attend une validation. Aucune : une explication.
 */
export default async function PageEspace() {
  const acteur = await exigerClient();
  const marques = await chargerMarques(acteur);
  const equipe = estEquipe(acteur);

  if (marques.length === 1) redirect(`/planner/espace/${marques[0].marque.id}`);

  const prenom = acteur.nom.trim().split(/\s+/)[0] || acteur.nom;
  const totalAValider = marques.reduce((somme, m) => somme + m.nbAValider, 0);

  if (marques.length === 0) {
    return (
      <PageShell largeur="serree">
        <EtatVide
          icone={Hourglass}
          teinte="bleu"
          className="bg-card"
          titre={`Bonjour ${prenom}, votre espace n'est pas encore prêt`}
          description={`Aucune marque n'est reliée à votre compte pour le moment. Écrivez à votre contact chez ${NOM_AGENCE} : votre accès sera ouvert, puis il suffira d'actualiser cette page.`}
          action={
            <Link href="/planner/espace" className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
              <RotateCw aria-hidden="true" />
              Actualiser
            </Link>
          }
        />
      </PageShell>
    );
  }

  return (
    <PageShell largeur="serree">
      <EntetePage
        titre={`Bonjour ${prenom}`}
        description={
          totalAValider > 0
            ? `${pluriel(totalAValider, "publication")} ${totalAValider > 1 ? "attendent" : "attend"} votre validation. Choisissez une marque.`
            : "Rien à valider pour le moment. Choisissez une marque pour voir son calendrier."
        }
      />

      {equipe && (
        <Encart teinte="bleu" icone={Eye} className="mb-5">
          Vous voyez l&apos;espace tel que le client le voit.
        </Encart>
      )}

      <ul className="flex flex-col gap-2.5" aria-label="Vos marques">
        {marques.map(({ marque, nbAValider }) => (
          <li key={marque.id}>
            <Link
              href={`/planner/espace/${marque.id}`}
              className="flex min-h-16 min-w-0 items-center gap-3 rounded-[16px] border border-border bg-card px-3.5 py-3 outline-none transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-arena focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100"
            >
              <AvatarMarque marque={marque} taille={40} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[15px] font-extrabold text-foreground">{marque.nom}</span>
                {nbAValider > 0 ? (
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-info-50 px-2 py-0.5 text-xs font-bold text-info-700">
                    <Hourglass aria-hidden="true" className="size-3" strokeWidth={2.25} />
                    {pluriel(nbAValider, "publication")} à valider
                  </span>
                ) : (
                  <span className="text-xs font-medium text-muted-foreground">Rien à valider</span>
                )}
              </span>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </PageShell>
  );
}
