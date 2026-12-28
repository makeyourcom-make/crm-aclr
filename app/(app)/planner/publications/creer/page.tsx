import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EntetePage } from "@planner/components/commun/entete-page";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { PageShell } from "@planner/components/commun/page-shell";
import { MesCreations } from "@planner/components/creation/mes-creations";
import { NouvelleCreation } from "@planner/components/creation/nouvelle-creation";
import { heureDepuisAdresse } from "@planner/components/publications/formulaire";
import { aAccesCreation, mesCreations } from "@planner/lib/creation";
import { listerMarques } from "@planner/lib/publications/requetes";
import { exigerEquipe } from "@planner/lib/session";

export const metadata: Metadata = { title: "Créer avec Claude" };

const premier = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/** « Créer avec Claude » (contrat, section 94) : ouvert aux seules personnes du réglage. */
export default async function PageCreer({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const acteur = await exigerEquipe();
  if (!(await aAccesCreation(acteur))) notFound();
  const [p, marques, creations] = await Promise.all([searchParams, listerMarques(acteur), mesCreations(acteur)]);
  const voulue = premier(p.marque);
  return (
    <PageShell largeur="large">
      <EntetePage titre="Créer avec Claude" icone={Sparkles} teinte="coral" filAriane={<LienRetour href="/planner/publications/nouvelle">Nouvelle publication</LienRetour>} />
      <div className="flex min-w-0 flex-col gap-5">
        <MesCreations creations={creations} />
        <NouvelleCreation
          clients={marques.map(({ id, nom }) => ({ id, nom }))}
          marqueDepart={marques.some((m) => m.id === voulue) ? voulue : null}
          heureLocale={heureDepuisAdresse(premier(p.date), premier(p.heure))}
        />
      </div>
    </PageShell>
  );
}
