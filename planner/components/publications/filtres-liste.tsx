"use client";

/**
 * Filtres de la liste des publications : recherche, client, réseau, période.
 * Chaque choix met à jour l'adresse (et donc la liste) : une vue filtrée se
 * garde en favori ou s'envoie à une collègue.
 */
import type { Reseau } from "@myc/planner-prisma";
import { Loader2, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import {
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE,
} from "@planner/components/commun/styles-formulaire";
import {
  aDesFiltres,
  adresseListe,
  LIBELLES_PERIODE,
  PERIODES,
  type CriteresListe,
  type Periode,
} from "@planner/components/publications/onglets";
import { LIBELLES_ETAT } from "@planner/lib/publications/etat";
import { LISTE_RESEAUX, RESEAUX } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export interface FiltresListeProps {
  criteres: CriteresListe;
  /** Clients proposés dans le filtre. */
  marques: readonly { id: string; nom: string }[];
}

/** Délai après la dernière frappe avant de lancer la recherche. */
const DELAI_RECHERCHE = 400;

export function FiltresListe({ criteres, marques }: FiltresListeProps) {
  const id = useId();
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [recherche, setRecherche] = useState(criteres.q);
  // Recherche connue de l'adresse, et celle qu'on vient d'y envoyer : si
  // l'adresse change autrement (lien « Effacer les filtres », retour arrière),
  // le champ la suit ; sinon la frappe en cours n'est jamais écrasée.
  const [connue, setConnue] = useState(criteres.q);
  const [envoyee, setEnvoyee] = useState(criteres.q);
  if (criteres.q !== connue) {
    setConnue(criteres.q);
    if (criteres.q !== envoyee) setRecherche(criteres.q);
  }
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (minuteur.current) clearTimeout(minuteur.current);
    },
    [],
  );

  function appliquer(changement: Partial<CriteresListe>) {
    if (minuteur.current) clearTimeout(minuteur.current);
    // Un filtre qui change ramène à la première page.
    const suivants = { ...criteres, q: recherche.trim(), ...changement, page: 1 };
    setEnvoyee(suivants.q);
    demarrer(() => router.replace(adresseListe(suivants), { scroll: false }));
  }

  function saisirRecherche(valeur: string) {
    setRecherche(valeur);
    if (minuteur.current) clearTimeout(minuteur.current);
    minuteur.current = setTimeout(() => {
      setEnvoyee(valeur.trim());
      const adresse = adresseListe({ ...criteres, q: valeur.trim(), page: 1 });
      demarrer(() => router.replace(adresse, { scroll: false }));
    }, DELAI_RECHERCHE);
  }

  const clientConnu = criteres.client === null || marques.some((m) => m.id === criteres.client);

  return (
    <form
      role="search"
      aria-label="Filtrer les publications"
      aria-busy={enCours}
      className="rounded-[16px] border border-border bg-card p-3.5 sm:p-4"
      onSubmit={(evenement) => {
        evenement.preventDefault();
        appliquer({ q: recherche.trim() });
      }}
    >
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="min-w-0 sm:col-span-2 xl:col-span-1">
          <label htmlFor={`${id}-q`} className={CLASSE_LIBELLE}>
            Chercher
          </label>
          <div className="relative">
            {enCours ? (
              <Loader2
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
              />
            ) : (
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              />
            )}
            <input
              id={`${id}-q`}
              type="search"
              value={recherche}
              onChange={(e) => saisirRecherche(e.target.value)}
              placeholder="Un mot du texte, un libellé, un client"
              autoComplete="off"
              maxLength={100}
              className={cn(CLASSE_CHAMP, "pl-9")}
            />
          </div>
        </div>

        <div className="min-w-0">
          <label htmlFor={`${id}-client`} className={CLASSE_LIBELLE}>
            Client
          </label>
          <select
            id={`${id}-client`}
            value={criteres.client ?? ""}
            onChange={(e) => appliquer({ client: e.target.value || null })}
            className={CLASSE_LISTE}
          >
            <option value="">Tous les clients</option>
            {!clientConnu && criteres.client && <option value={criteres.client}>Client choisi</option>}
            {marques.map((marque) => (
              <option key={marque.id} value={marque.id}>
                {marque.nom}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-0">
          <label htmlFor={`${id}-reseau`} className={CLASSE_LIBELLE}>
            Réseau
          </label>
          <select
            id={`${id}-reseau`}
            value={criteres.reseau ?? ""}
            onChange={(e) => appliquer({ reseau: (e.target.value || null) as Reseau | null })}
            className={CLASSE_LISTE}
          >
            <option value="">Tous les réseaux</option>
            {LISTE_RESEAUX.map((reseau) => (
              <option key={reseau} value={reseau}>
                {RESEAUX[reseau].libelle}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-0 sm:col-span-2 xl:col-span-1">
          <label htmlFor={`${id}-periode`} className={CLASSE_LIBELLE}>
            Période
          </label>
          <select
            id={`${id}-periode`}
            value={criteres.periode}
            onChange={(e) => appliquer({ periode: e.target.value as Periode, du: null, au: null })}
            className={CLASSE_LISTE}
          >
            {PERIODES.map((periode) => (
              <option key={periode} value={periode}>
                {LIBELLES_PERIODE[periode]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {criteres.periode === "dates" && (
        <div className="mt-3 grid min-w-0 gap-3 sm:max-w-md sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${id}-du`} className={CLASSE_LIBELLE}>
              Du
            </label>
            <input
              id={`${id}-du`}
              type="date"
              value={criteres.du ?? ""}
              max={criteres.au ?? undefined}
              onChange={(e) => appliquer({ du: e.target.value || null })}
              className={CLASSE_CHAMP}
            />
          </div>
          <div className="min-w-0">
            <label htmlFor={`${id}-au`} className={CLASSE_LIBELLE}>
              Au
            </label>
            <input
              id={`${id}-au`}
              type="date"
              value={criteres.au ?? ""}
              min={criteres.du ?? undefined}
              onChange={(e) => appliquer({ au: e.target.value || null })}
              className={CLASSE_CHAMP}
            />
          </div>
        </div>
      )}

      {criteres.etats.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          <span className="font-bold text-foreground">
            {criteres.etats.length > 1 ? "États affichés :" : "État affiché :"}
          </span>
          {criteres.etats.map((etat) => (
            <Link
              key={etat}
              href={adresseListe({ ...criteres, etats: criteres.etats.filter((e) => e !== etat), page: 1 })}
              scroll={false}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-navy-50 px-3 text-[13px] font-bold text-foreground outline-none hover:bg-navy-100 focus-visible:ring-4 focus-visible:ring-navy-100"
            >
              {LIBELLES_ETAT[etat]}
              <X aria-hidden="true" className="size-3.5" />
              <span className="sr-only">: retirer ce filtre</span>
            </Link>
          ))}
        </p>
      )}

      {aDesFiltres(criteres) && (
        <div className="mt-3">
          <Link
            href={adresseListe({ onglet: criteres.onglet })}
            onClick={() => {
              if (minuteur.current) clearTimeout(minuteur.current);
              setRecherche("");
              setEnvoyee("");
            }}
            scroll={false}
            className="-ml-2 inline-flex min-h-10 items-center gap-1.5 rounded-[10px] px-2 text-[13px] font-bold text-info-700 outline-none hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            <X aria-hidden="true" className="size-4" />
            Effacer les filtres
          </Link>
        </div>
      )}
    </form>
  );
}
