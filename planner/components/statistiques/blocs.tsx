/**
 * Blocs de l'écran « Statistiques » (contrat, section 19) : écart signé, barres
 * par réseau, tableau des comptes. Utilisables côté serveur.
 */
import type { Reseau } from "@myc/planner-prisma";
import { ArrowUpRight, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";

import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { formatNombre, pluriel } from "@planner/lib/format";
import { RESEAUX } from "@planner/lib/reseaux";
import { formatEcart, variation } from "@planner/lib/statistiques/calcul";
import type { LigneCompte, LigneReseau, ModeCompte } from "@planner/lib/statistiques/lecture";
import { cn } from "@planner/lib/utils";

const COULEUR = "#3b6ff6";

/** Ces comptes n'ont pas d'abonnés : leurs chiffres (vues, appels, clics) ont leur propre bloc dans la page. */
const SANS_ABONNES: readonly Reseau[] = ["GBP", "SITE_WEB"];

/** Écart sur la période : flèche + chiffre signé. La couleur n'est jamais seule à porter le sens. */
export function Ecart({ valeur, suffixe, className }: { valeur: number | null; suffixe?: string; className?: string }) {
  if (valeur === null) return <span className={cn("text-muted-foreground", className)}>-</span>;
  const Icone = valeur > 0 ? TrendingUp : valeur < 0 ? TrendingDown : null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 font-bold tabular-nums",
        valeur > 0 ? "text-win-700" : valeur < 0 ? "text-alert-700" : "text-muted-foreground",
        className,
      )}
    >
      {Icone && <Icone aria-hidden="true" className="size-3.5" />}
      {formatEcart(valeur)}
      {suffixe && <span className="font-semibold text-muted-foreground">{suffixe}</span>}
    </span>
  );
}

/**
 * Un chiffre face à celui de la période comparée : le chiffre comparé, puis la
 * flèche, l'écart signé et le pour cent. À poser sous le sous-texte d'une tuile.
 */
export function Comparaison({
  actuel,
  avant,
  note,
  libelle = "Période comparée",
}: {
  actuel: number | null;
  avant: number | null;
  /** À quoi on compare ; « Mois d'avant » dans l'espace client. */
  libelle?: string;
  /** Précision écrite à la suite, par exemple « sur 4 des 6 comptes ». */
  note?: string;
}) {
  if (avant === null) {
    return <span className="block text-muted-foreground">{`${libelle} : pas de chiffre`}</span>;
  }
  if (actuel === null) {
    return <span className="block text-muted-foreground">{`${libelle} : ${formatNombre(avant)}`}</span>;
  }
  const ecart = actuel - avant;
  const pourCent = variation(actuel, avant);
  const Icone = ecart > 0 ? TrendingUp : ecart < 0 ? TrendingDown : null;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5">
      <span className="tabular-nums">{`${libelle} : ${formatNombre(avant)}`}</span>
      <span
        className={cn(
          "inline-flex items-center gap-1 font-bold tabular-nums",
          ecart > 0 ? "text-win-700" : ecart < 0 ? "text-alert-700" : "text-muted-foreground",
        )}
      >
        {Icone && <Icone aria-hidden="true" className="size-3.5" />}
        {ecart === 0 ? "pareil" : formatEcart(ecart)}
        {pourCent !== null && ecart !== 0 && ` (${pourCent > 0 ? "+" : ""}${pourCent} %)`}
      </span>
      {note && <span>{note}</span>}
    </span>
  );
}

/** Abonnés par réseau : une barre par réseau, la plus longue en haut, le chiffre au bout. */
export function BarresReseaux({ lignes }: { lignes: readonly LigneReseau[] }) {
  const triees = [...lignes].sort((a, b) => (b.abonnes ?? -1) - (a.abonnes ?? -1));
  const plafond = Math.max(1, ...triees.map((l) => l.abonnes ?? 0));
  return (
    <ul className="flex flex-col gap-3.5">
      {triees.map((ligne) => {
        const part = ligne.abonnes === null ? 0 : (ligne.abonnes / plafond) * 100;
        return (
          <li key={ligne.reseau} className="min-w-0">
            <div className="flex items-baseline justify-between gap-3">
              <PastilleReseau reseau={ligne.reseau} taille="sm" avecLibelle />
              <span className="text-xs font-semibold whitespace-nowrap text-muted-foreground">
                {pluriel(ligne.comptes, "compte")} · {pluriel(ligne.publications, "publication")}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2.5">
              {ligne.abonnes === null ? (
                <span className="text-[13px] font-medium text-muted-foreground">
                  {SANS_ABONNES.includes(ligne.reseau) ? "Pas d'abonnés sur ce réseau" : "Pas encore de chiffre"}
                </span>
              ) : (
                <>
                  <span
                    aria-hidden="true"
                    title={`${RESEAUX[ligne.reseau].libelle} : ${formatNombre(ligne.abonnes)} abonnés`}
                    className="block h-3 min-w-[3px] rounded-r-[4px]"
                    style={{ width: `calc(${part}% - ${part > 80 ? 64 : 0}px)`, backgroundColor: COULEUR }}
                  />
                  <span className="shrink-0 text-[13px] font-extrabold text-foreground tabular-nums">
                    {formatNombre(ligne.abonnes)}
                  </span>
                </>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const LIBELLES_MODE: Record<ModeCompte, { avec: string; sans: string }> = {
  AUTOMATIQUE: { avec: "Relevé chaque jour", sans: "Premier relevé à venir" },
  FENETRE: { avec: "Lu par la fenêtre", sans: "Première lecture à venir" },
  A_RELIER: { avec: "Saisi à la main", sans: "À relier ou à saisir" },
  RAPPORT: { avec: "Rapport de Google", sans: "Rapport de Google" },
  MANUEL: { avec: "Saisi à la main", sans: "À saisir" },
};

export function EtiquetteMode({ compte }: { compte: Pick<LigneCompte, "mode" | "dernierReleve" | "reseau"> }) {
  const rienALire = compte.mode === "MANUEL" && !compte.dernierReleve && SANS_ABONNES.includes(compte.reseau);
  const libelle = rienALire ? "Pas encore relié" : LIBELLES_MODE[compte.mode][compte.dernierReleve ? "avec" : "sans"];
  const classes =
    compte.mode === "AUTOMATIQUE" || compte.mode === "RAPPORT" || (compte.mode === "FENETRE" && compte.dernierReleve)
      ? "bg-win-50 text-win-700"
      : compte.dernierReleve
        ? "bg-info-50 text-info-700"
        : "bg-gold-50 text-gold-700";
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap", classes)}>
      {libelle}
    </span>
  );
}

function Chiffre({ valeur }: { valeur: number | null }) {
  return valeur === null ? <span className="text-muted-foreground">-</span> : <>{formatNombre(valeur)}</>;
}

/**
 * Un compte par ligne ; le nom ouvre le détail du compte. Avec `lien={false}`
 * (espace client, qui n'a pas accès à l'écran de détail agence), le nom reste
 * du texte simple.
 */
export function TableauComptes({
  comptes,
  suffixeAdresse,
  lien = true,
}: {
  comptes: readonly LigneCompte[];
  suffixeAdresse: string;
  lien?: boolean;
}) {
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[860px] text-left text-[13px]">
        <thead className="text-xs font-bold text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="py-2.5 pr-3 pl-5 sm:pl-6">
              Compte
            </th>
            <th scope="col" className="px-3 py-2.5 text-right">
              Abonnés
            </th>
            <th scope="col" className="px-3 py-2.5 text-right">
              Évolution
            </th>
            <th scope="col" className="px-3 py-2.5 text-right">
              Vues
            </th>
            <th scope="col" className="px-3 py-2.5 text-right">
              Portée / jour
            </th>
            <th scope="col" className="px-3 py-2.5 text-right">
              Interactions
            </th>
            <th scope="col" className="px-3 py-2.5 text-right">
              Publications
            </th>
            <th scope="col" className="py-2.5 pr-5 pl-3 sm:pr-6">
              Chiffres
            </th>
          </tr>
        </thead>
        <tbody>
          {comptes.map((compte) => (
            <tr key={compte.id} className="border-b border-border last:border-b-0 hover:bg-navy-50/60">
              <th scope="row" className="py-2.5 pr-3 pl-5 font-normal sm:pl-6">
                {lien ? (
                  <Link
                    href={`/planner/statistiques/${compte.id}${suffixeAdresse}`}
                    className="group inline-flex min-h-10 max-w-[320px] min-w-0 items-center gap-2.5 rounded-[10px] outline-none focus-visible:ring-4 focus-visible:ring-navy-100"
                  >
                    <PastilleReseau reseau={compte.reseau} taille="md" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1 font-bold text-foreground group-hover:underline">
                        <span className="truncate">{compte.libelle}</span>
                        <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-subtle" />
                      </span>
                      <span className="block truncate text-xs font-medium text-muted-foreground">
                        {RESEAUX[compte.reseau].libelle} · {compte.marque.nom}
                      </span>
                    </span>
                  </Link>
                ) : (
                  <span className="inline-flex min-h-10 max-w-[320px] min-w-0 items-center gap-2.5">
                    <PastilleReseau reseau={compte.reseau} taille="md" />
                    <span className="min-w-0">
                      <span className="block truncate font-bold text-foreground">{compte.libelle}</span>
                      <span className="block truncate text-xs font-medium text-muted-foreground">
                        {RESEAUX[compte.reseau].libelle} · {compte.marque.nom}
                      </span>
                    </span>
                  </span>
                )}
              </th>
              <td className="px-3 py-2.5 text-right font-extrabold text-foreground tabular-nums">
                <Chiffre valeur={compte.abonnes} />
              </td>
              <td className="px-3 py-2.5 text-right">
                <Ecart valeur={compte.evolutionAbonnes} />
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">
                <Chiffre valeur={compte.vues} />
                {compte.reseau === "SITE_WEB" && compte.vues !== null && (
                  <span className="block text-xs font-medium text-muted-foreground">{compte.vues > 1 ? "clics" : "clic"}</span>
                )}
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">
                <Chiffre valeur={compte.portee} />
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">
                <Chiffre valeur={compte.interactions} />
              </td>
              <td className="px-3 py-2.5 text-right font-semibold text-foreground tabular-nums">
                {formatNombre(compte.publications)}
              </td>
              <td className="py-2.5 pr-5 pl-3 sm:pr-6">
                <EtiquetteMode compte={compte} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
