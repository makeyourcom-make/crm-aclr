/**
 * Statistiques d'une marque dans l'espace client, sur un mois : mêmes blocs que
 * l'écran « Statistiques » de l'équipe, sans commande, sans lien vers la
 * Production et sans message technique. Une évolution n'est écrite que si le
 * mois d'avant est compté en entier. Composant serveur.
 */
import {
  ChartColumn,
  ChevronDown,
  Eye,
  Heart,
  Layers,
  MousePointerClick,
  Radio,
  Send,
  Users,
} from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { SectionAds } from "@planner/components/statistiques/ads";
import { BarresReseaux, Comparaison, Ecart } from "@planner/components/statistiques/blocs";
import { SectionChatgpt } from "@planner/components/statistiques/chatgpt";
import { CeQuiAEteFait } from "@planner/components/statistiques/ce-qui-a-ete-fait";
import { SectionFichesGoogle } from "@planner/components/statistiques/fiches-google";
import { Graphique } from "@planner/components/statistiques/graphique";
import { SectionSite } from "@planner/components/statistiques/page-site";
import { formatNombre } from "@planner/lib/format";
import { RESEAUX } from "@planner/lib/reseaux";
import { FENETRE_INTERACTIONS_JOURS } from "@planner/lib/statistiques/calcul";
import type { SiteListe } from "@planner/lib/statistiques/sites";

import {
  chargerAdsDuMois,
  chargerSiteDuMois,
  type CompteClient,
  type EntiteDuGroupe,
  type Mesure,
  type StatsDuGroupe,
  type StatsDuMois,
} from "@/lib/portal-statistiques";

/** Rien n'est écrit quand la comparaison ne voudrait rien dire. */
function Face({ mesure }: { mesure: Mesure }) {
  return mesure.avant === null ? null : <Comparaison actuel={mesure.actuel} avant={mesure.avant} libelle="Mois d'avant" />;
}

const INTERACTIONS = `J'aime, commentaires et partages sur les contenus des ${FENETRE_INTERACTIONS_JOURS} derniers jours`;

interface Affichage {
  stats: StatsDuMois;
  mois: string;
  /** Total du groupe : le détail par entité, placé sous les totaux. */
  parEntite?: ReactNode;
}

/** Le total du groupe : les mêmes blocs que pour une entité, plus une carte par entité. */
export function StatistiquesGroupe({
  stats,
  mois,
  adresse,
}: {
  stats: StatsDuGroupe;
  mois: string;
  adresse: (marqueId: string) => string;
}) {
  return (
    <>
      <StatistiquesMarque
        stats={stats}
        mois={mois}
        parEntite={
          <CarteSection
            titre="Entité par entité"
            icone={Layers}
            teinte="navy"
            description="La part de chacune dans le total du groupe."
          >
            <ul className="flex flex-col divide-y divide-border">
              {stats.entites.map((e) => (
                <LigneEntite key={e.marque.id} entite={e} href={adresse(e.marque.id)} />
              ))}
            </ul>
          </CarteSection>
        }
      />
      {stats.fichesParEntite.map(({ marque, fiches }) => (
        <Fragment key={marque.id}>
          {stats.fichesParEntite.length > 1 && <p className="text-sm font-bold">{marque.nom}</p>}
          <SectionFichesGoogle stats={fiches} seul pourClient />
        </Fragment>
      ))}
      <SectionChatgpt clients={stats.chatgpt} avecNoms />
    </>
  );
}

function LigneEntite({ entite, href }: { entite: EntiteDuGroupe; href: string }) {
  const { marque, totaux: t } = entite;
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{marque.nom}</h3>
        <Link
          href={href}
          className="inline-flex min-h-9 items-center rounded-[10px] text-[13px] font-semibold text-info-700 underline-offset-4 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          Voir le détail
        </Link>
      </div>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Petit libelle="Abonnés" valeur={t.abonnes}>
          {t.evolutionAbonnes !== null && <Ecart valeur={t.evolutionAbonnes} suffixe="sur le mois" />}
        </Petit>
        <Petit libelle="Vues" valeur={t.vues.actuel}>
          <Face mesure={t.vues} />
        </Petit>
        <Petit libelle="Personnes touchées par jour" valeur={t.portee.actuel}>
          <Face mesure={t.portee} />
        </Petit>
        <Petit libelle="Interactions" valeur={t.interactions.actuel}>
          <Face mesure={t.interactions} />
        </Petit>
        <Petit libelle="Publications" valeur={t.publications.actuel}>
          <Face mesure={t.publications} />
        </Petit>
        <Petit libelle="Visites venues de la recherche" valeur={t.clics} />
      </dl>
    </li>
  );
}

/** « Accueil » : les quatre chiffres qui parlent, sans explication longue. Un chiffre inconnu n'est pas montré. */
export function ChiffresCles({ totaux: t, avecComptes }: { totaux: StatsDuMois["totaux"]; avecComptes: boolean }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
      {avecComptes && t.abonnes !== null && (
        <Petit libelle="Abonnés" valeur={t.abonnes}>
          {t.evolutionAbonnes !== null && <Ecart valeur={t.evolutionAbonnes} suffixe="sur le mois" />}
        </Petit>
      )}
      {t.vues.actuel !== null && (
        <Petit libelle="Vues de vos contenus" valeur={t.vues.actuel}>
          <Face mesure={t.vues} />
        </Petit>
      )}
      {avecComptes && (
        <Petit libelle="Publications parues" valeur={t.publications.actuel ?? 0}>
          <Face mesure={t.publications} />
        </Petit>
      )}
      {t.clics !== null && <Petit libelle="Visites venues de la recherche" valeur={t.clics} />}
    </dl>
  );
}

export function StatistiquesMarque({ stats, mois, parEntite }: Affichage) {
  const { comptes, totaux, series, seriesAvant, fiches, fait, sites } = stats;
  const avecVues = totaux.vues.actuel !== null;
  const avecPortee = totaux.portee.actuel !== null;
  const parReseau = [...new Set(comptes.map((c) => c.detail.compte.reseau))].map((reseau) => {
    const lignes = comptes.map((c) => c.detail.compte).filter((c) => c.reseau === reseau);
    const chiffres = lignes.filter((c) => c.abonnes !== null);
    return {
      reseau,
      comptes: lignes.length,
      abonnes: chiffres.length > 0 ? chiffres.reduce((s, c) => s + (c.abonnes ?? 0), 0) : null,
      publications: lignes.reduce((s, c) => s + c.publications, 0),
    };
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {totaux.abonnes !== null && comptes.length > 0 && (
          <TuileStat
            libelle="Abonnés"
            valeur={totaux.abonnes}
            teinte="bleu"
            icone={Users}
            detail={
              totaux.evolutionAbonnes === null ? (
                "sur l'ensemble de vos comptes"
              ) : (
                <Ecart valeur={totaux.evolutionAbonnes} suffixe="sur le mois" />
              )
            }
          />
        )}
        {avecVues && (
          <TuileStat
            libelle="Vues"
            valeur={totaux.vues.actuel}
            teinte="rouge"
            icone={Eye}
            detail={
              <>
                <span className="block">fois où vos contenus ont été vus</span>
                <Face mesure={totaux.vues} />
              </>
            }
          />
        )}
        {avecPortee && (
          <TuileStat
            libelle="Personnes touchées par jour"
            valeur={totaux.portee.actuel}
            teinte="violet"
            icone={Radio}
            detail={
              <>
                <span className="block">en moyenne, sur Facebook et Instagram</span>
                <Face mesure={totaux.portee} />
              </>
            }
          />
        )}
        {totaux.interactions.actuel !== null && (
          <TuileStat
            libelle="Interactions"
            valeur={totaux.interactions.actuel}
            teinte="coral"
            icone={Heart}
            detail={
              <>
                <span className="block">{INTERACTIONS}</span>
                <Face mesure={totaux.interactions} />
              </>
            }
          />
        )}
        {comptes.length > 0 && (
          <TuileStat
            libelle="Publications"
            valeur={totaux.publications.actuel ?? 0}
            teinte="vert"
            icone={Send}
            detail={
              <>
                <span className="block">parues sur vos comptes</span>
                <Face mesure={totaux.publications} />
              </>
            }
          />
        )}
        {totaux.clics !== null && (
          <TuileStat
            libelle="Visites venues de la recherche"
            valeur={totaux.clics}
            teinte="or"
            icone={MousePointerClick}
            detail="clics vers votre site depuis Google et Bing"
          />
        )}
      </div>

      {parEntite}

      {fait.length > 0 && (
        <div id="fait" className="scroll-mt-20">
          <CeQuiAEteFait lignes={fait} periode={mois} />
        </div>
      )}

      {comptes.length > 0 && (
        <>
          <Titre icone={ChartColumn} id="reseaux">Vos réseaux sociaux</Titre>
          {totaux.abonnes !== null && (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <CarteSection titre="Abonnés" icone={Users} teinte="bleu" description="Total de vos comptes, jour après jour">
                <Graphique mesure="Abonnés" forme="ligne" points={series.abonnes} />
              </CarteSection>
              <CarteSection titre="Par réseau" icone={ChartColumn} teinte="violet" description="Vos abonnés, réseau par réseau">
                <BarresReseaux lignes={parReseau} />
              </CarteSection>
            </div>
          )}
          <div className="grid items-start gap-5 xl:grid-cols-2">
            {avecVues && (
              <CarteSection titre="Vues" icone={Eye} teinte="rouge" description="Par jour, tous réseaux confondus">
                <Graphique mesure="Vues" forme="colonnes" points={series.vues} comparaison={seriesAvant.vues} hauteur={200} />
              </CarteSection>
            )}
            {avecPortee && (
              <CarteSection
                titre="Personnes touchées"
                icone={Radio}
                teinte="violet"
                description="Chaque jour. Une même personne peut compter plusieurs jours."
              >
                <Graphique
                  mesure="Personnes touchées"
                  forme="colonnes"
                  points={series.portee}
                  comparaison={seriesAvant.portee}
                  hauteur={200}
                />
              </CarteSection>
            )}
            <CarteSection titre="Publications parues" icone={Send} teinte="vert" description="Par jour, tous réseaux confondus">
              <Graphique
                mesure="Publications"
                forme="colonnes"
                points={series.publications}
                comparaison={seriesAvant.publications}
                hauteur={200}
              />
            </CarteSection>
          </div>

          <CarteSection
            titre="Compte par compte"
            icone={Users}
            teinte="navy"
            description="Ouvrez un compte pour voir ses courbes jour par jour."
          >
            <ul className="flex flex-col divide-y divide-border">
              {comptes.map((c) => (
                <li key={c.detail.compte.id} className="py-1 first:pt-0 last:pb-0">
                  <DetailCompte compte={c} />
                </li>
              ))}
            </ul>
          </CarteSection>
        </>
      )}

      <SectionFichesGoogle stats={fiches} seul pourClient />
      {!parEntite && <SectionChatgpt clients={stats.chatgpt} avecNoms={false} />}

      {comptes.length === 0 && !fiches && stats.chatgpt.length === 0 && !parEntite && sites.length === 0 && fait.length === 0 && (
        <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
          Pas de chiffres pour ce mois. Le suivi commence dès que vos comptes sont reliés par notre équipe.
        </p>
      )}
    </div>
  );
}

function Titre({ icone: Icone, id, children }: { icone: typeof ChartColumn; id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="flex scroll-mt-20 items-center gap-2 border-t border-border pt-5 font-display text-lg leading-tight font-extrabold">
      <Icone aria-hidden="true" className="size-5 text-info-700" />
      {children}
    </h2>
  );
}

function Petit({ libelle, valeur, children }: { libelle: string; valeur: number | null; children?: ReactNode }) {
  if (valeur === null) return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-muted-foreground">{libelle}</dt>
      <dd className="text-xs font-semibold text-muted-foreground">
        <span className="block text-xl font-extrabold text-foreground tabular-nums">{formatNombre(valeur)}</span>
        {children}
      </dd>
    </div>
  );
}

function DetailCompte({ compte: c }: { compte: CompteClient }) {
  const { compte, series, comparaison } = c.detail;
  return (
    <details className="group">
      <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 rounded-[10px] py-2 outline-none focus-visible:ring-4 focus-visible:ring-navy-100 [&::-webkit-details-marker]:hidden">
        <PastilleReseau reseau={compte.reseau} taille="md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">{compte.libelle}</span>
          <span className="block text-xs font-medium text-muted-foreground">
            {RESEAUX[compte.reseau].libelle}
            {c.entite && ` · ${c.entite}`}
          </span>
        </span>
        {compte.abonnes !== null && (
          <span className="text-right text-sm font-extrabold tabular-nums">
            {formatNombre(compte.abonnes)}
            <span className="block text-xs font-medium text-muted-foreground">abonnés</span>
          </span>
        )}
        <ChevronDown aria-hidden="true" className="size-5 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-5 pt-3 pb-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <Petit libelle="Abonnés" valeur={compte.abonnes}>
            {compte.evolutionAbonnes !== null && <Ecart valeur={compte.evolutionAbonnes} suffixe="sur le mois" />}
          </Petit>
          <Petit libelle="Vues" valeur={c.vues.actuel}>
            <Face mesure={c.vues} />
          </Petit>
          <Petit libelle="Personnes touchées par jour" valeur={c.portee.actuel}>
            <Face mesure={c.portee} />
          </Petit>
          <Petit libelle="Interactions" valeur={c.interactions.actuel}>
            <Face mesure={c.interactions} />
          </Petit>
          <Petit libelle="Publications" valeur={c.publications.actuel}>
            <Face mesure={c.publications} />
          </Petit>
        </dl>
        <div className="grid gap-5 lg:grid-cols-2">
          {compte.abonnes !== null && (
            <Courbe titre="Abonnés">
              <Graphique mesure="Abonnés" forme="ligne" points={series.abonnes} hauteur={180} />
            </Courbe>
          )}
          {c.vues.actuel !== null && (
            <Courbe titre="Vues par jour">
              <Graphique
                mesure="Vues"
                forme="colonnes"
                points={series.vues}
                comparaison={c.vues.avant === null ? undefined : comparaison?.series.vues}
                hauteur={180}
              />
            </Courbe>
          )}
          {c.portee.actuel !== null && (
            <Courbe titre="Personnes touchées par jour">
              <Graphique
                mesure="Personnes touchées"
                forme="colonnes"
                points={series.portee}
                comparaison={c.portee.avant === null ? undefined : comparaison?.series.portee}
                hauteur={180}
              />
            </Courbe>
          )}
        </div>
      </div>
    </details>
  );
}

function Courbe({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-bold">{titre}</h3>
      {children}
    </div>
  );
}

interface Lecture {
  marqueId: string;
  mois: string;
  aujourdhui: string;
  maintenant: Date;
}

/** Le site : interroge Google, donc rendu à part. */
export async function SiteDuMois({ site, marqueId, mois, aujourdhui, maintenant }: Lecture & { site: SiteListe }) {
  const detail = await chargerSiteDuMois(marqueId, site, mois, aujourdhui, maintenant).catch((erreur: unknown) => {
    console.error("[espace client : site]", erreur);
    return null;
  });
  if (!detail) return <Indisponible>Les chiffres de votre site sont momentanément indisponibles.</Indisponible>;
  return <SectionSite {...detail} pourClient />;
}

/** Google Ads : interroge Google, donc rendu à part. Rien ne s'affiche sans campagne reliée. */
export async function AdsDuMois({ marqueId, mois, aujourdhui, maintenant }: Lecture) {
  const ads = await chargerAdsDuMois(marqueId, mois, aujourdhui, maintenant).catch((erreur: unknown) => {
    console.error("[espace client : annonces]", erreur);
    return null;
  });
  return <SectionAds ads={ads} seul pourClient />;
}

function Indisponible({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-[12px] border border-border p-4 text-sm text-muted-foreground">
      {children}
    </p>
  );
}

/** Téléphone : la page est longue, chaque partie s'atteint d'un doigt. */
export function AllerA({ stats, groupe }: { stats: StatsDuMois; groupe: StatsDuGroupe | null }) {
  const parties = [
    ...(stats.fait.length > 0 ? [{ ancre: "fait", nom: "Ce qui a été fait" }] : []),
    ...(stats.comptes.length > 0 ? [{ ancre: "reseaux", nom: "Réseaux sociaux" }] : []),
    ...(stats.fiches || (groupe?.fichesParEntite.length ?? 0) > 0 ? [{ ancre: "fiches-google", nom: "Fiche Google" }] : []),
    ...(stats.chatgpt.length > 0 ? [{ ancre: "chatgpt", nom: "ChatGPT" }] : []),
    ...stats.sites.map((s) => ({ ancre: `site-${s.id}`, nom: stats.sites.length > 1 ? `Site ${s.marque.nom}` : "Site internet" })),
  ];
  if (parties.length < 2) return null;
  return (
    <nav aria-label="Aller à" className="flex flex-wrap items-center gap-x-4 text-sm md:hidden">
      <span className="text-muted-foreground">Aller à :</span>
      {parties.map((p) => (
        <a key={p.ancre} href={`#${p.ancre}`} className="inline-flex min-h-11 items-center font-semibold text-info-700 underline underline-offset-4">
          {p.nom}
        </a>
      ))}
    </nav>
  );
}

export function EnLecture({ children }: { children: ReactNode }) {
  return (
    <p aria-busy="true" className="border-t border-border pt-5 text-sm text-muted-foreground">
      {children}
    </p>
  );
}
