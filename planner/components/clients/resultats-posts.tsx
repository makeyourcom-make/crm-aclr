/**
 * Onglet « Statistiques » d'un client : les résultats post par post (contrat,
 * section 41). Le bilan du lundi, ce qui a le mieux et le moins bien marché,
 * puis tous les contenus. Pour l'équipe seulement.
 */
import { ArrowUpRight, Lightbulb, ListVideo, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { formatDateHeure, formatNombre, pluriel } from "@planner/lib/format";
import type { Bilan } from "@planner/lib/resultats/bilan";
import { CONTENUS_MIN, extremes, type LigneResultat } from "@planner/lib/resultats/classement";
import type { Resultats } from "@planner/lib/resultats/lecture";
import { libelleJour } from "@planner/lib/statistiques/criteres";
import { tronquer } from "@planner/lib/texte";
import { cn } from "@planner/lib/utils";

/** Écart entre les vues d'un contenu et celles d'un contenu habituel du même compte. */
function Face({ ligne }: { ligne: LigneResultat }) {
  if (ligne.tropTot) return <span className="text-muted-foreground">trop tôt</span>;
  if (ligne.rapport === null) return <span className="text-muted-foreground">—</span>;
  const r = ligne.rapport;
  const texte =
    r >= 2
      ? `${formatNombre(Math.round(r))} fois plus`
      : `${r >= 1 ? "+" : "−"}${Math.abs(Math.round((r - 1) * 100))} %`;
  return <span className={cn("font-bold", r > 1 ? "text-win-700" : r < 1 ? "text-alert-700" : "text-muted-foreground")}>{r === 1 ? "pareil" : texte}</span>;
}

function Titre({ ligne, longueur }: { ligne: LigneResultat; longueur: number }) {
  const texte = ligne.texte.trim() ? tronquer(ligne.texte.replace(/\s+/g, " "), longueur) : "Sans texte";
  const classes = "font-bold text-foreground hover:underline";
  return ligne.publicationId ? (
    <Link href={`/planner/publications/${ligne.publicationId}`} className={classes}>
      {texte}
    </Link>
  ) : (
    <a href={ligne.url} target="_blank" rel="noopener noreferrer" className={classes}>
      {texte}
    </a>
  );
}

function Liste({ titre, icone, lignes }: { titre: string; icone: ReactNode; lignes: LigneResultat[] }) {
  return (
    <div className="min-w-0">
      <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
        {icone}
        {titre}
      </h3>
      <ol className="mt-2 flex flex-col divide-y divide-border">
        {lignes.map((l) => (
          <li key={l.id} className="flex items-start gap-3 py-2.5 text-[13px]">
            <PastilleReseau reseau={l.reseau} taille="sm" />
            <span className="min-w-0 flex-1">
              <Titre ligne={l} longueur={80} />
              <span className="block text-xs font-medium text-muted-foreground">{formatDateHeure(l.publieLe)}</span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block font-extrabold text-foreground tabular-nums">{pluriel(l.vues ?? 0, "vue")}</span>
              <span className="text-xs"><Face ligne={l} /></span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function BlocBilan({ bilan }: { bilan: Bilan }) {
  return (
    <div className="rounded-[14px] bg-gold-50 p-4 text-[13px] font-medium text-foreground">
      <h3 className="flex items-center gap-2 text-sm font-extrabold">
        <Lightbulb aria-hidden="true" className="size-4 text-gold-700" />
        {`Bilan du ${libelleJour(bilan.jour)}`}
      </h3>
      <dl className="mt-3 grid gap-4 md:grid-cols-3">
        <div>
          <dt className="font-bold">Ce qui a marché</dt>
          <dd className="mt-1">{bilan.aMarche}</dd>
        </div>
        <div>
          <dt className="font-bold">Ce qui a moins marché</dt>
          <dd className="mt-1">{bilan.aMoinsMarche}</dd>
        </div>
        <div>
          <dt className="font-bold">À essayer cette semaine</dt>
          <dd className="mt-1">
            <ul className="list-disc pl-4">
              {bilan.aEssayer.map((idee) => (
                <li key={idee}>{idee}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
    </div>
  );
}

const COLONNES = ["Vues", "Face à l'habitude", "J'aime", "Commentaires", "Partages"] as const;

export function ResultatsPosts({ resultats }: { resultats: Resultats }) {
  const { lignes, bilans } = resultats;
  const { meilleurs, moinsBons } = extremes(lignes);
  return (
    <CarteSection
      id="resultats"
      titre="Résultats post par post"
      icone={ListVideo}
      teinte="coral"
      description={`${pluriel(lignes.length, "contenu")} en 30 jours, hors stories. Chaque contenu est comparé à ce que fait d'habitude son propre compte.`}
    >
      <div className="flex flex-col gap-5">
        {bilans[0] && <BlocBilan bilan={bilans[0]} />}
        {lignes.length === 0 ? (
          <p className="text-[13px] font-medium text-muted-foreground">Les premiers résultats arrivent au prochain relevé, cette nuit.</p>
        ) : (
          <>
            {meilleurs.length + moinsBons.length > 0 ? (
              <div className="grid gap-5 lg:grid-cols-2">
                <Liste titre="Ce qui marche le mieux" icone={<TrendingUp aria-hidden="true" className="size-4 text-win-700" />} lignes={meilleurs} />
                <Liste titre="Ce qui marche le moins" icone={<TrendingDown aria-hidden="true" className="size-4 text-alert-700" />} lignes={moinsBons} />
              </div>
            ) : (
              <p className="text-[13px] font-medium text-muted-foreground">
                {`Le classement apparaît quand un compte a au moins ${CONTENUS_MIN} contenus en ligne depuis deux jours.`}
              </p>
            )}
            <div className="-mx-5 max-h-[520px] overflow-auto sm:-mx-6">
              <table className="w-full min-w-[820px] text-left text-[13px]">
                <thead className="sticky top-0 bg-card text-xs font-bold text-muted-foreground">
                  <tr className="border-b border-border">
                    <th scope="col" className="py-2.5 pr-3 pl-5 sm:pl-6">Contenu</th>
                    {COLONNES.map((c) => (
                      <th key={c} scope="col" className="px-3 py-2.5 text-right last:pr-5 sm:last:pr-6">{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lignes.map((l) => (
                    <tr key={l.id} className="border-b border-border last:border-b-0 hover:bg-navy-50/60">
                      <th scope="row" className="py-2.5 pr-3 pl-5 font-normal sm:pl-6">
                        <span className="flex items-center gap-2.5">
                          <PastilleReseau reseau={l.reseau} taille="sm" />
                          <span className="min-w-0">
                            <Titre ligne={l} longueur={70} />
                            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                              {formatDateHeure(l.publieLe)}
                              <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-bold text-info-700 hover:underline">
                                Voir en ligne
                                <ArrowUpRight aria-hidden="true" className="size-3" />
                              </a>
                            </span>
                          </span>
                        </span>
                      </th>
                      <td className="px-3 py-2.5 text-right font-extrabold tabular-nums">{l.vues === null ? "—" : formatNombre(l.vues)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap"><Face ligne={l} /></td>
                      {[l.jaime, l.commentaires, l.partages].map((n, i) => (
                        <td key={COLONNES[i + 2]} className="px-3 py-2.5 text-right font-semibold tabular-nums last:pr-5 sm:last:pr-6">
                          {n === null ? "—" : formatNombre(n)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs font-medium text-muted-foreground">
              Un tiret veut dire que le réseau ne donne pas ce chiffre. TikTok arrondit les vues au-delà de 10&apos;000.
            </p>
          </>
        )}
      </div>
    </CarteSection>
  );
}
