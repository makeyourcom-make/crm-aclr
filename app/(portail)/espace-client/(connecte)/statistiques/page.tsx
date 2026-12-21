import Link from "next/link";
import { Suspense } from "react";

import { AdsDuMois, EnLecture, SiteDuMois, StatistiquesGroupe, StatistiquesMarque } from "@/components/portal/statistiques-marque";
import { requirePortalClient } from "@/lib/portal-session";
import { chargerStatsDuGroupe, chargerStatsDuMois, marquesDuClient } from "@/lib/portal-statistiques";
import { derniersMois, libelleMois, moisParDefaut, periodeDuMois } from "@/lib/portal-stats";
import { cn } from "@/lib/utils";
import { cleDuJour } from "@planner/lib/statistiques/calcul";

const BASE = "/espace-client/statistiques";
/** Valeur de `?marque=` pour le total de toutes les entités. */
const GROUPE = "groupe";

/**
 * Espace client - « Mes statistiques » : les chiffres de l'écran de l'équipe,
 * mois par mois (réseaux sociaux, fiche Google, annonces, site). Un client qui a
 * plusieurs entités arrive sur le total du groupe, puis les regarde une à une.
 */
export default async function PortalStatistiques({
  searchParams,
}: {
  searchParams: Promise<{ mois?: string | string[]; marque?: string | string[] }>;
}) {
  const client = await requirePortalClient();
  const parametres = await searchParams;
  const maintenant = new Date();
  const aujourdhui = cleDuJour(maintenant);
  const choix = derniersMois(aujourdhui, 6);
  const mois = choix.find((m) => m === parametres.mois) ?? moisParDefaut(aujourdhui);
  const periode = periodeDuMois(mois, aujourdhui);

  const lu = await marquesDuClient(client.prospectId)
    .then(async (marques) => {
      // Une adresse tapée à la main ne peut mener qu'à une marque de CE client.
      const marque = marques.find((m) => m.id === parametres.marque) ?? (marques.length > 1 ? null : marques[0]);
      if (marque) {
        const stats = await chargerStatsDuMois(marque.id, mois, aujourdhui, maintenant);
        return { marques, regardees: [marque], choix: marque.id, stats, groupe: null };
      }
      const groupe = marques.length > 1 ? await chargerStatsDuGroupe(marques, mois, aujourdhui, maintenant) : null;
      return { marques, regardees: marques, choix: GROUPE, stats: groupe, groupe };
    })
    .catch((erreur: unknown) => {
      console.error("[espace client : statistiques]", erreur);
      return null;
    });

  const adresse = (m: string, marqueId?: string) => {
    const p = new URLSearchParams({ mois: m });
    if (marqueId && lu && lu.marques.length > 1) p.set("marque", marqueId);
    return `${BASE}?${p}`;
  };
  const lecture = { mois, aujourdhui, maintenant };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold">Mes statistiques</h1>
          <p className="text-sm text-muted-foreground">
            <span className="inline-block first-letter:uppercase">{libelleMois(mois)}</span>
            {periode.enCours && " (mois en cours)"}
            {periode.avant &&
              (periode.enCours
                ? `, comparé aux mêmes jours de ${libelleMois(periode.moisAvant)}`
                : `, comparé à ${libelleMois(periode.moisAvant)}`)}
          </p>
        </div>
        {lu && lu.marques.length > 1 && (
          <nav aria-label="Choisir l'activité" className="flex flex-wrap gap-2">
            <Pastille href={adresse(mois, GROUPE)} actif={lu.choix === GROUPE}>
              Total du groupe
            </Pastille>
            {lu.marques.map((m) => (
              <Pastille key={m.id} href={adresse(mois, m.id)} actif={m.id === lu.choix}>
                {m.nom}
              </Pastille>
            ))}
          </nav>
        )}
        <nav aria-label="Choisir le mois" className="flex flex-wrap gap-2">
          {choix.map((m) => (
            <Pastille key={m} href={adresse(m, lu?.choix)} actif={m === mois}>
              <span className="inline-block first-letter:uppercase">{libelleMois(m).replace(/ \d{4}$/, "")}</span>
            </Pastille>
          ))}
        </nav>
      </div>

      {!lu ? (
        <Vide>Vos statistiques sont momentanément indisponibles. Réessayez dans quelques minutes.</Vide>
      ) : !lu.stats ? (
        <Vide>
          Nous mettons en place le suivi de vos statistiques. Elles apparaîtront ici dès que vos comptes seront
          reliés.
        </Vide>
      ) : (
        <>
          {lu.groupe ? (
            <StatistiquesGroupe stats={lu.groupe} mois={libelleMois(mois)} adresse={(id) => adresse(mois, id)} />
          ) : (
            <StatistiquesMarque stats={lu.stats} mois={libelleMois(mois)} />
          )}
          {lu.regardees.map((m) => (
            <Suspense key={`ads-${m.id}-${mois}`} fallback={null}>
              <AdsDuMois {...lecture} marqueId={m.id} />
            </Suspense>
          ))}
          {lu.stats.sites.map((site) => (
            <Suspense
              key={`${site.id}-${mois}`}
              fallback={<EnLecture>Lecture des chiffres de votre site chez Google…</EnLecture>}
            >
              <SiteDuMois {...lecture} marqueId={site.marque.id} site={site} />
            </Suspense>
          ))}
          <p className="text-xs text-muted-foreground">
            Chiffres relevés chaque jour par MakeYourCom. Ceux de la recherche Google arrivent avec deux à trois jours
            de décalage. L&apos;évolution n&apos;est écrite que lorsque le mois d&apos;avant a été compté en entier.
          </p>
        </>
      )}
    </div>
  );
}

function Pastille({ href, actif, children }: { href: string; actif: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={actif ? "true" : undefined}
      className={cn(
        "inline-flex min-h-9 items-center rounded-full px-3.5 text-[13px] font-semibold outline-none focus-visible:ring-4 focus-visible:ring-navy-100",
        actif ? "bg-foreground text-background" : "border border-border bg-card hover:bg-muted",
      )}
    >
      {children}
    </Link>
  );
}

function Vide({ children }: { children: React.ReactNode }) {
  return <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">{children}</p>;
}
