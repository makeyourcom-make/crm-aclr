/**
 * Blocs « recherche Google » de l'écran Statistiques (contrat, section 23) :
 * le tableau des sites, les tuiles et les classements du détail d'un site.
 * Utilisables côté serveur.
 */
import { ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";

import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { CLASSE_REPLI } from "@planner/components/statistiques/repli";
import { Repliable } from "@planner/components/statistiques/repliable";
import { formatNombre } from "@planner/lib/format";
import type { LigneClassement } from "@planner/lib/recherche/api";
import { cheminDePage, formatPosition, formatTaux, tauxDeClic } from "@planner/lib/recherche/calcul";
import type { EtatRecherche } from "@planner/lib/recherche/connexion";
import type { SiteRecherche } from "@planner/lib/recherche/lecture";
import { cn } from "@planner/lib/utils";

const LIBELLE_ETAT: Record<EtatRecherche, string> = {
  RELIE: "Relié à Search Console",
  A_REFAIRE: "Accord Google à redonner",
  NON_RELIE: "Pas encore relié",
};

export function EtiquetteRecherche({ etat, enPanne = false }: { etat: EtatRecherche; enPanne?: boolean }) {
  const classes =
    etat === "RELIE" && !enPanne ? "bg-win-50 text-win-700" : etat === "NON_RELIE" ? "bg-navy-50 text-muted-foreground" : "bg-gold-50 text-gold-700";
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap", classes)}>
      {etat === "RELIE" && enPanne ? "Chiffres indisponibles" : LIBELLE_ETAT[etat]}
    </span>
  );
}

/**
 * Un chiffre à virgule face à celui de la période comparée (taux de clic,
 * position). `mieuxSiBas` : pour une position, descendre est une bonne nouvelle.
 */
export function ComparaisonDecimale({
  actuel,
  avant,
  ecrire,
  unite = "",
  mieuxSiBas = false,
  libelle = "Période comparée",
}: {
  actuel: number | null;
  avant: number | null;
  ecrire: (valeur: number | null) => string;
  /** Écrit après l'écart : « point » pour un taux, rien pour une position. */
  unite?: string;
  mieuxSiBas?: boolean;
  libelle?: string;
}) {
  if (avant === null) return <span className="block text-muted-foreground">{`${libelle} : pas de chiffre`}</span>;
  if (actuel === null) return <span className="block text-muted-foreground">{`${libelle} : ${ecrire(avant)}`}</span>;
  const ecart = Math.round((actuel - avant) * 10) / 10;
  const bon = mieuxSiBas ? ecart < 0 : ecart > 0;
  const Icone = ecart > 0 ? TrendingUp : ecart < 0 ? TrendingDown : null;
  const absolu = Math.abs(ecart).toFixed(1).replace(".", ",");
  return (
    <span className="flex flex-wrap items-center gap-x-1.5">
      <span className="tabular-nums">{`${libelle} : ${ecrire(avant)}`}</span>
      <span
        className={cn(
          "inline-flex items-center gap-1 font-bold tabular-nums",
          ecart === 0 ? "text-muted-foreground" : bon ? "text-win-700" : "text-alert-700",
        )}
      >
        {Icone && <Icone aria-hidden="true" className="size-3.5" />}
        {ecart === 0 ? "pareil" : `${ecart > 0 ? "+" : "-"}${absolu}${unite ? ` ${unite}${Math.abs(ecart) >= 2 ? "s" : ""}` : ""}`}
        {ecart !== 0 && mieuxSiBas && <span className="font-semibold">{bon ? "(mieux placé)" : "(moins bien placé)"}</span>}
      </span>
    </span>
  );
}

function Nombre({ valeur }: { valeur: number | null | undefined }) {
  return valeur === null || valeur === undefined ? <span className="text-muted-foreground">-</span> : <>{formatNombre(valeur)}</>;
}

/** Un site par ligne ; le nom ouvre le détail du site. */
export function TableauSites({ sites, suffixeAdresse }: { sites: readonly SiteRecherche[]; suffixeAdresse: string }) {
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[760px] text-left text-[13px]">
        <thead className="text-xs font-bold text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="py-2.5 pr-3 pl-5 sm:pl-6">
              Site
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
            <th scope="col" className="px-3 py-2.5 text-right">
              Position moyenne
            </th>
            <th scope="col" className="py-2.5 pr-5 pl-3 sm:pr-6">
              Search Console
            </th>
          </tr>
        </thead>
        <tbody>
          {sites.map((site) => (
            <tr key={site.id} className="border-b border-border last:border-b-0 hover:bg-navy-50/60">
              <th scope="row" className="py-2.5 pr-3 pl-5 font-normal sm:pl-6">
                <Link
                  href={`/planner/statistiques/${site.id}${suffixeAdresse}`}
                  className="group inline-flex min-h-10 max-w-[320px] min-w-0 items-center gap-2.5 rounded-[10px] outline-none focus-visible:ring-4 focus-visible:ring-navy-100"
                >
                  <PastilleReseau reseau="SITE_WEB" taille="md" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1 font-bold text-foreground group-hover:underline">
                      <span className="truncate">{site.libelle}</span>
                      <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-subtle" />
                    </span>
                    <span className="block truncate text-xs font-medium text-muted-foreground">{site.marque.nom}</span>
                  </span>
                </Link>
              </th>
              <td className="px-3 py-2.5 text-right font-extrabold text-foreground tabular-nums">
                <Nombre valeur={site.totaux?.clics} />
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">
                <Nombre valeur={site.totaux?.impressions} />
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">
                {formatTaux(site.totaux?.tauxDeClic ?? null)}
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">
                {formatPosition(site.totaux?.position ?? null)}
              </td>
              <td className="py-2.5 pr-5 pl-3 sm:pr-6">
                <EtiquetteRecherche etat={site.etat} enPanne={site.erreur !== null} />
                {site.erreur && <span className="mt-1 block max-w-[280px] text-xs font-medium text-muted-foreground">{site.erreur}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LIGNES_CLIENT = 8;

/**
 * Classement des requêtes (mots-clés) ou des pages d'un site. Pour les pages,
 * la clé est une adresse : on montre son chemin, avec un lien vers la page.
 */
export function TableauClassement({
  lignes,
  entete,
  pages = false,
  pourClient = false,
}: {
  lignes: readonly LigneClassement[];
  /** Titre de la première colonne : « Mot-clé » ou « Page ». */
  entete: string;
  pages?: boolean;
  /** Espace client : huit lignes d'abord et, sur téléphone, seulement les clics et la position, sans rien hors de l'écran. */
  pourClient?: boolean;
}) {
  const large = pourClient && "max-sm:hidden";
  const tableau = (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className={cn("w-full text-left text-[13px]", pourClient ? "max-sm:table-fixed sm:min-w-[520px]" : "min-w-[520px]")}>
        <thead className="text-xs font-bold text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="py-2.5 pr-3 pl-5 sm:pl-6">
              {entete}
            </th>
            <th scope="col" className={cn("px-3 py-2.5 text-right", pourClient && "max-sm:w-16")}>
              Clics
            </th>
            <th scope="col" className={cn("px-3 py-2.5 text-right", large)}>
              Impressions
            </th>
            <th scope="col" className={cn("px-3 py-2.5 text-right", large)}>
              Taux de clic
            </th>
            <th scope="col" className={cn("py-2.5 pr-5 pl-3 text-right sm:pr-6", pourClient && "max-sm:w-24")}>
              Position
            </th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((ligne, i) => (
            <tr key={ligne.cle} className={cn("border-b border-border last:border-b-0", pourClient && i >= LIGNES_CLIENT && CLASSE_REPLI)}>
              <th scope="row" className="max-w-[340px] py-2 pr-3 pl-5 font-bold text-foreground sm:pl-6">
                {pages ? (
                  <a
                    href={ligne.cle}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn("block hover:underline", pourClient ? "py-2 break-words sm:truncate" : "truncate")}
                    title={ligne.cle}
                  >
                    {cheminDePage(ligne.cle)}
                  </a>
                ) : (
                  <span className={cn("block", pourClient ? "break-words sm:truncate" : "truncate")} title={ligne.cle}>
                    {ligne.cle}
                  </span>
                )}
              </th>
              <td className="px-3 py-2 text-right font-extrabold text-foreground tabular-nums">{formatNombre(ligne.clics)}</td>
              <td className={cn("px-3 py-2 text-right font-semibold text-foreground tabular-nums", large)}>{formatNombre(ligne.impressions)}</td>
              <td className={cn("px-3 py-2 text-right font-semibold text-foreground tabular-nums", large)}>
                {formatTaux(tauxDeClic(ligne.clics, ligne.impressions))}
              </td>
              <td className="py-2 pr-5 pl-3 text-right font-semibold text-foreground tabular-nums sm:pr-6">
                {formatPosition(ligne.position)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return pourClient ? (
    <Repliable total={lignes.length} visibles={LIGNES_CLIENT}>
      {tableau}
    </Repliable>
  ) : (
    tableau
  );
}
