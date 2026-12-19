import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";

import { Calendrier } from "@planner/components/calendrier/calendrier";
import {
  bornesRequete,
  filtresPourEtat,
  jourDe,
  jourLocalDe,
  joursVisibles,
  LIMITE_PERIODE,
  lireParametres,
} from "@planner/components/calendrier/calcul";
import { EntetePage } from "@planner/components/commun/entete-page";
import { PageShell } from "@planner/components/commun/page-shell";
import { listerMarques, listerPublications } from "@planner/lib/publications/requetes";
import { exigerEquipe } from "@planner/lib/session";

export const metadata: Metadata = { title: "Calendrier" };

/** Nombre de brouillons sans date montrés dans la liste latérale. */
const LIMITE_SANS_DATE = 30;

/**
 * Calendrier de l'équipe : tous les clients sur une seule grille, ou un seul.
 *
 * L'état de l'écran est dans l'adresse :
 *   ?vue=mois|semaine&date=2026-12-07&marque=<id>&reseau=<RESEAU>&etat=<etat du badge>
 */
export default async function PageCalendrier({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const acteur = await exigerEquipe();
  const maintenant = new Date();
  const aujourdhui = jourDe(maintenant);

  const marques = await listerMarques(acteur);
  const parametres = lireParametres(
    await searchParams,
    aujourdhui,
    marques.map((m) => m.id),
  );
  const jours = joursVisibles(parametres.vue, parametres.date);
  const { du, au } = bornesRequete(jours);

  const filtres = {
    marqueIds: parametres.marque ? [parametres.marque] : undefined,
    reseaux: parametres.reseau ? [parametres.reseau] : undefined,
  };
  // Un brouillon sans date n'a qu'un état possible : « Brouillon ».
  const montrerSansDate = parametres.etat === null || parametres.etat === "brouillon";

  const [periode, sansDate] = await Promise.all([
    listerPublications(
      acteur,
      {
        ...filtres,
        ...(parametres.etat ? filtresPourEtat(parametres.etat) : {}),
        du,
        au,
        ordre: "chronologique",
        parPage: LIMITE_PERIODE,
      },
      maintenant,
    ),
    montrerSansDate
      ? listerPublications(
          acteur,
          { ...filtres, sansDate: true, statuts: ["BROUILLON"], ordre: "recent", parPage: LIMITE_SANS_DATE },
          maintenant,
        )
      : null,
  ]);

  // La requête déborde d'un jour de chaque côté (marques d'un autre fuseau) et
  // l'état du badge dépend de l'heure : on resserre ici.
  const publications = periode.publications.filter((publication) => {
    if (parametres.etat && publication.etat !== parametres.etat) return false;
    const jour = jourLocalDe(publication);
    return jour !== null && jours.includes(jour);
  });

  const client = marques.find((m) => m.id === parametres.marque);

  return (
    <PageShell>
      <EntetePage
        titre="Calendrier"
        icone={CalendarDays}
        teinte="violet"
        description={client ? client.nom : "Tous les clients"}
      />
      <Calendrier
        parametres={parametres}
        jours={jours}
        aujourdhui={aujourdhui}
        marques={marques.map((m) => ({
          id: m.id,
          nom: m.nom,
          couleur: m.couleur,
          logoUrl: m.logoUrl,
          fuseau: m.fuseau,
        }))}
        publications={publications}
        totalPeriode={periode.total}
        limitePeriode={LIMITE_PERIODE}
        sansDate={sansDate?.publications ?? []}
        totalSansDate={sansDate?.total ?? 0}
      />
    </PageShell>
  );
}
