/**
 * Détail d'un site dans « Statistiques » (contrat, sections 23 et 29) : ses
 * chiffres de recherche Google (Search Console), ses mots-clés, ses pages, et
 * les articles que le Planner y a mis en ligne. `SectionSite` est un bloc
 * intégrable, replié directement dans l'écran « Statistiques » (plus d'écran à
 * part). Composant serveur.
 */
import { ExternalLink, Eye, Globe, Info, KeyRound, Link2, ListOrdered, MousePointerClick, Percent, Search, Send } from "lucide-react";
import Link from "next/link";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { Comparaison } from "@planner/components/statistiques/blocs";
import { Graphique } from "@planner/components/statistiques/graphique";
import { ComparaisonDecimale, EtiquetteRecherche, TableauClassement } from "@planner/components/statistiques/recherche";
import { buttonVariants } from "@planner/components/ui/button";
import { formatDateHeure, formatNombre, pluriel } from "@planner/lib/format";
import { formatPosition, formatTaux, tauxDeClic } from "@planner/lib/recherche/calcul";
import { pasPour, regrouper } from "@planner/lib/statistiques/calcul";
import { libelleDates, libelleDuree } from "@planner/lib/statistiques/criteres";
import type { DetailSite } from "@planner/lib/statistiques/sites";
import { tronquer } from "@planner/lib/texte";
import { cn } from "@planner/lib/utils";

const PAR_PAS = { jour: "Par jour", semaine: "Par semaine", mois: "Par mois" } as const;

function titreArticle(apercu: string): string {
  return apercu ? tronquer(apercu, 110) : "Article sans titre";
}

/**
 * Le détail Search Console d'un site, replié dans l'écran « Statistiques ».
 * Porte son propre titre (nom du site, client, état) et une ancre `site-<id>`
 * pour qu'un lien puisse y mener directement.
 */
export function SectionSite({
  compte,
  periode,
  recherche,
  articles,
  bing,
  pourClient = false,
}: DetailSite & {
  /** Vu par le client : aucun lien vers l'interface de l'agence, aucun message technique. */
  pourClient?: boolean;
}) {
  const { totaux, series, comparaison } = recherche;
  const avant = comparaison?.totaux ?? null;
  const duree = libelleDuree(periode);
  const avantLibelle = pourClient ? "Mois d'avant" : undefined;
  const pas = pasPour(periode.nombre);
  const fiche = `/planner/clients/${compte.marque.id}?onglet=canaux`;
  const relie = recherche.etat === "RELIE";
  const tauxBing = bing ? tauxDeClic(bing.clics, bing.impressions) : null;

  return (
    <section id={`site-${compte.id}`} aria-label={`${compte.libelle} - ${compte.marque.nom}`} className="flex scroll-mt-5 flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-5">
        <h2 className="flex items-center gap-2 font-display text-lg leading-tight font-extrabold text-foreground">
          <Globe aria-hidden="true" className="size-5 text-info-700" />
          {compte.libelle}
        </h2>
        <span className="text-sm font-semibold text-muted-foreground">
          Site web
          {pourClient && compte.marque.nom !== compte.libelle && ` · ${compte.marque.nom}`}
          {!pourClient && (
            <>
              {" · "}
              <Link href={`/planner/clients/${compte.marque.id}`} className="font-bold text-foreground hover:underline">
                {compte.marque.nom}
              </Link>
            </>
          )}
        </span>
        {!pourClient && <EtiquetteRecherche etat={recherche.etat} enPanne={recherche.erreur !== null} />}
      </div>

      {pourClient && recherche.etat !== "NON_RELIE" && (!relie || recherche.erreur) && (
        <Encart teinte="or" titre="Les chiffres de la recherche Google ne sont pas disponibles pour l'instant">
          <p>Ils reviendront ici dès que possible. Vos autres statistiques ne sont pas touchées.</p>
        </Encart>
      )}

      {!relie && !pourClient && (
        <EtatVide
          icone={Search}
          teinte={recherche.etat === "A_REFAIRE" ? "or" : "bleu"}
          titre={recherche.etat === "A_REFAIRE" ? "L'accord Google de ce site est à redonner" : "Ce site n'est pas encore relié à Search Console"}
          description={
            recherche.etat === "A_REFAIRE"
              ? "Google n'accepte plus l'accord donné pour ce site (retiré dans le compte Google, ou expiré). Ouvre la fiche du client et clique sur « Relier de nouveau » : les chiffres reviennent aussitôt."
              : "Une fois relié, tu vois ici les clics venus de la recherche Google, le nombre d'apparitions du site, sa position moyenne, les mots-clés tapés et les pages qui ressortent. Cela se fait depuis la fiche du client, en un accord Google (lecture seule)."
          }
          action={
            <Link href={fiche} className={cn(buttonVariants({ size: "sm" }))}>
              Ouvrir la fiche du client
            </Link>
          }
        />
      )}

      {relie && recherche.erreur && !pourClient && (
        <Encart teinte="or" titre="Les chiffres n'ont pas pu être lus chez Google">
          <p>{recherche.erreur}</p>
        </Encart>
      )}

      {relie && totaux && series && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <TuileStat
              libelle="Clics"
              valeur={totaux.clics}
              teinte="bleu"
              icone={MousePointerClick}
              detail={
                <>
                  <span className="block">{`depuis la recherche Google, ${duree}`}</span>
                  {avant && <Comparaison actuel={totaux.clics} avant={avant.clics} libelle={avantLibelle} />}
                </>
              }
            />
            <TuileStat
              libelle="Impressions"
              valeur={totaux.impressions}
              teinte="violet"
              icone={Eye}
              detail={
                <>
                  <span className="block">fois où le site est apparu dans Google</span>
                  {avant && <Comparaison actuel={totaux.impressions} avant={avant.impressions} libelle={avantLibelle} />}
                </>
              }
            />
            <TuileStat
              libelle="Taux de clic"
              valeur={formatTaux(totaux.tauxDeClic)}
              teinte="vert"
              icone={Percent}
              detail={
                <>
                  <span className="block">clics pour 100 apparitions</span>
                  {avant && (
                    <ComparaisonDecimale actuel={totaux.tauxDeClic} avant={avant.tauxDeClic} ecrire={formatTaux} unite="point" libelle={avantLibelle} />
                  )}
                </>
              }
            />
            <TuileStat
              libelle="Position moyenne"
              valeur={formatPosition(totaux.position)}
              teinte="or"
              icone={ListOrdered}
              detail={
                <>
                  <span className="block">dans les résultats (1 = tout en haut)</span>
                  {avant && <ComparaisonDecimale actuel={totaux.position} avant={avant.position} ecrire={formatPosition} mieuxSiBas libelle={avantLibelle} />}
                </>
              }
            />
          </div>

          {bing && (
            <Encart icone={Search} teinte="turquoise" titre="Avec Bing, en additionnant les deux moteurs">
              <p>
                {`Sur la période, le site reçoit au total ${pluriel(totaux.clics + bing.clics, "clic")} et ${formatNombre(totaux.impressions + bing.impressions)} impressions en comptant Google et Bing ensemble : `}
                {`${formatNombre(totaux.clics)} clics et ${formatNombre(totaux.impressions)} impressions par Google, ${formatNombre(bing.clics)} clics et ${formatNombre(bing.impressions)} impressions par Bing. Le détail Bing est juste en dessous.`}
              </p>
            </Encart>
          )}

          {totaux.jours === 0 ? (
            <Encart icone={Info}>
              <p>
                Google ne rend aucun chiffre pour cette période : soit le site n&apos;est pas encore apparu dans la recherche,
                soit la période est trop récente (les chiffres d&apos;un jour arrivent deux à trois jours plus tard).
              </p>
            </Encart>
          ) : (
            recherche.dernierJour &&
            recherche.dernierJour < periode.fin && (
              <p className="-mt-2 text-[13px] font-medium text-muted-foreground">
                {`Google a fini de compter jusqu'au ${libelleDates({ debut: recherche.dernierJour, fin: recherche.dernierJour, nombre: 1 }).replace(/^le /, "")} : les chiffres d'un jour arrivent deux à trois jours plus tard.`}
              </p>
            )
          )}

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <CarteSection titre="Clics" icone={MousePointerClick} teinte="bleu" description={`${PAR_PAS[pas]}, depuis la recherche Google`}>
              <Graphique
                mesure="Clics"
                forme="colonnes"
                pas={pas}
                points={regrouper(series.clics, pas, "somme")}
                comparaison={comparaison ? regrouper(comparaison.series.clics, pas, "somme") : undefined}
                hauteur={200}
              />
            </CarteSection>
            <CarteSection titre="Impressions" icone={Eye} teinte="violet" description={`${PAR_PAS[pas]}, apparitions dans Google`}>
              <Graphique
                mesure="Impressions"
                forme="colonnes"
                pas={pas}
                points={regrouper(series.impressions, pas, "somme")}
                comparaison={comparaison ? regrouper(comparaison.series.impressions, pas, "somme") : undefined}
                hauteur={200}
              />
            </CarteSection>
          </div>

          <div className="grid items-start gap-5 xl:grid-cols-2">
            <CarteSection
              titre="Mots-clés"
              icone={KeyRound}
              teinte="navy"
              description={`Ce que les gens ont tapé dans Google avant de voir le site, ${duree}`}
            >
              {recherche.requetes.length === 0 ? (
                <p className="text-[13px] font-medium text-muted-foreground">
                  Aucun mot-clé pour cette période. Google garde pour lui les recherches trop rares.
                </p>
              ) : (
                <TableauClassement lignes={recherche.requetes} entete="Mot-clé" pourClient={pourClient} />
              )}
            </CarteSection>
            <CarteSection titre="Pages" icone={Link2} teinte="navy" description={`Les pages du site qui ressortent le plus, ${duree}`}>
              {recherche.pages.length === 0 ? (
                <p className="text-[13px] font-medium text-muted-foreground">Aucune page pour cette période.</p>
              ) : (
                <TableauClassement lignes={recherche.pages} entete="Page" pages pourClient={pourClient} />
              )}
            </CarteSection>
          </div>
        </>
      )}

      {bing && (
        <div className="flex flex-col gap-5">
          <CarteSection
            titre="Recherche Bing"
            icone={Search}
            teinte="turquoise"
            description={`En plus de Google : les passages du site dans la recherche Bing (qui alimente aussi Copilot), ${duree}. Dernière lecture le ${formatDateHeure(new Date(bing.majLe))}.`}
          >
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
              <TuileStat
                libelle="Clics"
                valeur={bing.clics}
                teinte="bleu"
                icone={MousePointerClick}
                detail={<span className="block">depuis la recherche Bing</span>}
              />
              <TuileStat
                libelle="Impressions"
                valeur={bing.impressions}
                teinte="violet"
                icone={Eye}
                detail={<span className="block">fois où le site est apparu dans Bing</span>}
              />
              <TuileStat
                libelle="Taux de clic"
                valeur={formatTaux(tauxBing)}
                teinte="vert"
                icone={Percent}
                detail={<span className="block">clics pour 100 apparitions</span>}
              />
            </div>
            {bing.joursComptes === 0 && (
              <p className="mt-4 text-[13px] font-medium text-muted-foreground">
                Bing n&apos;a pas de chiffres pour cette période : soit le site vient d&apos;être ajouté, soit la période est trop récente.
              </p>
            )}
          </CarteSection>
          {bing.mots.length > 0 && (
            <CarteSection
              titre="Mots-clés Bing"
              icone={KeyRound}
              teinte="navy"
              description="Ce que les gens ont tapé dans Bing avant de voir le site, sur les derniers mois"
            >
              <TableauClassement lignes={bing.mots} entete="Mot-clé" pourClient={pourClient} />
            </CarteSection>
          )}
        </div>
      )}

      {(!pourClient || articles.length > 0) && (
        <CarteSection
          titre={pourClient ? "Vos articles mis en ligne" : "Articles mis en ligne par le Planner"}
          icone={Send}
          teinte="vert"
          description={
            relie
              ? `Les derniers articles, avec leurs chiffres de recherche ${duree}`
              : `${pluriel(compte.publications, "article")} ${duree}`
          }
        >
          {articles.length === 0 ? (
            <p className="text-[13px] font-medium text-muted-foreground">Aucun article mis en ligne sur ce site pour l&apos;instant.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {articles.map((article) => (
                <li key={article.publicationId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                  {pourClient ? (
                    <span className="line-clamp-1 min-w-0 flex-1 text-[13px] font-bold text-foreground">{titreArticle(article.apercu)}</span>
                  ) : (
                    <Link href={`/planner/publications/${article.publicationId}`} className="min-w-0 flex-1 text-[13px] font-bold text-foreground hover:underline">
                      <span className="line-clamp-1">{titreArticle(article.apercu)}</span>
                    </Link>
                  )}
                  <span className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground">
                    {relie && article.urlPublique && (
                      <span className="tabular-nums">
                        {article.chiffres
                          ? `${pluriel(article.chiffres.clics, "clic")} · ${formatNombre(article.chiffres.impressions)} impressions · position ${formatPosition(article.chiffres.position)}`
                          : "pas encore vu dans Google"}
                      </span>
                    )}
                    {formatDateHeure(article.publieLe)}
                    {article.urlPublique && (
                      <a
                        href={article.urlPublique}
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
      )}
    </section>
  );
}

/** La place d'un site pendant que Google répond : même titre, même ancre que le bloc qui la remplace. */
export function SiteEnLecture({ site }: { site: { id: string; libelle: string; marque: { nom: string } } }) {
  return (
    <section id={`site-${site.id}`} aria-busy="true" className="flex scroll-mt-5 flex-col gap-3 border-t border-border pt-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 font-display text-lg leading-tight font-extrabold text-foreground">
          <Globe aria-hidden="true" className="size-5 text-info-700" />
          {site.libelle}
        </h2>
        <span className="text-sm font-semibold text-muted-foreground">{`Site web · ${site.marque.nom}`}</span>
      </div>
      <p className="text-[13px] font-medium text-muted-foreground">Lecture des chiffres chez Google…</p>
    </section>
  );
}

/** L'explication des chiffres Search Console, montrée une seule fois sous les sites. */
export function ExplicationRecherche() {
  return (
    <Encart icone={Info} titre="Ce que disent ces chiffres, et ce qu'ils ne disent pas">
      <p>
        Ils viennent de Google Search Console, lus chez Google à l&apos;ouverture de cette page. Un clic est un clic sur un
        résultat de la recherche Google qui mène au site. Les visites venues d&apos;ailleurs (réseaux sociaux, liens directs,
        e-mails, autres moteurs, annonces Google Ads) n&apos;y sont pas : le total des visites d&apos;un site se lit dans un outil de mesure
        d&apos;audience comme Google Analytics, que le Planner ne lit pas encore.
      </p>
      <p>
        Les chiffres d&apos;un jour arrivent deux à trois jours plus tard, et Google compte ses jours à l&apos;heure de la
        Californie. La somme des mots-clés est plus petite que le total : Google ne montre pas les recherches trop rares.
      </p>
      <p>
        Quand un bloc « Recherche Bing » apparaît, ses chiffres viennent de Bing Webmaster Tools (Bing alimente aussi Copilot
        et une partie de ChatGPT) et s&apos;ajoutent à ceux de Google : un même visiteur n&apos;est pas compté deux fois, ce
        sont deux moteurs différents. Les mots-clés Bing portent sur les derniers mois gardés, pas sur la seule période.
      </p>
    </Encart>
  );
}
