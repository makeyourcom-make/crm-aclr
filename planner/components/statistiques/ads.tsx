/**
 * Google Ads dans « Statistiques » (contrat, section 32) : le bloc de la
 * campagne (clics, impressions, taux de clic, conversions, clics par jour,
 * annonce la plus cliquée, recherches tapées) et la ligne « Google Ads » de la
 * tuile des clics. Les clics payants sont montrés à côté des clics du site,
 * jamais additionnés. Utilisable côté serveur.
 */
import { Eye, Info, KeyRound, Megaphone, MousePointerClick, Percent, Target, Trophy } from "lucide-react";
import Link from "next/link";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { Comparaison } from "@planner/components/statistiques/blocs";
import { Graphique } from "@planner/components/statistiques/graphique";
import { ComparaisonDecimale } from "@planner/components/statistiques/recherche";
import { formatNombre, pluriel } from "@planner/lib/format";
import type { RechercheAds } from "@planner/lib/google-ads/api";
import type { ClientAds, StatistiquesAds } from "@planner/lib/google-ads/lecture";
import { formatTaux, tauxDeClic } from "@planner/lib/recherche/calcul";
import { pasPour, regrouper } from "@planner/lib/statistiques/calcul";
import { libelleDuree, type Periode } from "@planner/lib/statistiques/criteres";

const PAR_PAS = { jour: "Par jour", semaine: "Par semaine", mois: "Par mois" } as const;

/** « 12 », « 12,5 » : une conversion peut être partagée entre plusieurs annonces. */
function formatConversions(valeur: number | null): string {
  if (valeur === null) return "-";
  const arrondi = Math.round(valeur * 10) / 10;
  return Number.isInteger(arrondi) ? formatNombre(arrondi) : `${formatNombre(Math.trunc(arrondi))},${Math.round((arrondi % 1) * 10)}`;
}

/**
 * Les clics de la campagne, à poser dans la tuile « Clics du site » : un second
 * chiffre, séparé par un trait, qui mène au bloc Google Ads quand il est dans la page.
 */
export function LigneClicsAds({ ads, ancre = true }: { ads: StatistiquesAds | null; ancre?: boolean }) {
  if (!ads || ads.clics === null) return null;
  const texte = (
    <>
      <Megaphone aria-hidden="true" className="size-3.5 shrink-0 self-center" />
      <span>Google Ads :</span>
      <strong className="text-base font-extrabold text-foreground tabular-nums">{formatNombre(ads.clics)}</strong>
      <span>{ads.clics > 1 ? "clics, comptés à part" : "clic, compté à part"}</span>
    </>
  );
  const classes = "mt-2 flex flex-wrap items-baseline gap-x-1.5 border-t border-border pt-2";
  return (
    <>
      {ancre ? (
        <a href="#campagnes-google" className={`${classes} hover:underline`}>
          {texte}
        </a>
      ) : (
        <span className={classes}>{texte}</span>
      )}
      {ads.clicsAvant !== null && <Comparaison actuel={ads.clics} avant={ads.clicsAvant} />}
    </>
  );
}

function Recherches({ lignes }: { lignes: readonly RechercheAds[] }) {
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[480px] text-left text-[13px]">
        <thead className="text-xs font-bold text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="py-2.5 pr-3 pl-5 sm:pl-6">
              Recherche
            </th>
            <th scope="col" className="px-3 py-2.5 text-right">
              Clics
            </th>
            <th scope="col" className="px-3 py-2.5 text-right">
              Impressions
            </th>
            <th scope="col" className="py-2.5 pr-5 pl-3 text-right sm:pr-6">
              Conversions
            </th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((ligne) => (
            <tr key={ligne.terme} className="border-b border-border last:border-b-0">
              <th scope="row" className="max-w-[260px] py-2 pr-3 pl-5 font-bold break-words text-foreground sm:pl-6">
                {ligne.terme}
              </th>
              <td className="px-3 py-2 text-right font-extrabold text-foreground tabular-nums">{formatNombre(ligne.clics)}</td>
              <td className="px-3 py-2 text-right font-semibold text-foreground tabular-nums">{formatNombre(ligne.impressions)}</td>
              <td className="py-2 pr-5 pl-3 text-right font-semibold text-foreground tabular-nums sm:pr-6">
                {formatConversions(ligne.conversions)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChiffresClient({ client, periode, pourClient }: { client: ClientAds; periode: Periode; pourClient: boolean }) {
  const { totaux, avant, detail } = client;
  if (!totaux) {
    return (
      <Encart teinte="or" titre="Les chiffres Google Ads ne sont pas disponibles pour l'instant">
        <p>{pourClient ? "Ils reviendront ici dès que possible. Vos autres statistiques ne sont pas touchées." : client.erreur}</p>
      </Encart>
    );
  }
  const duree = libelleDuree(periode);
  const pas = pasPour(periode.nombre);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <TuileStat
          libelle="Clics"
          valeur={totaux.clics}
          teinte="bleu"
          icone={MousePointerClick}
          detail={
            <>
              <span className="block">{`sur les annonces, ${duree}`}</span>
              {avant && <Comparaison actuel={totaux.clics} avant={avant.clics} />}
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
              <span className="block">fois où une annonce s&apos;est affichée</span>
              {avant && <Comparaison actuel={totaux.impressions} avant={avant.impressions} />}
            </>
          }
        />
        <TuileStat
          libelle="Taux de clic (CTR)"
          valeur={formatTaux(totaux.tauxDeClic)}
          teinte="vert"
          icone={Percent}
          detail={
            <>
              <span className="block">clics pour 100 affichages</span>
              {avant && <ComparaisonDecimale actuel={totaux.tauxDeClic} avant={avant.tauxDeClic} ecrire={formatTaux} unite="point" />}
            </>
          }
        />
        <TuileStat
          libelle="Conversions"
          valeur={formatConversions(totaux.conversions)}
          teinte="or"
          icone={Target}
          detail={
            <>
              <span className="block">appels, formulaires ou achats suivis dans Google Ads</span>
              {avant && <ComparaisonDecimale actuel={totaux.conversions} avant={avant.conversions} ecrire={formatConversions} />}
            </>
          }
        />
      </div>

      {detail && totaux.impressions === 0 && (
        <p className="text-[13px] font-medium text-muted-foreground">Aucune annonce ne s&apos;est affichée pendant cette période.</p>
      )}

      {detail && totaux.impressions > 0 && (
        <>
          <CarteSection titre="Clics sur les annonces" icone={MousePointerClick} teinte="bleu" description={PAR_PAS[pas]}>
            <Graphique
              mesure="Clics"
              forme="colonnes"
              pas={pas}
              points={regrouper(detail.clics, pas, "somme")}
              comparaison={detail.clicsAvant ? regrouper(detail.clicsAvant, pas, "somme") : undefined}
              hauteur={200}
            />
          </CarteSection>

          <div className="grid items-start gap-5 xl:grid-cols-2">
            <CarteSection titre="L'annonce qui marche le mieux" icone={Trophy} teinte="or" description={`Celle qui a reçu le plus de clics, ${duree}`}>
              {detail.annonce ? (
                <div className="flex flex-col gap-3">
                  <div className="rounded-[14px] border border-border p-4">
                    <p className="text-base leading-snug font-bold break-words text-info-700">{detail.annonce.titre}</p>
                    {detail.annonce.description && (
                      <p className="mt-1 text-[13px] font-medium break-words text-muted-foreground">{detail.annonce.description}</p>
                    )}
                  </div>
                  <p className="text-[13px] font-semibold text-muted-foreground tabular-nums">
                    {`${pluriel(detail.annonce.clics, "clic")} · ${formatNombre(detail.annonce.impressions)} impressions · taux de clic ${formatTaux(tauxDeClic(detail.annonce.clics, detail.annonce.impressions))}`}
                    {detail.annonce.campagne && ` · campagne « ${detail.annonce.campagne} »`}
                  </p>
                </div>
              ) : (
                <p className="text-[13px] font-medium text-muted-foreground">
                  {detail.annonceIllisible
                    ? "Google n'a pas rendu cette information pour l'instant."
                    : "Pas d'annonce à distinguer sur cette période. Dans une campagne Performance Max, Google compose lui-même les annonces et ne les classe pas ainsi."}
                </p>
              )}
            </CarteSection>
            <CarteSection titre="Top 5 des recherches" icone={KeyRound} teinte="navy" description={`Ce que les gens ont tapé avant de voir une annonce, ${duree}`}>
              {detail.recherches.length > 0 ? (
                <Recherches lignes={detail.recherches} />
              ) : (
                <p className="text-[13px] font-medium text-muted-foreground">
                  {detail.recherchesIllisibles
                    ? "Google n'a pas rendu cette information pour l'instant."
                    : "Aucune recherche à montrer pour cette période. Google garde pour lui les recherches trop rares."}
                </p>
              )}
            </CarteSection>
          </div>
        </>
      )}
    </>
  );
}

/** Tous les clients reliés, un par ligne : l'écran de l'équipe sans client choisi. */
function TableauClients({ clients }: { clients: readonly ClientAds[] }) {
  return (
    <CarteSection titre="Campagnes par client" icone={Megaphone} teinte="or" description="Choisis un client dans les filtres pour voir sa meilleure annonce et ses recherches.">
      <div className="-mx-5 overflow-x-auto sm:-mx-6">
        <table className="w-full min-w-[640px] text-left text-[13px]">
          <thead className="text-xs font-bold text-muted-foreground">
            <tr className="border-b border-border">
              <th scope="col" className="py-2.5 pr-3 pl-5 sm:pl-6">
                Client
              </th>
              <th scope="col" className="px-3 py-2.5 text-right">
                Clics
              </th>
              <th scope="col" className="px-3 py-2.5 text-right">
                Impressions
              </th>
              <th scope="col" className="px-3 py-2.5 text-right">
                Taux de clic
              </th>
              <th scope="col" className="py-2.5 pr-5 pl-3 text-right sm:pr-6">
                Conversions
              </th>
            </tr>
          </thead>
          <tbody>
            {clients.map(({ marque, totaux, erreur }) => (
              <tr key={marque.id} className="border-b border-border last:border-b-0">
                <th scope="row" className="py-2.5 pr-3 pl-5 font-bold text-foreground sm:pl-6">
                  <Link href={`/planner/clients/${marque.id}`} className="hover:underline">
                    {marque.nom}
                  </Link>
                </th>
                {totaux ? (
                  <>
                    <td className="px-3 py-2.5 text-right font-extrabold text-foreground tabular-nums">{formatNombre(totaux.clics)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">{formatNombre(totaux.impressions)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">{formatTaux(totaux.tauxDeClic)}</td>
                    <td className="py-2.5 pr-5 pl-3 text-right font-semibold text-foreground tabular-nums sm:pr-6">
                      {formatConversions(totaux.conversions)}
                    </td>
                  </>
                ) : (
                  <td colSpan={4} className="py-2.5 pr-5 pl-3 font-medium text-muted-foreground sm:pr-6">
                    {erreur}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </CarteSection>
  );
}

/**
 * Le bloc « Google Ads » d'une page de statistiques. Rien n'est affiché sans
 * client relié. `seul` : un seul client est regardé (sinon, un tableau).
 * `pourClient` : vu par le client, sans message technique.
 */
export function SectionAds({
  ads,
  seul,
  pourClient = false,
}: {
  ads: StatistiquesAds | null;
  seul: boolean;
  pourClient?: boolean;
}) {
  if (!ads) return null;
  return (
    // Pas d'identifiant « google-ads » : les bloqueurs de publicité cachent le bloc entier.
    <section id="campagnes-google" aria-label="Google Ads" className="flex scroll-mt-20 flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-5">
        <h2 className="flex items-center gap-2 font-display text-lg leading-tight font-extrabold text-foreground">
          <Megaphone aria-hidden="true" className="size-5 text-gold-700" />
          Google Ads
        </h2>
        <span className="text-sm font-semibold text-muted-foreground">Les annonces payantes dans Google</span>
      </div>
      {seul ? (
        ads.clients.map((client) => <ChiffresClient key={client.marque.id} client={client} periode={ads.periode} pourClient={pourClient} />)
      ) : (
        <TableauClients clients={ads.clients} />
      )}
      <p className="flex items-start gap-2 text-[13px] font-medium text-muted-foreground">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          Ces clics viennent des annonces payantes. Ils sont comptés à part : ni les clics du site, ni les vues ne les
          contiennent.
        </span>
      </p>
    </section>
  );
}
