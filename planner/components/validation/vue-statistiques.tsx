/**
 * Onglet « Statistiques » de l'espace d'une marque, côté client : tout au même
 * endroit, sur la période choisie (30 derniers jours par défaut). Les réseaux et
 * les fiches (tuiles, courbe des abonnés, compte par compte), Google Ads (à part,
 * jamais additionné aux clics du site), puis le site dans Google et Bing. Pas de bouton « Relever » ni de lien vers l'écran
 * agence : le client regarde ses chiffres, il ne les pilote pas. Composant
 * serveur.
 */
import { ChartColumn, Eye, Heart, MousePointerClick, Radio, Send, Users } from "lucide-react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { LigneClicsAds, SectionAds } from "@planner/components/statistiques/ads";
import { CeQuiAEteFait } from "@planner/components/statistiques/ce-qui-a-ete-fait";
import { BarresReseaux, Comparaison, Ecart, TableauComptes } from "@planner/components/statistiques/blocs";
import { FiltresPeriode } from "@planner/components/statistiques/commandes";
import { SectionFichesGoogle } from "@planner/components/statistiques/fiches-google";
import { Graphique } from "@planner/components/statistiques/graphique";
import { ExplicationRecherche, SectionSite } from "@planner/components/statistiques/page-site";
import type { DonneesStatistiques } from "@planner/components/validation/types";
import { formatDateHeure, pluriel } from "@planner/lib/format";
import { FENETRE_INTERACTIONS_JOURS } from "@planner/lib/statistiques/calcul";
import { libelleDates, libelleDuree, libellePeriode } from "@planner/lib/statistiques/criteres";
import type { MesureComparee } from "@planner/lib/statistiques/lecture";
import { detailPublications } from "@planner/lib/statistiques/textes";

export function VueStatistiques({
  donnees,
  base,
}: {
  donnees: DonneesStatistiques | null;
  /** Adresse de cet onglet : les choix de période s'y ajoutent. */
  base: string;
}) {
  if (!donnees || (donnees.stats.comptes.length === 0 && !donnees.ads && !donnees.fiches && donnees.fait.length === 0)) {
    return (
      <EtatVide
        icone={ChartColumn}
        titre="Pas encore de statistiques"
        description="Vos chiffres apparaîtront ici dès que vos comptes seront reliés par l'agence."
      />
    );
  }

  const { stats, criteres, aujourdhui, sites, ads, fiches, fait } = donnees;
  const { totaux, periode, comparaison } = stats;

  // Seuls Google Ads ou une fiche Google sont reliés : pas de tuiles ni de courbes vides pour des réseaux que le client n'a pas.
  if (stats.comptes.length === 0) {
    return (
      <div className="flex flex-col gap-5">
        <FiltresPeriode criteres={{ ...criteres, marqueId: null }} periode={periode} aujourdhui={aujourdhui} base={base} />
        <p className="text-sm font-semibold text-muted-foreground">
          {libellePeriode(criteres, periode)}
          {comparaison ? ` · comparés à la période ${libelleDates(comparaison.periode)}` : ""}
        </p>
        <CeQuiAEteFait lignes={fait} periode={libellePeriode(criteres, periode)} />
        <SectionFichesGoogle stats={fiches} seul pourClient />
        <SectionAds ads={ads} seul pourClient />
      </div>
    );
  }

  const duree = libelleDuree(periode);
  const dernieres = periode.fin === aujourdhui;

  /** La ligne « face à la période comparée » d'une tuile : seuls comptent les comptes chiffrés aux deux périodes. */
  const face = (mesure: MesureComparee) => {
    if (!comparaison) return null;
    const commun = comparaison.communs[mesure];
    return <Comparaison actuel={commun?.actuel ?? null} avant={commun?.avant ?? null} />;
  };

  return (
    <div className="flex flex-col gap-5">
      <FiltresPeriode criteres={{ ...criteres, marqueId: null }} periode={periode} aujourdhui={aujourdhui} base={base} />

      <p className="text-sm font-semibold text-muted-foreground">
        {`${pluriel(stats.comptes.length + (ads ? 1 : 0), "compte")} · ${libellePeriode(criteres, periode)}`}
        {comparaison ? ` · comparés à la période ${libelleDates(comparaison.periode)}` : ""}
        {stats.dernierReleveLe ? ` · dernier relevé : ${formatDateHeure(stats.dernierReleveLe)}` : ""}
      </p>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <TuileStat
          libelle="Abonnés"
          valeur={totaux.abonnes ?? "—"}
          teinte="bleu"
          icone={Users}
          detail={
            <>
              {totaux.abonnes === null ? (
                "pas encore de relevé"
              ) : totaux.evolutionAbonnes === null ? (
                `sur ${pluriel(totaux.comptesChiffres, "compte")} · l'évolution arrive au 2e relevé`
              ) : (
                <Ecart valeur={totaux.evolutionAbonnes} suffixe={duree} />
              )}
              {face("abonnes")}
            </>
          }
        />
        <TuileStat
          libelle="Vues"
          valeur={totaux.vues ?? "—"}
          teinte="rouge"
          icone={Eye}
          detail={
            <>
              <span className="block">
                {totaux.vues === null ? "pas encore de chiffre" : `${duree} · YouTube, Facebook, Instagram`}
              </span>
              {face("vues")}
            </>
          }
        />
        <TuileStat
          libelle="Portée par jour"
          valeur={totaux.portee ?? "—"}
          teinte="violet"
          icone={Radio}
          detail={
            <>
              <span className="block">
                {totaux.portee === null ? "pas encore de chiffre" : "en moyenne · Facebook, Instagram, site (apparitions)"}
              </span>
              {face("portee")}
            </>
          }
        />
        <TuileStat
          libelle="Clics du site"
          valeur={totaux.clics ?? "—"}
          teinte="or"
          icone={MousePointerClick}
          detail={
            <>
              <span className="block">
                {totaux.clics === null ? "site web non relié à la recherche" : `visites venues de la recherche Google et Bing · ${duree}`}
              </span>
              <LigneClicsAds ads={ads} />
            </>
          }
        />
        <TuileStat
          libelle="Interactions"
          valeur={totaux.interactions ?? "—"}
          teinte="coral"
          icone={Heart}
          detail={
            <>
              <span className="block">
                {dernieres
                  ? `sur les contenus des ${FENETRE_INTERACTIONS_JOURS} derniers jours`
                  : `sur les contenus des ${FENETRE_INTERACTIONS_JOURS} jours avant la fin de la période`}
              </span>
              {face("interactions")}
            </>
          }
        />
        <TuileStat
          libelle="Publications"
          valeur={totaux.publications}
          teinte="vert"
          icone={Send}
          detail={
            <>
              <span className="block">
                {detailPublications(stats.comptes, periode.debut, duree)}
              </span>
              {comparaison && (
                <Comparaison actuel={totaux.publications} avant={comparaison.publicationsComparables ? comparaison.totaux.publications : null} />
              )}
            </>
          }
        />
      </div>

      <CeQuiAEteFait lignes={fait} periode={libellePeriode(criteres, periode)} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <CarteSection titre="Abonnés" icone={Users} teinte="bleu" description="Total de vos comptes, jour après jour">
          {totaux.abonnes === null ? (
            <EtatVide
              icone={Users}
              titre="Pas encore de relevé"
              description="Les chiffres arrivent dès le premier relevé des comptes reliés."
            />
          ) : (
            <Graphique mesure="Abonnés" forme="ligne" points={stats.series.abonnes} comparaison={comparaison?.series.abonnes} />
          )}
        </CarteSection>
        <CarteSection titre="Par réseau" icone={ChartColumn} teinte="violet" description={dernieres ? "Abonnés au dernier relevé" : "Abonnés à la fin de la période"}>
          <BarresReseaux lignes={stats.parReseau} />
        </CarteSection>
      </div>

      <CarteSection
        titre="Compte par compte"
        icone={Users}
        teinte="navy"
        description={`Chiffres de la période : ${libellePeriode(criteres, periode)}.`}
      >
        <TableauComptes comptes={stats.comptes} suffixeAdresse="" lien={false} />
      </CarteSection>

      <SectionFichesGoogle stats={fiches} seul pourClient />
      <SectionAds ads={ads} seul pourClient />

      {sites.map((site) => (
        <SectionSite key={site.compte.id} {...site} pourClient />
      ))}
      {sites.length > 0 && <ExplicationRecherche />}
    </div>
  );
}
