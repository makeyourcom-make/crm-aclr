"use client";

/**
 * Sous-ligne « Bing Places » d'un canal « fiche Google » dans l'onglet Canaux
 * (contrat, section 31). Comme Bing Webmaster est replié sous le site web, la
 * fiche Bing Places est repliée sous la fiche Google : on ne publie rien dessus,
 * on lit seulement si elle est synchronisée, ce qu'il lui manque, et ses chiffres
 * (vues, interactions des 30 derniers jours). La lecture se fait par la fenêtre
 * connectée : le bouton « Synchroniser » la demande.
 */
import { ChartColumn, CircleCheck, CircleDashed, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { ChoixFicheGoogle } from "@planner/components/clients/choix-fiche-google";
import { SynchroFicheBing } from "@planner/components/clients/synchro-bing";
import { buttonVariants } from "@planner/components/ui/button";
import type { ChoixFiches } from "@planner/lib/fiches-google/chrome";
import { formatNombre, pluriel } from "@planner/lib/format";
import type { CanalFiche, FicheBingGoogle } from "@planner/lib/marques/vues";
import { cn } from "@planner/lib/utils";

const CLASSE_BLOC = "flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[12px] bg-navy-50 px-3 py-2";
const CLASSE_ETAT = "inline-flex min-w-0 items-center gap-1.5 text-[13px] font-bold text-foreground";

export function LigneFicheGoogle({
  canal,
  ficheBing,
  choix,
  onOuvrirFenetre,
}: {
  canal: CanalFiche;
  ficheBing: FicheBingGoogle | null;
  /** Fiches à relier pour publier (administrateur seulement). */
  choix: ChoixFiches | null;
  /** Ouvre le dialogue de la fenêtre « Fiche Google » (connexion à Bing Places). */
  onOuvrirFenetre(): void;
}) {
  return (
    <div className="mt-2 space-y-2 sm:ml-0">
      {choix && canal.actif && <ChoixFicheGoogle canalId={canal.id} marqueId={canal.marqueId} libelle={canal.libelle} choix={choix} />}
      <div className={CLASSE_BLOC}>
        {ficheBing ? (
          <>
            <span className={cn(CLASSE_ETAT, "mr-auto")}>
              <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-win-700" />
              <span className="truncate">
                {ficheBing.synchroniseGoogle
                  ? "Bing Places : synchronisé avec Google"
                  : ficheBing.publie
                    ? "Bing Places : publié"
                    : "Bing Places : en attente de publication"}
                {(ficheBing.vues > 0 || ficheBing.interactions > 0) && (
                  <span className="font-semibold text-muted-foreground">
                    {` · ${formatNombre(ficheBing.vues)} vues, ${formatNombre(ficheBing.interactions)} interactions (30 j)`}
                  </span>
                )}
              </span>
            </span>
            {ficheBing.nbInfosManquantes > 0 && (
              <span className="inline-flex items-center gap-1 text-[13px] font-bold text-gold-700">
                <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
                {pluriel(ficheBing.nbInfosManquantes, "info à compléter", "infos à compléter")}
              </span>
            )}
            <Link
              href={`/planner/statistiques/${canal.id}`}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <ChartColumn aria-hidden="true" />
              Voir les chiffres
            </Link>
          </>
        ) : (
          <span className={cn(CLASSE_ETAT, "mr-auto")}>
            <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="font-semibold text-muted-foreground">
              Bing Places : pas encore synchronisé
            </span>
          </span>
        )}
        {canal.actif && (
          <SynchroFicheBing canalId={canal.id} marqueId={canal.marqueId} libelle={canal.libelle} onOuvrirFenetre={onOuvrirFenetre} />
        )}
      </div>
    </div>
  );
}
