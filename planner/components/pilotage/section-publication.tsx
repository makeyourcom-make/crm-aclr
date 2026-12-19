/**
 * Réglages, section « Publication » : le mode de publication actif, expliqué,
 * puis les moteurs (prêts ou non), le bouton qui fait tourner le moteur et les
 * derniers passages. Composants serveur.
 */
import {
  CircleCheck,
  CircleX,
  Cog,
  FileText,
  FlaskConical,
  Rocket,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { PastillesReseaux } from "@planner/components/commun/pastille-reseau";
import { LigneMoteur } from "@planner/components/pilotage/ligne-moteur";
import { Cellule, Rangee, Tableau } from "@planner/components/pilotage/tableau";
import { formatDateHeure, formatNombre } from "@planner/lib/format";
import { LIBELLES_MODE, type ModePublication } from "@planner/lib/mode";
import { dureePassage, libelleSourcePassage } from "@planner/lib/pilotage/textes";
import type { EtatDesMoteurs } from "@planner/lib/pilotage/types";
import { tronquer } from "@planner/lib/texte";
import { cn } from "@planner/lib/utils";

// ───────────────────────── Mode de publication ─────────────────────────

const MODES: { mode: ModePublication; nom: string; icone: LucideIcon; explication: string }[] = [
  {
    mode: "simulation",
    nom: "Simulation",
    icone: FlaskConical,
    explication:
      "Rien ne sort sur les réseaux. Le Planner fait comme si toutes les publications partaient, quel que soit le canal : c'est le mode pour essayer l'outil sans risque.",
  },
  {
    mode: "brouillon",
    nom: "Essai à blanc",
    icone: FileText,
    explication:
      "À l'heure prévue, le Planner remplit la publication dans la fenêtre du compte, sans cliquer sur le bouton final. Tu peux regarder le résultat, mais rien n'est publié.",
  },
  {
    mode: "reel",
    nom: "Réel",
    icone: Rocket,
    explication:
      "Les publications partent pour de vrai sur les réseaux, à l'heure prévue. C'est le mode de tous les jours une fois les essais terminés.",
  },
];

export function CarteModePublication({
  mode,
  choix,
}: {
  mode: ModePublication;
  /** Le formulaire qui change le mode (composant client fourni par la page). */
  choix: ReactNode;
}) {
  return (
    <CarteSection
      id="mode-de-publication"
      titre="Mode de publication"
      icone={ShieldCheck}
      teinte={mode === "reel" ? "vert" : "or"}
      description={`${LIBELLES_MODE[mode].titre} actif. ${LIBELLES_MODE[mode].detail}`}
    >
      <ul aria-label="Les trois modes de publication" className="grid gap-3 lg:grid-cols-3">
        {MODES.map(({ mode: m, nom, icone: Icone, explication }) => {
          const actif = m === mode;
          return (
            <li
              key={m}
              aria-current={actif ? "true" : undefined}
              className={cn(
                "flex flex-col gap-2 rounded-[14px] border px-4 py-3.5",
                actif ? "border-navy-700 bg-navy-50 ring-1 ring-navy-700" : "border-border bg-card",
              )}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Icone
                  aria-hidden="true"
                  className={cn("size-4 shrink-0", actif ? "text-navy-700" : "text-muted-foreground")}
                />
                <p className="text-sm font-extrabold text-foreground">{nom}</p>
                {actif && (
                  <span className="ml-auto inline-flex h-6 items-center rounded-full bg-navy-700 px-2.5 text-xs font-bold text-white">
                    Mode actif
                  </span>
                )}
              </div>
              <p className="text-[13px] leading-relaxed text-muted-foreground">{explication}</p>
            </li>
          );
        })}
      </ul>

      <div className="mt-4">{choix}</div>
    </CarteSection>
  );
}

// ───────────────────────── Moteurs ─────────────────────────

export function CarteMoteurs({
  etat,
  bouton,
}: {
  etat: EtatDesMoteurs;
  /** Le bouton « Lancer le moteur maintenant » (composant client fourni par la page). */
  bouton: ReactNode;
}) {
  const { fournisseurs, passages, moteur } = etat;
  return (
    <CarteSection
      id="moteurs-de-publication"
      titre="Moteurs de publication"
      icone={Cog}
      teinte="navy"
      description="Ce qui envoie réellement les publications sur chaque réseau. Le moteur passe tout seul, une fois par minute."
    >
      <div className="flex flex-col gap-6">
        <LigneMoteur moteur={moteur.ok ? { lu: true, etat: moteur.valeur } : { lu: false }} admin={false} />

        <section aria-labelledby="titre-etat-moteurs">
          <h3 id="titre-etat-moteurs" className="mb-2 text-sm font-extrabold text-foreground">
            État des moteurs
          </h3>
          {!fournisseurs.ok ? (
            <Encart teinte="or">
              <p>
                L&apos;état des moteurs n&apos;a pas pu être lu. Recharge la page dans un instant ;
                si le message reste, le moteur de publication n&apos;est pas encore branché.
              </p>
            </Encart>
          ) : fournisseurs.valeur.length === 0 ? (
            <Encart teinte="bleu">
              <p>
                Aucun moteur n&apos;est déclaré pour l&apos;instant. La liste apparaîtra ici dès que
                le moteur de publication sera branché.
              </p>
            </Encart>
          ) : (
            <ul className="flex flex-col divide-y divide-border/70">
              {fournisseurs.valeur.map((f) => (
                <li key={f.id} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <div className="flex min-w-0 items-center gap-2.5 sm:w-64 sm:shrink-0">
                    <span
                      className={cn(
                        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold",
                        f.pret ? "bg-win-50 text-win-700" : "bg-alert-50 text-alert-700",
                      )}
                    >
                      {f.pret ? (
                        <CircleCheck aria-hidden="true" className="size-3.5" />
                      ) : (
                        <CircleX aria-hidden="true" className="size-3.5" />
                      )}
                      {f.pret ? "Prêt" : "Pas prêt"}
                    </span>
                    <span className="min-w-0 truncate text-sm font-extrabold text-foreground">
                      {f.nom}
                    </span>
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    {!f.pret && (
                      <p className="text-[13px] leading-relaxed text-foreground">
                        {(f.raison ?? "").trim() ||
                          "Ce moteur n'est pas prêt, sans plus de précision."}
                      </p>
                    )}
                    {f.reseaux.length > 0 && (
                      <PastillesReseaux reseaux={f.reseaux} taille="sm" max={7} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {bouton}

        <section aria-labelledby="titre-derniers-passages">
          <h3 id="titre-derniers-passages" className="mb-2 text-sm font-extrabold text-foreground">
            Derniers passages
          </h3>
          {!passages.ok ? (
            <Encart teinte="or">
              <p>Les derniers passages n&apos;ont pas pu être lus. Recharge la page dans un instant.</p>
            </Encart>
          ) : passages.valeur.length === 0 ? (
            <p className="rounded-[12px] border border-dashed border-border-strong px-4 py-5 text-center text-[13px] leading-relaxed font-medium text-muted-foreground">
              Le moteur n&apos;a encore jamais tourné. Lance-le avec le bouton ci-dessus pour
              vérifier qu&apos;il répond.
            </p>
          ) : (
            <Tableau
              libelle="Derniers passages du moteur"
              colonnes={[
                { titre: "Début" },
                { titre: "Origine" },
                { titre: "Durée" },
                { titre: "Envois", className: "text-right" },
                { titre: "Publiés", className: "text-right" },
                { titre: "Échecs", className: "text-right" },
                { titre: "Remarque" },
              ]}
            >
              {passages.valeur.map((p) => (
                <Rangee key={p.id}>
                  <Cellule titre="Début" className="font-bold whitespace-nowrap tabular-nums">
                    {formatDateHeure(p.demarreLe)}
                  </Cellule>
                  <Cellule titre="Origine">{libelleSourcePassage(p.source)}</Cellule>
                  <Cellule titre="Durée" className="md:whitespace-nowrap">
                    {dureePassage(p.demarreLe, p.termineLe)}
                  </Cellule>
                  <Cellule titre="Envois" className="tabular-nums md:text-right">
                    {formatNombre(p.ciblesPrises)}
                  </Cellule>
                  <Cellule titre="Publiés" className="tabular-nums md:text-right">
                    {formatNombre(p.publiees)}
                  </Cellule>
                  <Cellule
                    titre="Échecs"
                    className={cn(
                      "tabular-nums md:text-right",
                      p.erreurs > 0 && "font-extrabold text-alert-700",
                    )}
                  >
                    {formatNombre(p.erreurs)}
                  </Cellule>
                  <Cellule titre="Remarque" className="text-muted-foreground">
                    {(p.message ?? "").trim() ? tronquer((p.message ?? "").trim(), 160) : "-"}
                  </Cellule>
                </Rangee>
              ))}
            </Tableau>
          )}
        </section>
      </div>
    </CarteSection>
  );
}
