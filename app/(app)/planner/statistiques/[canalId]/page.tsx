import { AppWindow, ChartColumn, ExternalLink, Eye, GitCompareArrows, Heart, Images, Pencil, Radio, Send, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { LienRetour } from "@planner/components/commun/lien-retour";
import { PageShell } from "@planner/components/commun/page-shell";
import { iconeReseau } from "@planner/components/commun/pastille-reseau";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { Comparaison, Ecart, EtiquetteMode } from "@planner/components/statistiques/blocs";
import { FiltresPeriode, SaisieAbonnes } from "@planner/components/statistiques/commandes";
import { Graphique } from "@planner/components/statistiques/graphique";
import { ErreurAcces } from "@planner/lib/erreurs";
import { formatDateHeure, pluriel } from "@planner/lib/format";
import { RESEAUX } from "@planner/lib/reseaux";
import { cleDuJour, couverturePartielle, FENETRE_INTERACTIONS_JOURS, pasPour, regrouper } from "@planner/lib/statistiques/calcul";
import { adresseStats, libelleDates, libelleDuree, lireCriteresStats } from "@planner/lib/statistiques/criteres";
import { chargerStatistiquesCompte, type StatistiquesCompte } from "@planner/lib/statistiques/lecture";
import { detailPublications } from "@planner/lib/statistiques/textes";
import { exigerEquipe } from "@planner/lib/session";
import { tronquer } from "@planner/lib/texte";

export const metadata: Metadata = { title: "Statistiques du compte" };

const PAR_PAS = { jour: "Par jour", semaine: "Par semaine", mois: "Par mois" } as const;

/** Détail d'un compte (contrat, section 19) : ses chiffres, ses courbes, ses dernières publications. */
export default async function PageStatistiquesCompte({
  params,
  searchParams,
}: {
  params: Promise<{ canalId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const acteur = await exigerEquipe();
  const { canalId } = await params;
  const criteres = { ...lireCriteresStats(await searchParams), marqueId: null, reseau: null };
  const maintenant = new Date();

  let stats: StatistiquesCompte;
  try {
    stats = await chargerStatistiquesCompte(acteur, canalId, criteres, maintenant);
  } catch (erreur) {
    if (erreur instanceof ErreurAcces) notFound();
    throw erreur;
  }
  const { compte, periode, comparaison } = stats;
  const aujourdhui = cleDuJour(maintenant);

  // Le détail d'un site est désormais replié dans l'écran « Statistiques » (section 29) : plus d'écran à part, on y renvoie.
  if (compte.reseau === "SITE_WEB") {
    redirect(`${adresseStats(criteres)}#site-${compte.id}`);
  }

  const avant = comparaison?.compte ?? null;
  const duree = libelleDuree(periode);
  const pas = pasPour(periode.nombre);
  const avecVues = compte.vues !== null;
  const avecPortee = compte.portee !== null;
  const graphiques = 1 + Number(avecVues) + Number(avecPortee);

  return (
    <PageShell largeur="large">
      <EntetePage
        filAriane={<LienRetour href={adresseStats(criteres)}>Statistiques</LienRetour>}
        titre={compte.libelle}
        icone={iconeReseau(compte.reseau)}
        teinte="bleu"
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {RESEAUX[compte.reseau].libelle} ·{" "}
            <Link href={`/planner/clients/${compte.marque.id}`} className="font-bold text-foreground hover:underline">
              {compte.marque.nom}
            </Link>
            <EtiquetteMode compte={compte} />
          </span>
        }
      />

      <div className="flex flex-col gap-5">
        <FiltresPeriode criteres={criteres} periode={periode} aujourdhui={aujourdhui} base={`/planner/statistiques/${compte.id}`} />

        {comparaison && (
          <p className="-mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-muted-foreground">
            <GitCompareArrows aria-hidden="true" className="size-4 shrink-0" />
            <span>
              {`Période regardée : ${libelleDates(periode)} (${pluriel(periode.nombre, "jour")}). Comparée à la période ${libelleDates(comparaison.periode)} (${pluriel(comparaison.periode.nombre, "jour")}).`}
            </span>
          </p>
        )}

        <div className={avecPortee ? "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5" : "grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"}>
          <TuileStat
            libelle="Abonnés"
            valeur={compte.abonnes ?? "—"}
            teinte="bleu"
            icone={Users}
            detail={
              <>
                {compte.abonnes === null ? (
                  "pas encore de chiffre"
                ) : compte.evolutionAbonnes === null ? (
                  "l'évolution arrive au 2e relevé"
                ) : (
                  <Ecart valeur={compte.evolutionAbonnes} suffixe={duree} />
                )}
                {avant && <Comparaison actuel={compte.abonnes} avant={avant.abonnes} />}
              </>
            }
          />
          {avecVues || compte.reseau === "YOUTUBE" ? (
            <TuileStat
              libelle="Vues"
              valeur={compte.vues ?? "—"}
              teinte="rouge"
              icone={Eye}
              detail={
                <>
                  <span className="block">{compte.vues === null ? "pas encore de chiffre" : duree}</span>
                  {avant && comparaison && (
                    <Comparaison actuel={compte.vues} avant={avant.vues} note={couverturePartielle(comparaison.series.vues) ?? undefined} />
                  )}
                </>
              }
            />
          ) : (
            <TuileStat
              libelle="Contenus en ligne"
              valeur={stats.contenus ?? "—"}
              teinte="violet"
              icone={Images}
              detail="sur le compte"
            />
          )}
          {avecPortee && (
            <TuileStat
              libelle="Portée par jour"
              valeur={compte.portee ?? "—"}
              teinte="violet"
              icone={Radio}
              detail={
                <>
                  <span className="block">comptes touchés, en moyenne</span>
                  {avant && comparaison && (
                    <Comparaison actuel={compte.portee} avant={avant.portee} note={couverturePartielle(comparaison.series.portee) ?? undefined} />
                  )}
                </>
              }
            />
          )}
          <TuileStat
            libelle="Interactions"
            valeur={compte.interactions ?? "—"}
            teinte="coral"
            icone={Heart}
            detail={
              <>
                <span className="block">
                  {periode.fin === aujourdhui
                    ? `sur les contenus des ${FENETRE_INTERACTIONS_JOURS} derniers jours`
                    : `sur les contenus des ${FENETRE_INTERACTIONS_JOURS} jours avant la fin de la période`}
                </span>
                {avant && <Comparaison actuel={compte.interactions} avant={avant.interactions} />}
              </>
            }
          />
          <TuileStat
            libelle="Publications"
            valeur={compte.publications}
            teinte="vert"
            icone={Send}
            detail={
              <>
                <span className="block">{detailPublications([compte], periode.debut, duree)}</span>
                {avant && comparaison && (
                  <Comparaison
                    actuel={compte.publications}
                    avant={
                      compte.publicationsDepuis === null || compte.publicationsDepuis <= comparaison.periode.debut
                        ? avant.publications
                        : null
                    }
                  />
                )}
              </>
            }
          />
        </div>

        {compte.mode === "FENETRE" && (
          <Encart
            icone={AppWindow}
            teinte={stats.lecture?.etat === "controle" || stats.lecture?.etat === "echec" ? "or" : "bleu"}
            titre="Abonnés lus dans la fenêtre connectée"
          >
            <p>
              Une fois par jour, quand le poste des fenêtres tourne, il ouvre la page du compte dans sa fenêtre, lit le nombre
              d&apos;abonnés et referme. Il ne clique sur rien.
            </p>
            {stats.lecture === null ? (
              <p>Aucune lecture pour l&apos;instant : la première part au prochain relevé.</p>
            ) : stats.lecture.etat === "attente" ? (
              <p>{`Une lecture attend le poste depuis le ${formatDateHeure(stats.lecture.le)}.`}</p>
            ) : stats.lecture.etat === "lue" ? (
              <p>{`Dernière lecture réussie : ${formatDateHeure(stats.lecture.le)}.`}</p>
            ) : (
              <p className="font-bold">
                {`Dernier essai, le ${formatDateHeure(stats.lecture.le)} : ${stats.lecture.message ?? "le chiffre n'a pas pu être lu."}`}
              </p>
            )}
          </Encart>
        )}

        {compte.mode !== "AUTOMATIQUE" && compte.mode !== "RAPPORT" && (
          <CarteSection
            titre="Saisir le chiffre du jour"
            icone={Pencil}
            teinte="or"
            description={
              compte.mode === "FENETRE"
                ? "Si la fenêtre n'a pas pu lire le chiffre, tu peux le noter ici : chaque saisie ajoute un point à la courbe."
                : "Lis le nombre d'abonnés sur le compte et note-le ici : chaque saisie ajoute un point à la courbe."
            }
          >
            <SaisieAbonnes canalId={compte.id} actuel={compte.abonnes} />
            {compte.mode === "A_RELIER" && (
              <Encart className="mt-4" teinte="bleu">
                Relié par la connexion officielle ({compte.reseau === "YOUTUBE" ? "Google" : "Meta"}), ce compte serait
                relevé tout seul chaque nuit : fiche du client, bouton « Synchroniser ».
              </Encart>
            )}
          </CarteSection>
        )}

        <CarteSection titre="Abonnés" icone={Users} teinte="bleu" description="Jour après jour">
          {compte.abonnes === null ? (
            <EtatVide
              icone={ChartColumn}
              titre="Pas encore de chiffre"
              description={
                compte.mode === "AUTOMATIQUE"
                  ? "Le premier relevé arrive cette nuit, ou tout de suite avec « Relever maintenant » sur l'écran Statistiques."
                  : compte.mode === "FENETRE"
                    ? "La première lecture dans la fenêtre part au prochain relevé (cette nuit, ou « Relever maintenant » sur l'écran Statistiques)."
                    : "Saisis le nombre d'abonnés ci-dessus pour poser le premier point."
              }
            />
          ) : (
            <>
              <Graphique mesure="Abonnés" forme="ligne" points={stats.series.abonnes} comparaison={comparaison?.series.abonnes} />
              {stats.joursReleves < 2 && (
                <p className="mt-2 text-[13px] font-medium text-muted-foreground">
                  La courbe se dessine à partir du deuxième relevé.
                </p>
              )}
            </>
          )}
        </CarteSection>

        <div className={graphiques > 1 ? "grid items-start gap-5 lg:grid-cols-2" : "grid gap-5"}>
          {avecVues && (
            <CarteSection titre="Vues" icone={Eye} teinte="rouge" description={PAR_PAS[pas]}>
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
          {avecPortee && (
            <CarteSection
              titre="Portée"
              icone={Radio}
              teinte="violet"
              description={
                pas === "jour"
                  ? "Comptes touchés chaque jour (ne s'additionne pas)"
                  : `Comptes touchés par jour, en moyenne ${PAR_PAS[pas].toLowerCase()} (ne s'additionne pas)`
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
          <CarteSection titre="Publications parues" icone={Send} teinte="vert" description={compte.publicationsDepuis ? PAR_PAS[pas] : `${PAR_PAS[pas]}, par le Planner`}>
            <Graphique
              mesure="Publications"
              forme="colonnes"
              pas={pas}
              points={regrouper(stats.series.publications, pas, "somme")}
              comparaison={comparaison ? regrouper(comparaison.series.publications, pas, "somme") : undefined}
              hauteur={200}
            />
          </CarteSection>
        </div>

        <CarteSection titre="Dernières publications" icone={Send} teinte="navy" description="Mises en ligne sur ce compte par le Planner">
          {stats.dernieresPublications.length === 0 ? (
            <p className="text-[13px] font-medium text-muted-foreground">Aucune publication mise en ligne sur ce compte pour l&apos;instant.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {stats.dernieresPublications.map((p) => (
                <li key={`${p.publicationId}-${p.publieLe.toISOString()}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                  <Link href={`/planner/publications/${p.publicationId}`} className="min-w-0 flex-1 text-[13px] font-bold text-foreground hover:underline">
                    <span className="line-clamp-1">{p.apercu ? tronquer(p.apercu, 110) : "Publication sans texte"}</span>
                  </Link>
                  <span className="flex shrink-0 items-center gap-3 text-xs font-medium text-muted-foreground">
                    {formatDateHeure(p.publieLe)}
                    {p.urlPublique && (
                      <a
                        href={p.urlPublique}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-info-700 hover:underline"
                      >
                        Voir en ligne
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                      </a>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CarteSection>
      </div>
    </PageShell>
  );
}
