import { CalendarHeart } from "lucide-react";
import type { Metadata } from "next";

import { VueCalendrierMarketing } from "@planner/components/calendrier-marketing/vue-calendrier-marketing";
import { EntetePage } from "@planner/components/commun/entete-page";
import { PageShell } from "@planner/components/commun/page-shell";
import { calendrierMarketing } from "@planner/lib/calendrier-marketing";
import { exigerEquipe } from "@planner/lib/session";

export const metadata: Metadata = { title: "Calendrier marketing" };

/** Calendrier marketing (contrat, section 66) : les 365 prochains jours, toutes les dates. */
export default async function PageCalendrierMarketing() {
  const acteur = await exigerEquipe();
  const { depuis, dates } = await calendrierMarketing(acteur, { jours: 365 });
  return (
    <PageShell largeur="moyenne">
      <EntetePage
        titre="Calendrier marketing"
        icone={CalendarHeart}
        teinte="coral"
        description="Jours fériés, fêtes et journées mondiales des 365 prochains jours, en Suisse, en France et partout. Les agents de chaque client y piochent des idées."
      />
      <VueCalendrierMarketing depuis={depuis} dates={dates} />
    </PageShell>
  );
}
