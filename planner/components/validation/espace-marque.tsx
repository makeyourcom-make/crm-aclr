/**
 * L'espace d'une marque, tel que le client le voit : en-tête, onglets et
 * contenu de l'onglet. Utilisé à l'identique par /espace/[marqueId] (session)
 * et par /p/[jeton] (lien de partage) : seules l'adresse de base et les
 * actions reçues changent. Composant serveur.
 */
import type { ReactNode } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { PageShell } from "@planner/components/commun/page-shell";
import { FileAValider } from "@planner/components/validation/file-a-valider";
import { hrefOnglet, OngletsEspace } from "@planner/components/validation/onglets-espace";
import { SelecteurMarqueEspace, type MarqueEspace } from "@planner/components/validation/selecteur-marque-espace";
import type { ActionsValidation, DonneesEspace } from "@planner/components/validation/types";
import { VueCalendrier } from "@planner/components/validation/vue-calendrier";
import { VuePubliees } from "@planner/components/validation/vue-publiees";
import { VueStatistiques } from "@planner/components/validation/vue-statistiques";
import { NOM_AGENCE } from "@planner/lib/constants";

export interface EspaceMarqueProps {
  donnees: DonneesEspace;
  /** Adresse de l'espace, sans paramètre : « /espace/<id> » ou « /p/<jeton> ». */
  base: string;
  actions: ActionsValidation;
  /** Lien de retour, au-dessus du titre. */
  filAriane?: ReactNode;
  /**
   * Les entreprises de la personne, pour le sélecteur en tête (un contact qui
   * a accès à plusieurs marques). Absent ou à une seule entrée : titre simple.
   */
  marques?: readonly MarqueEspace[];
  /** Bandeau discret sous le titre (aperçu de l'équipe, nom du relecteur). */
  bandeau?: ReactNode;
}

export function EspaceMarque({ donnees, base, actions, filAriane, marques, bandeau }: EspaceMarqueProps) {
  const { marque, onglet } = donnees;
  const sousTitre = `Vos publications, préparées par ${NOM_AGENCE}.`;
  const plusieurs = (marques?.length ?? 0) > 1;

  return (
    <PageShell largeur={onglet === "statistiques" ? "moyenne" : "etroite"} className="flex flex-col gap-5">
      <header className="min-w-0">
        {filAriane && <div className="mb-3">{filAriane}</div>}
        {plusieurs && marques ? (
          <SelecteurMarqueEspace marques={marques} actuelId={marque.id} sousTitre={sousTitre} base={base.split("/").slice(0, -1).join("/")} />
        ) : (
          <div className="flex min-w-0 items-center gap-3.5">
            <AvatarMarque marque={marque} taille={46} />
            <div className="min-w-0">
              <h1 className="font-display text-2xl leading-tight font-extrabold tracking-[-0.02em] break-words text-foreground sm:text-[28px]">
                {marque.nom}
              </h1>
              <p className="mt-0.5 text-sm font-medium text-muted-foreground">{sousTitre}</p>
            </div>
          </div>
        )}
      </header>

      {bandeau}

      <OngletsEspace base={base} actif={onglet} nbAValider={donnees.nbAValider} avecStats={donnees.avecStats} />

      {onglet === "a-valider" && (
        <FileAValider
          publications={donnees.aValider}
          mode={donnees.mode}
          actions={actions}
          prochaine={donnees.prochaine}
          hrefCalendrier={hrefOnglet(base, "calendrier")}
        />
      )}
      {onglet === "calendrier" && donnees.calendrier && (
        <VueCalendrier donnees={donnees.calendrier} base={base} commenter={actions.commenter} preparerExemple={actions.preparerExemple} />
      )}
      {onglet === "publiees" && donnees.publiees && (
        <VuePubliees donnees={donnees.publiees} base={base} commenter={actions.commenter} preparerExemple={actions.preparerExemple} />
      )}
      {onglet === "statistiques" && <VueStatistiques donnees={donnees.statistiques} base={hrefOnglet(base, "statistiques")} />}
    </PageShell>
  );
}
