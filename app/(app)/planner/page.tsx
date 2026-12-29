import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EntetePage } from "@planner/components/commun/entete-page";
import { PageShell } from "@planner/components/commun/page-shell";
import {
  BlocAgenda,
  BlocAttente,
  BlocCanaux,
  BlocEchecs,
  BlocManuelles,
  BlocRetards,
  BlocRetours,
  RienDUrgent,
  TuilesResume,
} from "@planner/components/pilotage/blocs-tableau-de-bord";
import { EncartCreations } from "@planner/components/creation/mes-creations";
import { BlocAValider } from "@planner/components/pilotage/a-valider";
import { LigneMoteur } from "@planner/components/pilotage/ligne-moteur";
import { EtatDesClients, SemaineARemplir } from "@planner/components/pilotage/semaine-clients";
import { ListeDemarrage } from "@planner/components/pilotage/liste-demarrage";
import { buttonVariants } from "@planner/components/ui/button";
import { formatDateLongue } from "@planner/lib/format";
import { estAdmin } from "@planner/lib/permissions";
import { LIEN_NOUVELLE_PUBLICATION } from "@planner/lib/pilotage/liens";
import { chargerAValider } from "@planner/lib/pilotage/a-valider";
import { chargerSemaineClients } from "@planner/lib/pilotage/semaine-clients";
import { chargerTableauDeBord } from "@planner/lib/pilotage/tableau-de-bord";
import { listerRetours } from "@planner/lib/retours-client";
import { exigerEquipe } from "@planner/lib/session";
import { cn } from "@planner/lib/utils";

export const metadata: Metadata = { title: "Tableau de bord" };

/**
 * Tableau de bord de l'équipe : ce qui demande une action aujourd'hui, du plus
 * urgent au moins urgent. Le dirigeant y voit l'état de chaque client, un
 * collaborateur sa semaine à remplir (contrat, section 42). Un collaborateur limité à certains clients ne voit
 * que ceux-là : toutes les lectures passent par l'acteur (lib/pilotage).
 */
export default async function PageTableauDeBord() {
  const acteur = await exigerEquipe();
  const maintenant = new Date();
  const [tableau, retours, aValider] = await Promise.all([chargerTableauDeBord(acteur, { maintenant }), listerRetours(acteur, maintenant), chargerAValider(acteur, maintenant)]);
  const semaine = await chargerSemaineClients(acteur, retours.map((r) => ({ marqueId: r.marque.id })), maintenant);

  const admin = estAdmin(acteur);
  const aDemarrer = tableau.demarrage.nbPublications === 0;
  // Dès qu'elle a un client, une collaboratrice voit sa semaine à remplir, même sans aucune publication.
  const avecSemaine = !admin && (!aDemarrer || semaine.lignes.length > 0);
  const rienDUrgent =
    retours.length === 0 &&
    tableau.retards.lignes.length === 0 &&
    tableau.echecs.lignes.length === 0 &&
    tableau.aPublierALaMain.lignes.length === 0;
  // La semaine par client dit déjà ce qui vient : l'agenda ne reste que pour le dirigeant.
  const avecAgenda = admin && tableau.agenda.jours.length > 0;
  const aCote = avecAgenda || tableau.canauxAReconnecter.length > 0;
  const jour = formatDateLongue(maintenant);

  return (
    <PageShell largeur="pleine" className="mx-auto w-full max-w-[1500px]">
      <EntetePage
        titre={`Bonjour ${acteur.nom}`}
        description={`${jour.charAt(0).toUpperCase()}${jour.slice(1)}`}
        actions={
          <Link
            href={LIEN_NOUVELLE_PUBLICATION}
            className={cn(buttonVariants({ variant: "hero", size: "lg" }), "w-full sm:w-auto")}
          >
            <Plus aria-hidden="true" />
            Nouvelle publication
          </Link>
        }
      />

      <div className="flex flex-col gap-5">
        {aDemarrer && !avecSemaine && (
          <ListeDemarrage
            demarrage={tableau.demarrage}
            restreint={acteur.role === "COLLABORATEUR" && !acteur.toutesLesMarques}
          />
        )}

        <EncartCreations acteur={acteur} />

        <TuilesResume tableau={tableau} />

        <BlocAValider aValider={aValider} />

        {admin && !aDemarrer && <EtatDesClients semaine={semaine} />}
        {avecSemaine && <SemaineARemplir semaine={semaine} />}

        {!aDemarrer && (
          <div
            className={cn(
              "grid items-start gap-5",
              aCote && "xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]",
            )}
          >
            <div className="flex min-w-0 flex-col gap-5">
              {rienDUrgent && <RienDUrgent />}
              <BlocRetards retards={tableau.retards} maintenant={maintenant} />
              <BlocEchecs echecs={tableau.echecs} maintenant={maintenant} />
              <BlocRetours retours={retours} maintenant={maintenant} />
              <BlocAttente genre="modifs" liste={tableau.modifsDemandees} maintenant={maintenant} />
              <BlocAttente genre="aEnvoyer" liste={tableau.aEnvoyer} maintenant={maintenant} />
              <BlocAttente genre="enAttente" liste={tableau.enAttente} maintenant={maintenant} />
              <BlocManuelles liste={tableau.aPublierALaMain} maintenant={maintenant} />
            </div>
            {aCote && (
              <div className="flex min-w-0 flex-col gap-5">
                {avecAgenda && (
                  <BlocAgenda jours={tableau.agenda.jours} plus={tableau.agenda.plus} maintenant={maintenant} />
                )}
                <BlocCanaux groupes={tableau.canauxAReconnecter} />
              </div>
            )}
          </div>
        )}

        <LigneMoteur moteur={tableau.moteur} admin={admin} />
      </div>
    </PageShell>
  );
}
