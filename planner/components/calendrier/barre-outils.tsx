"use client";

/**
 * Barre du calendrier : période précédente et suivante, « Aujourd'hui », mois
 * ou semaine, et les trois filtres (client, réseau, état). Tout l'état est dans
 * l'adresse : chaque commande est un lien, utilisable sans script.
 *
 * Sur ordinateur les filtres sont en ligne ; en dessous de 1024 px ils sont
 * réunis dans un panneau qui monte du bas de l'écran.
 */
import type { Reseau } from "@myc/planner-prisma";
import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type MouseEvent, type ReactNode } from "react";

import {
  CLASSE_LIBELLE,
  CLASSE_LISTE,
  CLASSE_LISTE_PETITE,
} from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@planner/components/ui/sheet";
import { pluriel } from "@planner/lib/format";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import { ETATS_COMBINES, LIBELLES_ETAT, type EtatCombine } from "@planner/lib/publications/etat";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

import {
  hrefCalendrier,
  jourDecale,
  nombreDeFiltres,
  titrePeriode,
  type ParametresCalendrier,
} from "./calcul";
import { ListeClients, SelecteurClient, type MarqueCalendrier } from "./selecteur-client";

interface PropsBarre {
  parametres: ParametresCalendrier;
  aujourdhui: string;
  marques: readonly MarqueCalendrier[];
  /** Nombre de publications affichées sur la période. */
  nbPublications: number;
  /** Change d'adresse sans perdre l'affichage en cours. */
  naviguer(href: string): void;
  enAttente: boolean;
}

/** Lien qui passe par `naviguer` pour un clic simple, et reste un vrai lien sinon. */
function LienCalendrier({
  href,
  naviguer,
  className,
  children,
  ...reste
}: {
  href: string;
  naviguer(href: string): void;
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
  "aria-current"?: "true" | "date";
  title?: string;
}) {
  function auClic(evenement: MouseEvent<HTMLAnchorElement>) {
    if (evenement.defaultPrevented || evenement.button !== 0) return;
    if (evenement.metaKey || evenement.ctrlKey || evenement.shiftKey || evenement.altKey) return;
    evenement.preventDefault();
    naviguer(href);
  }
  return (
    <Link href={href} scroll={false} onClick={auClic} className={className} {...reste}>
      {children}
    </Link>
  );
}

export function BarreOutils({
  parametres,
  aujourdhui,
  marques,
  nbPublications,
  naviguer,
  enAttente,
}: PropsBarre) {
  const id = useId();
  const [panneauOuvert, setPanneauOuvert] = useState(false);
  const boutonVoir = useRef<HTMLButtonElement>(null);
  const adresse = (changement: Partial<ParametresCalendrier>) =>
    hrefCalendrier({ ...parametres, ...changement }, aujourdhui);

  const periode = parametres.vue === "mois" ? "Mois" : "Semaine";
  const nbFiltres = nombreDeFiltres(parametres);
  const sansFiltre = adresse({ marque: null, reseau: null, etat: null });

  const fleche = (sens: -1 | 1, classe: string) => (
    <LienCalendrier
      href={adresse({ date: jourDecale(parametres.vue, parametres.date, sens) })}
      naviguer={naviguer}
      aria-label={`${periode} ${sens === -1 ? (parametres.vue === "mois" ? "précédent" : "précédente") : parametres.vue === "mois" ? "suivant" : "suivante"}`}
      className={cn(buttonVariants({ variant: "outline", size: "icon" }), classe)}
    >
      {sens === -1 ? <ChevronLeft aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
    </LienCalendrier>
  );

  const aujourdhuiLien = (classe: string) => (
    <LienCalendrier
      href={adresse({ date: aujourdhui })}
      naviguer={naviguer}
      className={cn(buttonVariants({ variant: "outline" }), classe)}
    >
      Aujourd&apos;hui
    </LienCalendrier>
  );

  const titre = (classe: string) => (
    <div className={cn("min-w-0", classe)}>
      <h2
        aria-live="polite"
        className="font-display text-xl leading-tight font-extrabold tracking-[-0.01em] text-foreground"
      >
        {titrePeriode(parametres.vue, parametres.date)}
      </h2>
      <p role="status" className="text-xs font-semibold text-muted-foreground">
        {enAttente
          ? "Chargement…"
          : nbPublications === 0
            ? "Aucune publication"
            : pluriel(nbPublications, "publication")}
      </p>
    </div>
  );

  const vues = (classeLien: string) => (
    <div
      role="group"
      aria-label="Affichage"
      className="inline-flex shrink-0 items-center rounded-[12px] border border-border-strong bg-card p-0.5"
    >
      {(["mois", "semaine"] as const).map((vue) => {
        const active = parametres.vue === vue;
        return (
          <LienCalendrier
            key={vue}
            href={adresse({ vue })}
            naviguer={naviguer}
            aria-current={active ? "true" : undefined}
            className={cn(
              "inline-flex items-center justify-center rounded-[10px] px-3 text-[13px] font-bold transition-colors outline-none focus-visible:ring-4 focus-visible:ring-navy-100",
              active ? "bg-navy-700 text-white" : "text-muted-foreground hover:bg-navy-50 hover:text-foreground",
              classeLien,
            )}
          >
            {vue === "mois" ? "Mois" : "Semaine"}
          </LienCalendrier>
        );
      })}
    </div>
  );

  const listeReseaux = (idChamp: string, classe: string) => (
    <select
      id={idChamp}
      value={parametres.reseau ?? ""}
      onChange={(e) => naviguer(adresse({ reseau: (e.target.value || null) as Reseau | null }))}
      className={classe}
    >
      <option value="">Tous les réseaux</option>
      {LISTE_RESEAUX.map((reseau) => (
        <option key={reseau} value={reseau}>
          {LIBELLES_RESEAU[reseau]}
        </option>
      ))}
    </select>
  );

  const listeEtats = (idChamp: string, classe: string) => (
    <select
      id={idChamp}
      value={parametres.etat ?? ""}
      onChange={(e) => naviguer(adresse({ etat: (e.target.value || null) as EtatCombine | null }))}
      className={classe}
    >
      <option value="">Tous les états</option>
      {ETATS_COMBINES.map((etat) => (
        <option key={etat} value={etat}>
          {LIBELLES_ETAT[etat]}
        </option>
      ))}
    </select>
  );

  return (
    <div className="mb-4 flex flex-col gap-3" aria-busy={enAttente}>
      {/* ── Ordinateur ── */}
      <div className="hidden flex-wrap items-center gap-x-4 gap-y-3 lg:flex">
        <div className="flex items-center gap-1.5">
          {fleche(-1, "")}
          {aujourdhuiLien("")}
          {fleche(1, "")}
        </div>
        {titre("flex-1")}
        {vues("h-8")}
      </div>
      <div className="hidden flex-wrap items-center gap-2 lg:flex">
        <SelecteurClient
          marques={marques}
          valeur={parametres.marque}
          onChange={(marque) => naviguer(adresse({ marque }))}
          className="max-w-64"
        />
        <label htmlFor={`${id}-reseau`} className="sr-only">
          Réseau
        </label>
        {listeReseaux(`${id}-reseau`, cn(CLASSE_LISTE_PETITE, "w-auto font-bold"))}
        <label htmlFor={`${id}-etat`} className="sr-only">
          État
        </label>
        {listeEtats(`${id}-etat`, cn(CLASSE_LISTE_PETITE, "w-auto font-bold"))}
        {nbFiltres > 0 && (
          <LienCalendrier
            href={sansFiltre}
            naviguer={naviguer}
            className={cn(buttonVariants({ variant: "ghost" }), "text-muted-foreground")}
          >
            <X aria-hidden="true" />
            Effacer les filtres
          </LienCalendrier>
        )}
      </div>

      {/* ── Téléphone et tablette ── */}
      <div className="flex items-center gap-2 lg:hidden">
        {fleche(-1, "size-10 shrink-0")}
        {titre("flex-1 text-center")}
        {fleche(1, "size-10 shrink-0")}
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:hidden">
        {aujourdhuiLien("h-10 px-3")}
        {vues("h-9 px-2.5")}
        <Button
          type="button"
          variant="outline"
          className="ml-auto h-10 px-3"
          onClick={() => setPanneauOuvert(true)}
        >
          <SlidersHorizontal aria-hidden="true" />
          {/* Sur un écran très étroit, l'icône suffit : le libellé reste lu. */}
          <span className="max-[419px]:sr-only">Filtres</span>
          {nbFiltres > 0 && (
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-navy-700 text-[11px] font-extrabold text-white tabular-nums">
              {nbFiltres}
              <span className="sr-only"> {nbFiltres > 1 ? "filtres actifs" : "filtre actif"}</span>
            </span>
          )}
        </Button>
      </div>

      <Sheet open={panneauOuvert} onOpenChange={setPanneauOuvert}>
        <SheetContent
          side="bottom"
          // Pas le champ de recherche : il ferait monter le clavier du téléphone.
          initialFocus={boutonVoir}
          className="max-h-[88dvh] gap-0 rounded-t-[20px] pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <SheetHeader className="pr-12">
            <SheetTitle className="font-display text-lg font-extrabold">Filtres</SheetTitle>
            <SheetDescription>Choisis ce que le calendrier affiche.</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-2">
            <div>
              <p className={CLASSE_LIBELLE}>Client</p>
              <ListeClients
                marques={marques}
                valeur={parametres.marque}
                onChange={(marque) => naviguer(adresse({ marque }))}
              />
            </div>
            <div>
              <label htmlFor={`${id}-reseau-panneau`} className={CLASSE_LIBELLE}>
                Réseau
              </label>
              {listeReseaux(`${id}-reseau-panneau`, CLASSE_LISTE)}
            </div>
            <div>
              <label htmlFor={`${id}-etat-panneau`} className={CLASSE_LIBELLE}>
                État
              </label>
              {listeEtats(`${id}-etat-panneau`, CLASSE_LISTE)}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-border p-4">
            {nbFiltres > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="lg"
                onClick={() => naviguer(sansFiltre)}
                className="text-muted-foreground"
              >
                Effacer les filtres
              </Button>
            )}
            <Button
              ref={boutonVoir}
              type="button"
              size="lg"
              className="ml-auto"
              disabled={enAttente}
              onClick={() => setPanneauOuvert(false)}
            >
              {enAttente
                ? "Chargement…"
                : nbPublications === 0
                  ? "Voir le calendrier"
                  : `Voir ${pluriel(nbPublications, "publication")}`}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
