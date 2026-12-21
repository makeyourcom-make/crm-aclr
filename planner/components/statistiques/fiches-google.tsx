/**
 * Fiches Google dans « Statistiques » (contrat, section 34) : vues dans la
 * recherche et sur Maps, appels, itinéraires, clics vers le site, fiche par
 * fiche. Les jours couverts par les rapports sont toujours écrits ; rien n'est
 * ajouté aux autres chiffres de la page. Utilisable côté serveur.
 */
import { Info, MapPin, MousePointerClick, Navigation, Phone, Search, Store } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { Comparaison } from "@planner/components/statistiques/blocs";
import type { StatistiquesFiches, TotauxFiche } from "@planner/lib/fiches-google/lecture";
import { formatNombre, pluriel } from "@planner/lib/format";
import { libelleDates } from "@planner/lib/statistiques/criteres";

const COLONNES: { mesure: keyof TotauxFiche; titre: string }[] = [
  { mesure: "recherche", titre: "Vues recherche" },
  { mesure: "maps", titre: "Vues Maps" },
  { mesure: "appels", titre: "Appels" },
  { mesure: "itineraires", titre: "Itinéraires" },
  { mesure: "clicsSite", titre: "Clics vers le site" },
];

const TUILES = [
  { mesure: "recherche", libelle: "Vues dans la recherche", detail: "personnes ayant vu la fiche dans Google", teinte: "bleu", icone: Search },
  { mesure: "maps", libelle: "Vues sur Maps", detail: "personnes ayant vu la fiche dans Google Maps", teinte: "vert", icone: MapPin },
  { mesure: "appels", libelle: "Appels", detail: "clics sur « Appeler »", teinte: "coral", icone: Phone },
  { mesure: "itineraires", libelle: "Itinéraires", detail: "demandes d'itinéraire", teinte: "violet", icone: Navigation },
  { mesure: "clicsSite", libelle: "Clics vers le site", detail: "depuis la fiche, comptés à part", teinte: "or", icone: MousePointerClick },
] as const;

const ecrire = (valeur: number | null) => (valeur === null ? "-" : formatNombre(valeur));

function Tableau({ stats, seul }: { stats: StatistiquesFiches; seul: boolean }) {
  return (
    <CarteSection titre="Fiche par fiche" icone={Store} teinte="navy">
      <div className="-mx-5 overflow-x-auto sm:-mx-6">
        <table className="w-full min-w-[720px] text-left text-[13px]">
          <thead className="text-xs font-bold text-muted-foreground">
            <tr className="border-b border-border">
              <th scope="col" className="py-2.5 pr-3 pl-5 sm:pl-6">
                Fiche
              </th>
              {COLONNES.map((c) => (
                <th key={c.mesure} scope="col" className="px-3 py-2.5 text-right last:pr-5 sm:last:pr-6">
                  {c.titre}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stats.fiches.map((fiche) => (
              <tr key={fiche.cle} className="border-b border-border last:border-b-0">
                <th scope="row" className="max-w-[320px] py-2.5 pr-3 pl-5 font-bold break-words text-foreground sm:pl-6">
                  {seul ? (
                    fiche.nom
                  ) : (
                    <Link href={`/planner/clients/${fiche.marque.id}`} className="hover:underline">
                      {fiche.marque.nom}
                    </Link>
                  )}
                  <span className="block text-xs font-medium text-muted-foreground">
                    {[seul ? null : fiche.nom, fiche.adresse].filter(Boolean).join(" · ")}
                  </span>
                </th>
                {COLONNES.map((c) => (
                  <td key={c.mesure} className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums last:pr-5 sm:last:pr-6">
                    {ecrire(fiche.totaux[c.mesure])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </CarteSection>
  );
}

/** `seul` : un seul client est regardé. `commandes` : boutons de l'administrateur, montrés même sans chiffre. `pourClient` : vouvoiement. */
export function SectionFichesGoogle({
  stats,
  seul,
  commandes,
  pourClient = false,
}: {
  stats: StatistiquesFiches | null;
  seul: boolean;
  commandes?: ReactNode;
  pourClient?: boolean;
}) {
  if (!stats && !commandes) return null;
  return (
    <section id="fiches-google" aria-label="Fiches Google" className="flex scroll-mt-20 flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-5">
        <h2 className="flex items-center gap-2 font-display text-lg leading-tight font-extrabold text-foreground">
          <Store aria-hidden="true" className="size-5 text-info-700" />
          Fiches Google
        </h2>
        <span className="mr-auto text-sm font-semibold text-muted-foreground">
          {stats && stats.rapports.length > 0
            ? `${stats.rapports.map(libelleDates).slice(0, 3).join(", ")}${stats.rapports.length > 3 ? "…" : ""} · ${pluriel(stats.joursCouverts, "jour couvert", "jours couverts")} sur ${stats.periode.nombre}`
            : "Vues, appels et itinéraires des fiches d'établissement"}
        </span>
        {commandes}
      </div>
      {!stats ? (
        <p className="text-[13px] font-medium text-muted-foreground">
          Aucun chiffre à montrer ici pour l&apos;instant : ajoute le rapport de Google, puis indique le client de chaque fiche.
        </p>
      ) : stats.rapports.length === 0 ? (
        <p className="text-[13px] font-medium text-muted-foreground">
          {`Aucun rapport ne tient en entier dans cette période. Le plus récent va ${libelleDates(stats.dernier)} : ${pourClient ? "choisissez" : "choisis"} une période qui le contient.`}
        </p>
      ) : stats.fiches.length === 0 ? (
        <p className="text-[13px] font-medium text-muted-foreground">Les rapports de cette période ne contiennent aucune fiche reliée à un client d&apos;ici.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
            {TUILES.map((t) => (
              <TuileStat
                key={t.mesure}
                libelle={t.libelle}
                valeur={stats.totaux[t.mesure] ?? "-"}
                teinte={t.teinte}
                icone={t.icone}
                detail={
                  <>
                    <span className="block">{t.detail}</span>
                    {stats.avant && <Comparaison actuel={stats.totaux[t.mesure]} avant={stats.avant[t.mesure]} />}
                  </>
                }
              />
            ))}
          </div>
          {(!seul || stats.fiches.length > 1) && <Tableau stats={stats} seul={seul} />}
        </>
      )}
      {stats && (
        <p className="flex items-start gap-2 text-[13px] font-medium text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Chiffres du rapport officiel de Google, que Google donne comme approximatifs. Il rend un total par rapport, sans détail
            par jour : ces chiffres restent à part des vues et des clics du site, plus haut.
          </span>
        </p>
      )}
    </section>
  );
}
