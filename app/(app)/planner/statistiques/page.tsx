import { ChartColumn, Eye, GitCompareArrows, Heart, Info, MousePointerClick, Radio, Send, Users } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PageShell } from "@planner/components/commun/page-shell";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { LigneClicsAds, SectionAds } from "@planner/components/statistiques/ads";
import { BarresReseaux, Comparaison, Ecart, TableauComptes } from "@planner/components/statistiques/blocs";
import { SectionChatgpt } from "@planner/components/statistiques/chatgpt";
import { BoutonRelever, FiltresStats } from "@planner/components/statistiques/commandes";
import { SectionFichesGoogle } from "@planner/components/statistiques/fiches-google";
import { Graphique } from "@planner/components/statistiques/graphique";
import { ExplicationRecherche, SectionSite, SiteEnLecture } from "@planner/components/statistiques/page-site";
import { RelierChatgpt } from "@planner/components/statistiques/relier-chatgpt";
import { CommandesFichesGoogle } from "@planner/components/statistiques/rapport-fiches";
import { buttonVariants } from "@planner/components/ui/button";
import { chargerChatgpt, fichesChatgptARelier } from "@planner/lib/chatgpt";
import { chargerFichesGoogle } from "@planner/lib/fiches-google/lecture";
import { chargerReglagesFiches } from "@planner/lib/fiches-google/stockage";
import { formatDateHeure, pluriel } from "@planner/lib/format";
import { comptesRelies } from "@planner/lib/google-ads/connexion";
import { chargerAds, type StatistiquesAds } from "@planner/lib/google-ads/lecture";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";
import { cleDuJour, decalerJour, couverturePartielle, FENETRE_INTERACTIONS_JOURS, pasPour, regrouper } from "@planner/lib/statistiques/calcul";
import { adresseStats, libelleDates, libelleDuree, libellePeriode, lireCriteresStats } from "@planner/lib/statistiques/criteres";
import { chargerStatistiques, type MesureComparee } from "@planner/lib/statistiques/lecture";
import { chargerDetailSite, listerSites, type DetailSite } from "@planner/lib/statistiques/sites";
import { detailPublications } from "@planner/lib/statistiques/textes";
import { exigerEquipe } from "@planner/lib/session";
import { cn } from "@planner/lib/utils";

export const metadata: Metadata = { title: "Statistiques" };

type Parametres = Promise<Record<string, string | string[] | undefined>>;

const PAR_PAS = { jour: "par jour", semaine: "par semaine", mois: "par mois" } as const;

/** Les blocs lus chez Google arrivent quand Google répond, sans retenir le reste de l'écran (section 33). */
async function SiteLu({ detail }: { detail: Promise<DetailSite> }) {
  return <SectionSite {...await detail} />;
}
async function ClicsAdsLus({ ads }: { ads: Promise<StatistiquesAds | null> }) {
  return <LigneClicsAds ads={await ads} />;
}
async function AdsLues({ ads, seul }: { ads: Promise<StatistiquesAds | null>; seul: boolean }) {
  return <SectionAds ads={await ads} seul={seul} />;
}

/**
 * Statistiques (contrat, section 19) : le résumé de tous les comptes, puis un
 * compte par ligne ; chaque ligne ouvre le détail du compte. Les filtres du haut
 * (période, comparaison, client, réseau) valent pour tout ce qui est dessous.
 */
export default async function PageStatistiques({ searchParams }: { searchParams: Parametres }) {
  const acteur = await exigerEquipe();
  const criteres = lireCriteresStats(await searchParams);
  const maintenant = new Date();
  // Clics payants, montrés à part (section 32) : partis tout de suite, attendus dans leur bloc.
  const ads = chargerAds(acteur, criteres, maintenant);
  ads.catch(() => undefined);
  // Ces deux lectures ne demandent rien à Google : l'écran s'affiche sans attendre.
  const [stats, sites, fiches, reglagesFiches] = await Promise.all([
    chargerStatistiques(acteur, criteres, maintenant),
    listerSites(acteur, criteres, maintenant),
    chargerFichesGoogle(acteur, criteres, maintenant),
    criteres.reseau && criteres.reseau !== "GBP" ? null : chargerReglagesFiches(acteur),
  ]);
  const marquesVues = stats.marques.filter((m) => !criteres.marqueId || m.id === criteres.marqueId).map((m) => m.id);
  // ChatGPT (section 98) n'est pas un réseau : montré seulement sans filtre de réseau.
  const [chatgpt, chatgptARelier] = criteres.reseau ? [[], []] : await Promise.all([chargerChatgpt(marquesVues, stats.periode), fichesChatgptARelier(acteur)]);
  const nbAds = criteres.reseau
    ? 0
    : (await comptesRelies(marquesVues)).size;
  // Chiffres Google (Search Console) et Bing de chaque site, additionnés (sections 29 et 31).
  const detailsSites = sites
    .filter((s) => s.aDetailler)
    .map((site) => {
      const detail = chargerDetailSite(acteur, site.id, criteres, maintenant, site.bing);
      detail.catch(() => undefined);
      return { site, detail };
    });
  const sitesARelier = sites.filter((s) => s.etat === "NON_RELIE");
  const { totaux, periode, comparaison } = stats;

  const client = criteres.marqueId ? stats.marques.find((m) => m.id === criteres.marqueId) : null;
  const perimetre = client ? client.nom : "Tous les clients";
  const suffixe = adresseStats({ ...criteres, marqueId: null, reseau: null }, "");
  const aujourdhui = cleDuJour(maintenant);
  const duree = libelleDuree(periode);
  const fenetreInteractions =
    periode.fin === aujourdhui
      ? `sur les contenus des ${FENETRE_INTERACTIONS_JOURS} derniers jours`
      : `sur les contenus des ${FENETRE_INTERACTIONS_JOURS} jours avant la fin de la période`;
  const pas = pasPour(periode.nombre);
  // Une autre période repart d'un bloc « en lecture » : sinon l'ancien écran resterait jusqu'à la réponse de Google.
  const clePeriode = [periode.debut, periode.fin, comparaison?.periode.debut, comparaison?.periode.fin, criteres.marqueId].join("|");
  const blocAds = nbAds > 0 && (
    <Suspense key={`ads|${clePeriode}`} fallback={<p role="status" className="text-[13px] font-medium text-muted-foreground">Lecture des chiffres Google Ads…</p>}>
      <AdsLues ads={ads} seul={criteres.marqueId !== null} />
    </Suspense>
  );
  const blocFiches = (
    <SectionFichesGoogle
      stats={fiches}
      seul={criteres.marqueId !== null}
      commandes={
        reglagesFiches && (
          // Les dates que Google propose de lui-même : sept jours, finis il y a trois jours.
          <CommandesFichesGoogle reglages={reglagesFiches} debutPropose={decalerJour(aujourdhui, -9)} finProposee={decalerJour(aujourdhui, -3)} />
        )
      }
    />
  );
  const blocChatgpt = (
    <SectionChatgpt
      clients={chatgpt}
      avecNoms={criteres.marqueId === null}
      aRelier={chatgptARelier.length > 0 && <RelierChatgpt fiches={chatgptARelier} marques={stats.marques.map(({ id, nom }) => ({ id, nom }))} />}
    />
  );
  const automatiques = stats.comptes.filter((c) => c.mode === "AUTOMATIQUE").length;
  const parFenetre = stats.comptes.filter((c) => c.mode === "FENETRE").length;
  const parRapport = stats.comptes.filter((c) => c.mode === "RAPPORT").length;
  const aSaisir = stats.comptes.length - automatiques - parFenetre - parRapport;
  // Comptes Facebook et Instagram relevés, mais dont Meta ne donne pas (encore) les vues et la portée.
  const metaSansVues = stats.comptes.filter(
    (c) => c.mode === "AUTOMATIQUE" && c.reseau !== "YOUTUBE" && c.dernierReleve !== null && c.vues === null && c.portee === null,
  ).length;

  /** La ligne « face à la période comparée » d'une tuile : seuls comptent les comptes chiffrés aux deux périodes. */
  const face = (mesure: MesureComparee) => {
    if (!comparaison) return null;
    const commun = comparaison.communs[mesure];
    if (!commun) return <Comparaison actuel={null} avant={null} />;
    const notes = [
      commun.comptes < commun.sur ? `sur ${commun.comptes} des ${pluriel(commun.sur, "compte")}` : null,
      mesure === "vues" || mesure === "portee" ? couverturePartielle(comparaison.series[mesure]) : null,
    ].filter(Boolean);
    return <Comparaison actuel={commun.actuel} avant={commun.avant} note={notes.join(" · ") || undefined} />;
  };

  return (
    <PageShell largeur="pleine" className="mx-auto w-full max-w-[1500px]">
      <EntetePage
        titre="Statistiques"
        icone={ChartColumn}
        teinte="bleu"
        description={`${perimetre} · ${pluriel(stats.comptes.length + nbAds, "compte")} · ${libellePeriode(criteres, periode)}`}
        actions={<BoutonRelever marqueId={criteres.marqueId} />}
      />

      <div className="flex flex-col gap-5">
        <FiltresStats
          criteres={criteres}
          periode={periode}
          aujourdhui={aujourdhui}
          marques={stats.marques}
          reseaux={LISTE_RESEAUX}
        />

        {comparaison && (
          <p className="-mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-muted-foreground">
            <GitCompareArrows aria-hidden="true" className="size-4 shrink-0" />
            <span>
              {`Période regardée : ${libelleDates(periode)} (${pluriel(periode.nombre, "jour")}). Comparée à la période ${libelleDates(comparaison.periode)} (${pluriel(comparaison.periode.nombre, "jour")}).`}
            </span>
          </p>
        )}

        {stats.comptes.length === 0 ? (
          <>
            {nbAds === 0 && !fiches && chatgpt.length === 0 && (
              <EtatVide
                icone={ChartColumn}
                titre="Aucun compte à suivre ici"
                description="Aucun compte actif ne correspond à ces filtres. Change de client ou de réseau, ou ajoute un canal dans la fiche du client."
              />
            )}
            {blocFiches}
            {blocChatgpt}
            {blocAds}
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 2xl:grid-cols-6">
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
                      {totaux.clics === null
                        ? "site web non relié à Search Console"
                        : `visites venues de la recherche Google et Bing · ${duree}`}
                    </span>
                    {nbAds > 0 && (
                      <Suspense key={`clics|${clePeriode}`} fallback={null}>
                        <ClicsAdsLus ads={ads} />
                      </Suspense>
                    )}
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
                    <span className="block">{fenetreInteractions}</span>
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
                    <span className="block">{detailPublications(stats.comptes, periode.debut, duree)}</span>
                    {comparaison && (
                      <Comparaison
                        actuel={totaux.publications}
                        avant={comparaison.publicationsComparables ? comparaison.totaux.publications : null}
                      />
                    )}
                  </>
                }
              />
            </div>

            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <CarteSection
                titre="Abonnés"
                icone={Users}
                teinte="bleu"
                description="Total des comptes suivis, jour après jour"
              >
                {totaux.abonnes === null ? (
                  <EtatVide
                    icone={Users}
                    titre="Pas encore de relevé"
                    description="Clique sur « Relever maintenant » : les comptes reliés par une connexion officielle donnent leurs chiffres tout de suite, puis chaque nuit."
                  />
                ) : (
                  <>
                    <Graphique
                      mesure="Abonnés"
                      forme="ligne"
                      points={stats.series.abonnes}
                      comparaison={comparaison?.series.abonnes}
                    />
                    {stats.joursReleves < 2 ? (
                      <p className="mt-2 text-[13px] font-medium text-muted-foreground">
                        La courbe se dessine à partir du deuxième relevé : un point s&apos;ajoute chaque jour.
                      </p>
                    ) : (
                      stats.joursReleves < periode.nombre / 2 && (
                        <p className="mt-2 text-[13px] font-medium text-muted-foreground">
                          {`Les abonnés sont relevés depuis ${pluriel(stats.joursReleves, "jour")} seulement sur cette période : la courbe se remplit jour après jour.`}
                        </p>
                      )
                    )}
                  </>
                )}
              </CarteSection>

              <CarteSection titre="Par réseau" icone={ChartColumn} teinte="violet" description={periode.fin === aujourdhui ? "Abonnés au dernier relevé" : "Abonnés à la fin de la période"}>
                <BarresReseaux lignes={stats.parReseau} />
              </CarteSection>
            </div>

            <div className={totaux.vues === null ? "grid gap-5" : "grid items-start gap-5 xl:grid-cols-2"}>
              <CarteSection
                titre="Publications parues"
                icone={Send}
                teinte="vert"
                description={`${PAR_PAS[pas].replace("par", "Par")}, d'où qu'elles viennent pour Facebook, Instagram et YouTube`}
              >
                <Graphique
                  mesure="Publications"
                  forme="colonnes"
                  pas={pas}
                  points={regrouper(stats.series.publications, pas, "somme")}
                  comparaison={comparaison ? regrouper(comparaison.series.publications, pas, "somme") : undefined}
                  hauteur={200}
                />
              </CarteSection>
              {totaux.vues !== null && (
                <CarteSection
                  titre="Vues"
                  icone={Eye}
                  teinte="rouge"
                  description={`${PAR_PAS[pas].replace("par", "Par")}, tous réseaux confondus, sans les clics du site`}
                >
                  <Graphique
                    mesure="Vues"
                    forme="colonnes"
                    pas={pas}
                    points={regrouper(stats.series.vues, pas, "somme")}
                    comparaison={comparaison ? regrouper(comparaison.series.vues, pas, "somme") : undefined}
                    hauteur={200}
                  />
                </CarteSection>
              )}
            </div>

            {totaux.portee !== null && (
              <CarteSection
                titre="Portée"
                icone={Radio}
                teinte="violet"
                description={
                  pas === "jour"
                    ? "Comptes touchés chaque jour (Facebook, Instagram). Une même personne peut compter plusieurs jours : ce chiffre ne s'additionne pas."
                    : `Comptes touchés par jour, en moyenne ${PAR_PAS[pas]} (Facebook, Instagram). Une même personne peut compter plusieurs jours : ce chiffre ne s'additionne pas.`
                }
              >
                <Graphique
                  mesure={pas === "jour" ? "Comptes touchés" : "Comptes touchés par jour"}
                  forme="colonnes"
                  pas={pas}
                  points={regrouper(stats.series.portee, pas, "moyenne")}
                  comparaison={comparaison ? regrouper(comparaison.series.portee, pas, "moyenne") : undefined}
                  hauteur={200}
                />
              </CarteSection>
            )}

            <CarteSection
              titre="Compte par compte"
              icone={Users}
              teinte="navy"
              description={
                stats.dernierReleveLe
                  ? `Chiffres de la période regardée. Dernier relevé : ${formatDateHeure(stats.dernierReleveLe)}. Clique sur un compte pour son détail.`
                  : "Clique sur un compte pour son détail."
              }
            >
              <TableauComptes comptes={stats.comptes} suffixeAdresse={suffixe} />
            </CarteSection>

            {blocFiches}
            {blocChatgpt}
            {blocAds}

            {detailsSites.map(({ site, detail }) => (
              <Suspense key={`${site.id}|${clePeriode}`} fallback={<SiteEnLecture site={site} />}>
                <SiteLu detail={detail} />
              </Suspense>
            ))}

            {sitesARelier.length > 0 && (
              <CarteSection titre="Sites web à relier à Search Console" icone={Info} teinte="bleu">
                <p className="text-[13px] font-medium text-muted-foreground">
                  {`${pluriel(sitesARelier.length, "site n'est pas relié", "sites ne sont pas reliés")} à Search Console (${sitesARelier
                    .map((s) => s.libelle)
                    .join(", ")}) : fiche du client, onglet « Canaux », bouton « Relier à Search Console ».`}
                </p>
              </CarteSection>
            )}

            {detailsSites.length > 0 && <ExplicationRecherche />}

            <Encart icone={Info} titre="D'où viennent ces chiffres">
              <p>
                {`${pluriel(automatiques, "compte est relevé", "comptes sont relevés")} tout seul chaque nuit (YouTube, Facebook et Instagram reliés par la connexion officielle). Pour les abonnés, l'historique commence au premier relevé : une vue sur 180 ou 365 jours se remplit avec le temps.`}
              </p>
              <p>
                Les vues et la portée sont données jour par jour et reprises en arrière : jusqu&apos;à un an pour YouTube et
                Facebook, environ trois mois pour la portée d&apos;Instagram. Les vues d&apos;Instagram, elles, ne remontent pas
                avant le premier relevé.
              </p>
              {parFenetre > 0 && (
                <p>
                  {`${pluriel(parFenetre, "compte LinkedIn ou TikTok a son nombre d'abonnés lu une fois par jour dans sa fenêtre connectée", "comptes LinkedIn ou TikTok ont leur nombre d'abonnés lu une fois par jour dans leur fenêtre connectée")}, quand le poste des fenêtres tourne. Devant un écran de connexion ou de contrôle, la lecture s'arrête et reprend le lendemain.`}
                </p>
              )}
              {aSaisir > 0 && (
                <p>
                  {`${pluriel(aSaisir, "compte n'a", "comptes n'ont")} pas de source (fiche Google, site, ou compte qui n'est relié ni par une connexion officielle ni par une fenêtre) : ouvre le compte et saisis son nombre d'abonnés quand tu veux un point de repère.`}
                </p>
              )}
            </Encart>

            {metaSansVues > 0 && (
              <Encart icone={Radio} teinte="violet" titre="Vues et portée de Facebook et d'Instagram">
                <p>
                  {`Meta ne les donne pas encore pour ${pluriel(metaSansVues, "compte")} : renouvelle l'accord ici, en gardant tout coché sur l'écran de Meta. Il vaut pour tous les comptes déjà reliés, sans changer leurs réglages. Clique ensuite sur « Relever maintenant ».`}
                </p>
                <p className="pt-1">
                  <a href="/api/meta/connexion?tous=1&stats=1" className={cn(buttonVariants({ size: "sm", variant: "outline" }))}>
                    Renouveler l&apos;accord Meta
                  </a>
                </p>
              </Encart>
            )}
          </>
        )}
      </div>
    </PageShell>
  );
}
