"use client";

/**
 * Fenêtre « Choisir des médias » du sélecteur de l'éditeur : la médiathèque
 * du client (filtres, recherche), une sélection multiple qui respecte le
 * nombre maximal et les types permis, et une zone d'envoi : un fichier ajouté
 * ici est sélectionné aussitôt.
 *
 * À monter seulement quand la fenêtre est ouverte : elle repart de zéro à
 * chaque ouverture.
 */
import type { TypeMedia } from "@myc/planner-prisma";
import { Check, Images, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { listerMediasAction } from "@/app/(app)/planner/medias/actions";
import { Encart } from "@planner/components/commun/encart";
import { MiniatureMedia } from "@planner/components/commun/miniature-media";
import { CLASSE_CHAMP } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { Skeleton } from "@planner/components/ui/skeleton";
import { pluriel } from "@planner/lib/format";
import { phraseFormats, TYPES_MEDIA } from "@planner/lib/medias/regles";
import { versMediaVue, type ModeStockage } from "@planner/lib/medias/vues";
import type { MediaVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

import { resumeMedia } from "./details";
import { FileEnvois } from "./file-envois";
import { useEnvois } from "./use-envois";
import { ChampFichiers, ZoneDepot, type ChampFichiersRef } from "./zone-depot";

const LIBELLES_ONGLET: Record<TypeMedia, string> = { IMAGE: "Images", VIDEO: "Vidéos", DOCUMENT: "Documents" };
const DELAI_RECHERCHE_MS = 350;

interface Requete {
  type: TypeMedia | null;
  recherche: string;
  page: number;
  /** Change pour relancer la même requête (bouton « Réessayer »). */
  essai: number;
}

export function ChoixMedias({
  marqueId,
  dejaChoisis,
  max,
  types,
  surFermeture,
  surValidation,
}: {
  marqueId: string;
  /** Médias déjà dans la publication : montrés, mais plus sélectionnables. */
  dejaChoisis: readonly MediaVue[];
  max?: number;
  types?: readonly TypeMedia[];
  surFermeture(): void;
  /** Médias à ajouter, dans l'ordre où ils ont été choisis. */
  surValidation(ajouts: MediaVue[]): void;
}) {
  const idRecherche = useId();
  const champ = useRef<ChampFichiersRef>(null);

  const typesPermis = TYPES_MEDIA.filter((t) => !types || types.length === 0 || types.includes(t));
  const places = max === undefined ? Number.POSITIVE_INFINITY : Math.max(0, max - dejaChoisis.length);
  const idsDejaChoisis = new Set(dejaChoisis.map((m) => m.id));

  const [requete, setRequete] = useState<Requete>({ type: null, recherche: "", page: 1, essai: 0 });
  const [saisie, setSaisie] = useState("");
  const [medias, setMedias] = useState<MediaVue[]>([]);
  const [total, setTotal] = useState(0);
  const [nbPages, setNbPages] = useState(1);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState<string | null>(null);
  const [mode, setMode] = useState<ModeStockage>("local");
  const [selection, setSelection] = useState<MediaVue[]>([]);

  // Chargement de la page demandée ; la page 1 remplace la liste, les suivantes la prolongent.
  useEffect(() => {
    let actif = true;
    void listerMediasAction({
      marqueId,
      type: requete.type,
      types: typesPermis,
      recherche: requete.recherche,
      page: requete.page,
    }).then((reponse) => {
      if (!actif) return;
      setChargement(false);
      if (!reponse.ok) {
        setErreur(reponse.erreur);
        return;
      }
      setErreur(null);
      setMode(reponse.mode);
      setTotal(reponse.page.total);
      setNbPages(reponse.page.nbPages);
      const recus = reponse.page.medias.map(versMediaVue);
      setMedias((avant) => {
        if (requete.page === 1) return recus;
        const connus = new Set(avant.map((m) => m.id));
        return [...avant, ...recus.filter((m) => !connus.has(m.id))];
      });
    });
    return () => {
      actif = false;
    };
    // `typesPermis` est recalculé à chaque rendu : sa valeur ne change pas tant que `types` ne change pas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marqueId, requete, types?.join(",")]);

  // Recherche : la saisie part après une courte pause.
  useEffect(() => {
    const voulue = saisie.trim();
    if (voulue === requete.recherche) return;
    const minuterie = setTimeout(() => {
      setChargement(true);
      setRequete((r) => ({ ...r, recherche: voulue, page: 1 }));
    }, DELAI_RECHERCHE_MS);
    return () => clearTimeout(minuterie);
  }, [saisie, requete.recherche]);

  function basculer(media: MediaVue) {
    setSelection((avant) => {
      if (avant.some((m) => m.id === media.id)) return avant.filter((m) => m.id !== media.id);
      // Une seule place : choisir un autre média remplace le premier.
      if (places === 1) return [media];
      return avant.length < places ? [...avant, media] : avant;
    });
  }

  const file = useEnvois({
    mode,
    types: typesPermis,
    surAjout: (media) => {
      // Le fichier envoyé apparaît en tête et se retrouve sélectionné s'il reste de la place.
      setMedias((avant) => [media, ...avant.filter((m) => m.id !== media.id)]);
      setTotal((n) => n + 1);
      setSelection((avant) => {
        if (avant.some((m) => m.id === media.id)) return avant;
        if (places === 1) return [media];
        return avant.length < places ? [...avant, media] : avant;
      });
    },
  });

  const complet = selection.length >= places;
  const rangs = new Map(selection.map((m, i) => [m.id, i + 1]));
  const vide = !chargement && !erreur && medias.length === 0;
  const filtre = Boolean(requete.type || requete.recherche);

  let etatSelection: string;
  if (places === 0) etatSelection = "Le nombre maximal de médias est déjà atteint pour cette publication.";
  else if (selection.length === 0) {
    etatSelection =
      max === undefined ? "Aucun média sélectionné" : `Aucun média sélectionné · ${places} au plus`;
  } else {
    etatSelection = `${pluriel(selection.length, "média sélectionné", "médias sélectionnés")}${
      max === undefined ? "" : complet ? " · maximum atteint" : ` · encore ${places - selection.length} possible${places - selection.length > 1 ? "s" : ""}`
    }`;
  }

  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && surFermeture()}>
      <DialogContent className="flex max-h-[calc(100dvh-1.5rem)] flex-col gap-4 overflow-hidden rounded-[20px] p-0 sm:max-w-3xl">
        <DialogHeader className="shrink-0 px-5 pt-5 pr-12 sm:px-6 sm:pt-6">
          <DialogTitle className="font-display text-lg leading-snug font-extrabold tracking-[-0.01em]">
            Choisir des médias
          </DialogTitle>
          <DialogDescription>
            Sélectionne des fichiers de la médiathèque de ce client, ou ajoutes-en un nouveau.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pb-1 sm:px-6">
          <ChampFichiers ref={champ} types={typesPermis} surFichiers={(fichiers) => file.ajouter(fichiers, marqueId)} />
          <ZoneDepot
            compacte
            types={typesPermis}
            libelleBouton="Ajouter un fichier"
            surFichiers={(fichiers) => file.ajouter(fichiers, marqueId)}
            surParcourir={() => champ.current?.ouvrir()}
          />
          <FileEnvois file={file} />

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {typesPermis.length > 1 && (
              <div role="group" aria-label="Type de fichier" className="flex w-full items-center gap-1 rounded-[14px] bg-navy-50 p-1 sm:inline-flex sm:w-auto">
                {[null, ...typesPermis].map((type) => {
                  const actif = requete.type === type;
                  return (
                    <button
                      key={type ?? "tous"}
                      type="button"
                      aria-pressed={actif}
                      onClick={() => {
                        if (actif) return;
                        setChargement(true);
                        setRequete((r) => ({ ...r, type, page: 1 }));
                      }}
                      className={cn(
                        "inline-flex h-10 min-w-0 flex-1 items-center justify-center rounded-[10px] px-1.5 text-[13px] font-bold whitespace-nowrap transition-colors outline-none focus-visible:ring-4 focus-visible:ring-navy-100 sm:flex-none sm:px-3 sm:text-sm",
                        actif
                          ? "bg-card text-foreground shadow-[0_1px_2px_rgba(14,25,54,0.08)]"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {type ? LIBELLES_ONGLET[type] : "Tous"}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="relative min-w-0 sm:w-64">
              <label htmlFor={idRecherche} className="sr-only">
                Chercher un fichier par son nom
              </label>
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-muted-foreground" />
              <input
                id={idRecherche}
                type="search"
                value={saisie}
                onChange={(evenement) => setSaisie(evenement.target.value)}
                placeholder="Chercher par nom"
                maxLength={120}
                autoComplete="off"
                className={cn(CLASSE_CHAMP, "pl-10")}
              />
            </div>
          </div>

          {erreur ? (
            <Encart teinte="rouge" alerte>
              <p>{erreur}</p>
              <Button
                type="button"
                variant="outline"
                className="mt-1 h-10"
                onClick={() => {
                  setChargement(true);
                  setErreur(null);
                  setRequete((r) => ({ ...r, essai: r.essai + 1 }));
                }}
              >
                Réessayer
              </Button>
            </Encart>
          ) : chargement && medias.length === 0 ? (
            <div role="status" aria-label="Chargement de la médiathèque" className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
              {Array.from({ length: 10 }, (_, i) => (
                <Skeleton key={i} className="aspect-square w-full rounded-[12px]" />
              ))}
            </div>
          ) : vide ? (
            <div className="flex flex-col items-center gap-2 rounded-[16px] border border-dashed border-border-strong px-4 py-8 text-center">
              <Images aria-hidden="true" className="size-7 text-mail-700" />
              <p className="font-display text-base font-extrabold text-foreground">
                {filtre ? "Aucun fichier ne correspond" : "Aucun fichier pour ce client"}
              </p>
              <p className="max-w-sm text-[13px] text-muted-foreground">
                {filtre
                  ? "Essaie un autre mot ou un autre type de fichier."
                  : `Ajoute le premier : ${phraseFormats(typesPermis)}.`}
              </p>
              {filtre ? (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-1 h-10"
                  onClick={() => {
                    setSaisie("");
                    setChargement(true);
                    setRequete((r) => ({ ...r, type: null, recherche: "", page: 1 }));
                  }}
                >
                  Retirer les filtres
                </Button>
              ) : (
                <Button type="button" variant="outline" className="mt-1 h-10" onClick={() => champ.current?.ouvrir()}>
                  Ajouter un fichier
                </Button>
              )}
            </div>
          ) : (
            <>
              <ul
                aria-label="Fichiers de la médiathèque"
                aria-busy={chargement}
                className={cn(
                  "grid grid-cols-3 gap-2.5 transition-opacity sm:grid-cols-4 md:grid-cols-5",
                  chargement && "opacity-60",
                )}
              >
                {medias.map((media) => {
                  const dejaLa = idsDejaChoisis.has(media.id);
                  const rang = rangs.get(media.id);
                  const bloque = dejaLa || (rang === undefined && complet && places !== 1);
                  return (
                    <li key={media.id} className="min-w-0">
                      <button
                        type="button"
                        aria-pressed={rang !== undefined}
                        aria-label={`${media.nom}${dejaLa ? ", déjà dans la publication" : ""}`}
                        disabled={bloque}
                        onClick={() => basculer(media)}
                        className={cn(
                          "group relative flex w-full min-w-0 flex-col gap-1.5 rounded-[14px] border bg-card p-1.5 text-left transition-colors outline-none focus-visible:ring-4 focus-visible:ring-navy-100",
                          rang !== undefined
                            ? "border-navy-700 ring-2 ring-navy-700"
                            : "border-border hover:border-border-strong",
                          bloque && "cursor-not-allowed opacity-50",
                        )}
                      >
                        <MiniatureMedia
                          media={media}
                          tailles="(min-width: 768px) 140px, 30vw"
                          className="aspect-square w-full rounded-[10px]"
                        />
                        {rang !== undefined && (
                          <span
                            aria-hidden="true"
                            className="absolute top-2.5 right-2.5 flex size-6 items-center justify-center rounded-full bg-navy-700 text-[11px] font-extrabold text-white tabular-nums shadow-[0_1px_2px_rgba(14,25,54,0.3)]"
                          >
                            {places === 1 ? <Check className="size-3.5" strokeWidth={3} /> : rang}
                          </span>
                        )}
                        <span className="min-w-0 px-0.5 pb-0.5">
                          <span className="block truncate text-xs font-bold text-foreground" title={media.nom}>
                            {media.nom}
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
                            {dejaLa ? "Déjà dans la publication" : resumeMedia(media)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {requete.page < nbPages && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 self-center"
                  disabled={chargement}
                  onClick={() => {
                    setChargement(true);
                    setRequete((r) => ({ ...r, page: r.page + 1 }));
                  }}
                >
                  {chargement ? "Chargement…" : `Afficher plus (${medias.length} sur ${total})`}
                </Button>
              )}
            </>
          )}
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 flex-col gap-3 sm:items-center rounded-b-[20px] px-5 py-4 sm:justify-between sm:px-6">
          <p role="status" aria-live="polite" className="min-w-0 text-[13px] font-bold text-foreground sm:flex-1">
            {etatSelection}
          </p>
          <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row">
            <Button type="button" size="lg" variant="outline" onClick={surFermeture}>
              Annuler
            </Button>
            <Button
              type="button"
              size="lg"
              disabled={selection.length === 0 || file.actif}
              onClick={() => surValidation(selection)}
            >
              {file.actif
                ? "Envoi en cours…"
                : selection.length > 1
                  ? `Ajouter ${selection.length} médias`
                  : "Ajouter à la publication"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
