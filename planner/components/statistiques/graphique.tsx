"use client";

/**
 * Graphique d'une mesure dans le temps, dessiné en SVG (pas de bibliothèque).
 *
 *   <Graphique mesure="Abonnés" forme="ligne" points={serie} />
 *   <Graphique mesure="Publications" forme="colonnes" points={serie} pas="semaine" />
 *   <Graphique mesure="Vues" forme="colonnes" points={serie} comparaison={avant} />
 *
 * Un seul axe. La ligne sert aux chiffres qui se lisent à un instant (abonnés),
 * les colonnes à ce qui se compte par jour, par semaine ou par mois (`pas`).
 * `comparaison` ajoute la même mesure sur une autre période, en gris : son
 * premier point se place sous le premier point de la période regardée, et ainsi
 * de suite. Le survol ou les flèches du clavier donnent les chiffres ;
 * « Voir les chiffres » ouvre le même contenu en tableau.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { cn } from "@planner/lib/utils";

export interface PointGraphique {
  /** « 2026-12-08 » : le jour, ou le premier jour de la tranche. */
  jour: string;
  valeur: number | null;
  /** Dernier jour de la tranche, quand le point couvre une semaine ou un mois. */
  fin?: string;
}

export interface GraphiqueProps {
  points: readonly PointGraphique[];
  forme: "ligne" | "colonnes";
  /** Nom de la mesure, lu dans l'infobulle et le tableau. */
  mesure: string;
  /** Ce que couvre un point. */
  pas?: "jour" | "semaine" | "mois";
  /** La même mesure sur la période comparée, alignée point par point. */
  comparaison?: readonly PointGraphique[];
  hauteur?: number;
  className?: string;
}

const COULEUR = "#3b6ff6";
const COULEUR_COMPAREE = "#9aa3b5";
const GRILLE = "#e3e7f2";
const AXE = "#d5dae6";
const ENCRE = "#5b6478";
const MARGE = { haut: 12, droite: 14, bas: 26, gauche: 46 };

const nombre = new Intl.NumberFormat("de-CH");
const compact = new Intl.NumberFormat("fr-CH", { notation: "compact", maximumFractionDigits: 1 });
const jourCourt = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", timeZone: "UTC" });
const jourDate = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const jourLong = new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const moisCourt = new Intl.DateTimeFormat("fr-CH", { month: "short", year: "2-digit", timeZone: "UTC" });

const TITRE_PAS = { jour: "Jour", semaine: "Semaine", mois: "Mois" } as const;
const AIDE_PAS = { jour: "chaque jour", semaine: "chaque semaine", mois: "chaque mois" } as const;

function ecrire(n: number): string {
  return nombre.format(n).replace(/[’‘]/g, "'");
}
function date(jour: string): Date {
  return new Date(`${jour}T00:00:00.000Z`);
}

/** Ce que couvre un point, en clair : un jour, ou « du 2 déc. au 8 déc. 2026 ». */
function periodeDuPoint(point: PointGraphique, long = true): string {
  if (!point.fin || point.fin === point.jour) return (long ? jourLong : jourDate).format(date(point.jour));
  return `du ${jourCourt.format(date(point.jour))} au ${jourDate.format(date(point.fin))}`;
}

/** Pas « rond » (1, 2, 5 × 10ⁿ) pour environ `cible` graduations ; jamais sous 1 (on compte des entiers). */
function pasRond(etendue: number, cible: number): number {
  const brut = Math.max(etendue, 1) / cible;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const rapport = brut / puissance;
  const facteur = rapport <= 1 ? 1 : rapport <= 2 ? 2 : rapport <= 5 ? 5 : 10;
  return Math.max(1, facteur * puissance);
}

function echelle(valeurs: number[], forme: "ligne" | "colonnes"): { min: number; max: number; graduations: number[] } {
  if (valeurs.length === 0) return { min: 0, max: 4, graduations: [0, 1, 2, 3, 4] };
  const haut = Math.max(...valeurs);
  const bas = forme === "colonnes" ? 0 : Math.min(...valeurs);
  const pas = pasRond(haut - bas, 4);
  const min = forme === "colonnes" ? 0 : Math.max(0, Math.floor(bas / pas) * pas);
  let max = Math.ceil(haut / pas) * pas;
  if (max <= min) max = min + pas;
  const graduations: number[] = [];
  for (let g = min; g <= max + pas / 2; g += pas) graduations.push(g);
  return { min, max, graduations };
}

/** Les tronçons d'une ligne : elle s'interrompt là où il n'y a pas de chiffre. */
function tronconsDe(points: readonly (PointGraphique | undefined)[]): { i: number; v: number }[][] {
  const liste: { i: number; v: number }[][] = [];
  let courant: { i: number; v: number }[] = [];
  points.forEach((p, i) => {
    if (!p || p.valeur === null) {
      if (courant.length) liste.push(courant);
      courant = [];
    } else courant.push({ i, v: p.valeur });
  });
  if (courant.length) liste.push(courant);
  return liste;
}

export function Graphique({ points, forme, mesure, pas = "jour", comparaison, hauteur = 240, className }: GraphiqueProps) {
  const id = useId();
  const cadre = useRef<HTMLDivElement>(null);
  const [largeur, setLargeur] = useState(0);
  const [actif, setActif] = useState<number | null>(null);

  useEffect(() => {
    const element = cadre.current;
    if (!element) return;
    const observateur = new ResizeObserver(([entree]) => setLargeur(Math.round(entree.contentRect.width)));
    observateur.observe(element);
    return () => observateur.disconnect();
  }, []);

  const n = points.length;
  // La période comparée, ramenée à la longueur de la période regardée.
  const compares = useMemo(
    () => (comparaison ? Array.from({ length: n }, (_, i): PointGraphique | undefined => comparaison[i]) : null),
    [comparaison, n],
  );
  const connus = useMemo(() => points.filter((p): p is PointGraphique & { valeur: number } => p.valeur !== null), [points]);
  const comparesConnus = useMemo(
    () => (compares ?? []).filter((p): p is PointGraphique & { valeur: number } => p != null && p.valeur !== null),
    [compares],
  );
  const { min, max, graduations } = useMemo(
    () => echelle([...connus, ...comparesConnus].map((p) => p.valeur), forme),
    [connus, comparesConnus, forme],
  );

  const zoneL = Math.max(0, largeur - MARGE.gauche - MARGE.droite);
  const zoneH = hauteur - MARGE.haut - MARGE.bas;
  const bande = n > 0 ? zoneL / n : 0;
  const x = (i: number) => MARGE.gauche + (i + 0.5) * bande;
  const y = (v: number) => MARGE.haut + zoneH - ((v - min) / (max - min)) * zoneH;
  const bas = MARGE.haut + zoneH;
  // Deux graduations proches (16'700 et 16'750) donneraient deux fois « 16,7 k » : on les écrit alors en entier.
  const grandAxe = max >= 10_000 && new Set(graduations.map((g) => compact.format(g))).size === graduations.length;

  // Étiquettes de l'axe du temps : six au plus, la première et la dernière comprises.
  const etiquettes = useMemo(() => {
    if (n === 0) return [] as number[];
    const combien = Math.min(n, largeur < 480 ? 4 : 6);
    if (combien === 1) return [0];
    return Array.from(new Set(Array.from({ length: combien }, (_, k) => Math.round((k * (n - 1)) / (combien - 1)))));
  }, [n, largeur]);

  const troncons = useMemo(() => tronconsDe(points), [points]);
  const tronconsCompares = useMemo(() => (compares ? tronconsDe(compares) : []), [compares]);

  const dernier = connus.length > 0 ? points.findLastIndex((p) => p.valeur !== null) : -1;
  const pointActif = actif !== null ? points[actif] : null;
  const compareActif = actif !== null && compares ? (compares[actif] ?? null) : null;
  const finDeSerie = n > 0 ? (points[n - 1].fin ?? points[n - 1].jour) : "";
  const resume =
    connus.length === 0
      ? `${mesure} : pas encore de chiffre.`
      : `${mesure}, du ${jourDate.format(date(points[0].jour))} au ${jourDate.format(date(finDeSerie))}. Dernier chiffre : ${ecrire(connus[connus.length - 1].valeur)}.${compares ? " La période comparée est en gris." : ""}`;

  function viser(clientX: number) {
    const boite = cadre.current?.getBoundingClientRect();
    if (!boite || bande <= 0) return;
    setActif(Math.min(n - 1, Math.max(0, Math.floor((clientX - boite.left - MARGE.gauche) / bande))));
  }

  function auClavier(evenement: React.KeyboardEvent) {
    if (n === 0) return;
    if (evenement.key === "ArrowRight" || evenement.key === "ArrowLeft") {
      evenement.preventDefault();
      const depart = actif ?? (dernier >= 0 ? dernier : n - 1);
      const sens = evenement.key === "ArrowRight" ? 1 : -1;
      setActif(Math.min(n - 1, Math.max(0, actif === null ? depart : depart + sens)));
    } else if (evenement.key === "Escape") setActif(null);
  }

  // Avec une comparaison, chaque tranche porte deux colonnes : la comparée à gauche, la période à droite.
  const largeurColonne = compares ? Math.max(2, Math.min(14, (bande - 4) / 2)) : Math.max(2, Math.min(24, bande - 2));
  const colonne = (gauche: number, valeur: number, couleur: string, opacite: number, cle: string) => {
    const sommet = y(valeur);
    const h = bas - sommet;
    const r = Math.min(4, largeurColonne / 2, h);
    const droite = gauche + largeurColonne;
    return (
      <path
        key={cle}
        d={`M${gauche},${bas} V${sommet + r} Q${gauche},${sommet} ${gauche + r},${sommet} H${droite - r} Q${droite},${sommet} ${droite},${sommet + r} V${bas} Z`}
        fill={couleur}
        opacity={opacite}
      />
    );
  };

  return (
    <div className={cn("min-w-0", className)}>
      {compares && (
        <ul className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-muted-foreground">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: COULEUR }} />
            Période regardée
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={forme === "ligne" ? "h-0 w-4 border-t-2 border-dashed" : "h-2.5 w-2.5 rounded-[3px]"}
              style={forme === "ligne" ? { borderColor: COULEUR_COMPAREE } : { backgroundColor: COULEUR_COMPAREE }}
            />
            Période comparée
          </li>
        </ul>
      )}

      <div ref={cadre} className="relative w-full" style={{ height: hauteur }}>
        {largeur > 0 && (
          <svg
            width={largeur}
            height={hauteur}
            role="img"
            aria-label={resume}
            aria-describedby={`${id}-aide`}
            tabIndex={0}
            className="block rounded-[10px] outline-none focus-visible:ring-4 focus-visible:ring-navy-100"
            onPointerMove={(e) => viser(e.clientX)}
            onPointerDown={(e) => viser(e.clientX)}
            onPointerLeave={() => setActif(null)}
            onBlur={() => setActif(null)}
            onKeyDown={auClavier}
          >
            {graduations.map((g) => (
              <g key={g}>
                <line x1={MARGE.gauche} x2={largeur - MARGE.droite} y1={y(g)} y2={y(g)} stroke={g === min ? AXE : GRILLE} strokeWidth={1} />
                <text
                  x={MARGE.gauche - 8}
                  y={y(g)}
                  dy="0.32em"
                  textAnchor="end"
                  fontSize={11}
                  fill={ENCRE}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {grandAxe ? compact.format(g) : ecrire(g)}
                </text>
              </g>
            ))}

            {etiquettes.map((i) => (
              <text
                key={i}
                x={x(i)}
                y={hauteur - 6}
                textAnchor={i === 0 && bande < 40 ? "start" : i === n - 1 && bande < 40 ? "end" : "middle"}
                fontSize={11}
                fill={ENCRE}
              >
                {(pas === "mois" ? moisCourt : jourCourt).format(date(points[i].jour))}
              </text>
            ))}

            {forme === "colonnes" &&
              points.map((p, i) => {
                const estompe = actif === null || actif === i ? 1 : 0.55;
                const avant = compares?.[i];
                return (
                  <g key={p.jour}>
                    {avant && avant.valeur !== null && avant.valeur > 0 && colonne(x(i) - 1 - largeurColonne, avant.valeur, COULEUR_COMPAREE, estompe, "avant")}
                    {p.valeur !== null && p.valeur > 0 && colonne(compares ? x(i) + 1 : x(i) - largeurColonne / 2, p.valeur, COULEUR, estompe, "periode")}
                  </g>
                );
              })}

            {forme === "ligne" &&
              tronconsCompares.map((troncon) => {
                const cle = `avant-${troncon[0].i}`;
                if (troncon.length === 1) return <circle key={cle} cx={x(troncon[0].i)} cy={y(troncon[0].v)} r={2.5} fill={COULEUR_COMPAREE} />;
                return (
                  <path
                    key={cle}
                    d={troncon.map((p, k) => `${k === 0 ? "M" : "L"}${x(p.i)},${y(p.v)}`).join(" ")}
                    fill="none"
                    stroke={COULEUR_COMPAREE}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                );
              })}

            {forme === "ligne" &&
              troncons.map((troncon) => {
                const trace = troncon.map((p, k) => `${k === 0 ? "M" : "L"}${x(p.i)},${y(p.v)}`).join(" ");
                const cle = troncon[0].i;
                if (troncon.length === 1) {
                  return troncon[0].i === dernier ? null : <circle key={cle} cx={x(troncon[0].i)} cy={y(troncon[0].v)} r={3} fill={COULEUR} />;
                }
                return (
                  <g key={cle}>
                    <path d={`${trace} L${x(troncon[troncon.length - 1].i)},${bas} L${x(troncon[0].i)},${bas} Z`} fill={COULEUR} opacity={0.1} />
                    <path d={trace} fill="none" stroke={COULEUR} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  </g>
                );
              })}

            {forme === "ligne" && dernier >= 0 && (
              <circle cx={x(dernier)} cy={y(points[dernier].valeur as number)} r={4} fill={COULEUR} stroke="#ffffff" strokeWidth={2} />
            )}

            {actif !== null && (
              <g pointerEvents="none">
                <line x1={x(actif)} x2={x(actif)} y1={MARGE.haut} y2={bas} stroke={ENCRE} strokeWidth={1} opacity={0.55} />
                {forme === "ligne" && compareActif?.valeur != null && (
                  <circle cx={x(actif)} cy={y(compareActif.valeur)} r={4} fill={COULEUR_COMPAREE} stroke="#ffffff" strokeWidth={2} />
                )}
                {forme === "ligne" && pointActif?.valeur != null && (
                  <circle cx={x(actif)} cy={y(pointActif.valeur)} r={4.5} fill={COULEUR} stroke="#ffffff" strokeWidth={2} />
                )}
              </g>
            )}
          </svg>
        )}

        {actif !== null && pointActif && largeur > 0 && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 rounded-[10px] border border-border bg-card px-3 py-2 shadow-arena"
            style={
              x(actif) > largeur / 2
                ? { right: Math.max(0, largeur - x(actif) + 10) }
                : { left: x(actif) + 10 }
            }
          >
            <div className="flex items-center gap-2">
              <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ backgroundColor: COULEUR }} />
              <span className="text-sm font-extrabold text-foreground">
                {pointActif.valeur === null ? "Pas de chiffre" : ecrire(pointActif.valeur)}
              </span>
              <span className="text-xs font-medium text-muted-foreground">{mesure.toLowerCase()}</span>
            </div>
            <div className="mt-0.5 text-xs font-medium whitespace-nowrap text-muted-foreground">{periodeDuPoint(pointActif)}</div>
            {compares && (
              <>
                <div className="mt-1.5 flex items-center gap-2 border-t border-border pt-1.5">
                  <span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ backgroundColor: COULEUR_COMPAREE }} />
                  <span className="text-sm font-bold text-foreground">
                    {compareActif == null || compareActif.valeur === null ? "Pas de chiffre" : ecrire(compareActif.valeur)}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">période comparée</span>
                </div>
                {compareActif && (
                  <div className="mt-0.5 text-xs font-medium whitespace-nowrap text-muted-foreground">{periodeDuPoint(compareActif)}</div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <p id={`${id}-aide`} className="sr-only">
        {`Flèches gauche et droite pour lire le chiffre de ${AIDE_PAS[pas]}.`}
      </p>

      <details className="mt-2 text-[13px]">
        <summary className="inline-flex min-h-9 cursor-pointer items-center rounded-[10px] px-2 font-bold text-muted-foreground hover:bg-navy-50 hover:text-foreground">
          Voir les chiffres
        </summary>
        {connus.length === 0 && comparesConnus.length === 0 ? (
          <p className="px-2 py-2 text-muted-foreground">Pas encore de chiffre sur cette période.</p>
        ) : (
          <div className="mt-1 max-h-64 overflow-auto rounded-[12px] border border-border">
            <table className="w-full text-left">
              <thead className="sticky top-0 bg-navy-50 text-xs font-bold text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    {TITRE_PAS[pas]}
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    {mesure}
                  </th>
                  {compares && (
                    <>
                      <th scope="col" className="px-3 py-2">
                        Période comparée
                      </th>
                      <th scope="col" className="px-3 py-2 text-right">
                        {mesure}
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {points
                  .map((p, i) => ({ p, avant: compares?.[i] ?? null }))
                  .filter(({ p, avant }) => p.valeur !== null || (avant !== null && avant.valeur !== null))
                  .reverse()
                  .map(({ p, avant }) => (
                    <tr key={p.jour} className="border-t border-border">
                      <td className="px-3 py-1.5 font-medium text-foreground">{periodeDuPoint(p)}</td>
                      <td className="px-3 py-1.5 text-right font-bold text-foreground tabular-nums">
                        {p.valeur === null ? "-" : ecrire(p.valeur)}
                      </td>
                      {compares && (
                        <>
                          <td className="px-3 py-1.5 font-medium text-muted-foreground">{avant ? periodeDuPoint(avant, false) : "-"}</td>
                          <td className="px-3 py-1.5 text-right font-bold text-foreground tabular-nums">
                            {avant === null || avant.valeur === null ? "-" : ecrire(avant.valeur)}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </div>
  );
}
