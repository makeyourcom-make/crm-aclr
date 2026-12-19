/**
 * Fiche d'un client, onglet « Statistiques » : la vue d'ensemble de ce client
 * seul sur les 30 derniers jours (abonnés, vues, portée, interactions,
 * publications), la courbe des abonnés, puis un compte par ligne. Le bouton
 * « Toutes les statistiques » ouvre l'écran complet, déjà filtré sur ce client,
 * pour changer de période ou comparer.
 */
import { ArrowRight, ChartColumn, Eye, Heart, MousePointerClick, Radio, Send, Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { BlocAdsFiche } from "@planner/components/clients/bloc-ads-fiche";
import { ResultatsPosts } from "@planner/components/clients/resultats-posts";
import { CarteSection } from "@planner/components/commun/carte-section";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { LigneClicsAds } from "@planner/components/statistiques/ads";
import { BarresReseaux, Ecart, TableauComptes } from "@planner/components/statistiques/blocs";
import { BoutonRelever } from "@planner/components/statistiques/commandes";
import { SectionFichesGoogle } from "@planner/components/statistiques/fiches-google";
import { Graphique } from "@planner/components/statistiques/graphique";
import { buttonVariants } from "@planner/components/ui/button";
import type { StatistiquesFiches } from "@planner/lib/fiches-google/lecture";
import { formatDateHeure, pluriel } from "@planner/lib/format";
import type { StatistiquesAds } from "@planner/lib/google-ads/lecture";
import type { Resultats } from "@planner/lib/resultats/lecture";
import { FENETRE_INTERACTIONS_JOURS } from "@planner/lib/statistiques/calcul";
import { libelleDuree } from "@planner/lib/statistiques/criteres";
import type { Statistiques } from "@planner/lib/statistiques/lecture";
import { detailPublications } from "@planner/lib/statistiques/textes";

async function ClicsAds({ ads }: { ads: Promise<StatistiquesAds | null> }) {
  return <LigneClicsAds ads={await ads} ancre={false} />;
}

export function SectionStatistiques({
  marqueId,
  marqueNom,
  stats,
  erreurLecture,
  ads,
  adsRelie,
  fiches,
  resultats,
}: {
  marqueId: string;
  marqueNom: string;
  /** Null : la lecture a échoué (voir `erreurLecture`) ou le client est archivé. */
  stats: Statistiques | null;
  erreurLecture: string | null;
  /** Google Ads du client, lu chez Google pendant que le reste s'affiche (la fiche n'attend pas). */
  ads: Promise<StatistiquesAds | null>;
  /** Fiches Google du client, d'après les rapports importés ; null : aucune. */
  fiches: StatistiquesFiches | null;
  /** Un compte Google Ads est choisi pour ce client. */
  adsRelie: boolean;
  /** Résultats post par post ; null : ce client n'est pas encore suivi ainsi. */
  resultats: Resultats | null;
}) {
  const complet = `/planner/statistiques?client=${encodeURIComponent(marqueId)}`;

  if (!stats || stats.comptes.length === 0) {
    return (
      <div className="flex flex-col gap-5">
        {adsRelie && !erreurLecture ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-muted-foreground">{marqueNom}</p>
            <Link href={complet} className={buttonVariants({ variant: "outline" })}>
              Meilleure annonce, recherches et périodes
            </Link>
          </div>
        ) : fiches && !erreurLecture ? (
          <p className="text-sm font-semibold text-muted-foreground">{marqueNom}</p>
        ) : (
          <EtatVide
            icone={ChartColumn}
            titre={erreurLecture ? "Les statistiques n'ont pas pu être lues" : "Aucun compte à suivre pour ce client"}
            description={
              erreurLecture ??
              "Les chiffres apparaissent ici dès qu'un canal actif est relié : onglet « Canaux », bouton « Synchroniser »."
            }
          />
        )}
        <SectionFichesGoogle stats={fiches} seul />
        {adsRelie && <BlocAdsFiche marqueId={marqueId} />}
      </div>
    );
  }

  const { totaux, periode } = stats;
  const duree = libelleDuree(periode);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-muted-foreground">
          {`${marqueNom} · ${pluriel(stats.comptes.length, "compte")} · ${duree}`}
          {stats.dernierReleveLe ? ` · dernier relevé : ${formatDateHeure(stats.dernierReleveLe)}` : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <BoutonRelever marqueId={marqueId} />
          <Link href={complet} className={buttonVariants({ variant: "outline", size: "lg" })}>
            Toutes les statistiques
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <TuileStat
          libelle="Abonnés"
          valeur={totaux.abonnes ?? "—"}
          teinte="bleu"
          icone={Users}
          detail={
            totaux.abonnes === null ? (
              "pas encore de relevé"
            ) : totaux.evolutionAbonnes === null ? (
              `sur ${pluriel(totaux.comptesChiffres, "compte")} · l'évolution arrive au 2e relevé`
            ) : (
              <Ecart valeur={totaux.evolutionAbonnes} suffixe={duree} />
            )
          }
        />
        <TuileStat
          libelle="Vues"
          valeur={totaux.vues ?? "—"}
          teinte="rouge"
          icone={Eye}
          detail={totaux.vues === null ? "pas encore de chiffre" : `${duree} · YouTube, Facebook, Instagram`}
        />
        <TuileStat
          libelle="Portée par jour"
          valeur={totaux.portee ?? "—"}
          teinte="violet"
          icone={Radio}
          detail={totaux.portee === null ? "pas encore de chiffre" : "en moyenne · Facebook, Instagram, site (apparitions)"}
        />
        <TuileStat
          libelle="Clics du site"
          valeur={totaux.clics ?? "—"}
          teinte="or"
          icone={MousePointerClick}
          detail={
            <>
              <span className="block">
                {totaux.clics === null ? "site web non relié à Search Console" : `visites venues de la recherche Google et Bing · ${duree}`}
              </span>
              <Suspense fallback={null}>
                <ClicsAds ads={ads} />
              </Suspense>
            </>
          }
        />
        <TuileStat
          libelle="Interactions"
          valeur={totaux.interactions ?? "—"}
          teinte="coral"
          icone={Heart}
          detail={`sur les contenus des ${FENETRE_INTERACTIONS_JOURS} derniers jours`}
        />
        <TuileStat
          libelle="Publications"
          valeur={totaux.publications}
          teinte="vert"
          icone={Send}
          detail={detailPublications(stats.comptes, periode.debut, duree)}
        />
      </div>

      {resultats && <ResultatsPosts resultats={resultats} />}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <CarteSection titre="Abonnés" icone={Users} teinte="bleu" description="Total des comptes du client, jour après jour">
          {totaux.abonnes === null ? (
            <EtatVide
              icone={Users}
              titre="Pas encore de relevé"
              description="Clique sur « Relever maintenant » : les comptes reliés par une connexion officielle donnent leurs chiffres tout de suite, puis chaque nuit."
            />
          ) : (
            <Graphique mesure="Abonnés" forme="ligne" points={stats.series.abonnes} />
          )}
        </CarteSection>
        <CarteSection titre="Par réseau" icone={ChartColumn} teinte="violet" description="Abonnés au dernier relevé">
          <BarresReseaux lignes={stats.parReseau} />
        </CarteSection>
      </div>

      <CarteSection
        titre="Compte par compte"
        icone={Users}
        teinte="navy"
        description="Chiffres des 30 derniers jours. Clique sur un compte pour son détail."
      >
        <TableauComptes comptes={stats.comptes} suffixeAdresse="" />
      </CarteSection>

      <SectionFichesGoogle stats={fiches} seul />
      {adsRelie && <BlocAdsFiche marqueId={marqueId} />}
    </div>
  );
}
