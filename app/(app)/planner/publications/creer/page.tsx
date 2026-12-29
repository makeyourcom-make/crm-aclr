import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EntetePage } from "@planner/components/commun/entete-page";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { PageShell } from "@planner/components/commun/page-shell";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { MesCreations } from "@planner/components/creation/mes-creations";
import { NouvelleCreation } from "@planner/components/creation/nouvelle-creation";
import { heureDepuisAdresse } from "@planner/components/publications/formulaire";
import { aAccesCreation, suivreCreations } from "@planner/lib/creation";
import { listerMarques } from "@planner/lib/publications/requetes";
import { estAdmin } from "@planner/lib/permissions";
import { exigerEquipe } from "@planner/lib/session";

export const metadata: Metadata = { title: "Créer avec Claude" };

const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/** « Créer avec Claude » (contrat, sections 94 et 98) : ouvert aux personnes du réglage ; l'administrateur y suit leurs demandes. */
export default async function PageCreer({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const acteur = await exigerEquipe();
  const acces = await aAccesCreation(acteur);
  if (!acces) {
    if (!estAdmin(acteur)) notFound();
    const demandes = await suivreCreations(acteur);
    return (
      <PageShell largeur="large">
        <EntetePage titre="Créer avec Claude" icone={Sparkles} teinte="coral" description="Les demandes de l'équipe et leur avancement, à lire seulement." filAriane={<LienRetour href="/planner/publications">Publications</LienRetour>} />
        {demandes.length === 0 ? <EtatVide icone={Sparkles} teinte="coral" titre="Aucune demande en cours" description="Les demandes faites à Claude apparaissent ici jusqu'à ce qu'elles deviennent une publication." /> : <MesCreations creations={demandes} suivi />}
      </PageShell>
    );
  }
  const [p, marques, creations] = await Promise.all([searchParams, listerMarques(acteur), suivreCreations(acteur)]);
  const voulue = premier(p.marque);
  return (
    <PageShell largeur="large">
      <EntetePage titre="Créer avec Claude" icone={Sparkles} teinte="coral" filAriane={<LienRetour href="/planner/publications/nouvelle">Nouvelle publication</LienRetour>} />
      <div className="flex min-w-0 flex-col gap-5">
        <MesCreations creations={creations} suivi={estAdmin(acteur)} />
        <NouvelleCreation
          clients={marques.map(({ id, nom }) => ({ id, nom }))}
          marqueDepart={marques.some((m) => m.id === voulue) ? voulue : null}
          heureLocale={heureDepuisAdresse(premier(p.date), premier(p.heure))}
        />
      </div>
    </PageShell>
  );
}
