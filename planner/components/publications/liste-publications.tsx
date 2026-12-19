"use client";

/**
 * Liste des publications : un tableau sur ordinateur, des cartes sur
 * téléphone, avec sélection multiple et barre d'actions groupées (envoyer en
 * validation, programmer, annuler, supprimer).
 *
 * Après une action groupée, un compte rendu dit ce qui a réussi et, pour
 * chaque publication refusée, pourquoi.
 */
import { Ban, CalendarClock, CircleAlert, CircleCheck, Loader2, Send, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { appliquerActionGroupee } from "@/app/(app)/planner/publications/actions";
import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { BadgeStatut } from "@planner/components/commun/badge-statut";
import { CartePublication } from "@planner/components/commun/carte-publication";
import { useEcranActuel } from "@planner/components/commun/ecran-actuel";
import { Encart } from "@planner/components/commun/encart";
import { PastillesReseaux } from "@planner/components/commun/pastille-reseau";
import { DialogueConfirmation } from "@planner/components/publications/dialogues";
import {
  compteRendu,
  LIBELLES_ACTION_GROUPEE,
  type ActionGroupee,
  type CompteRendu,
} from "@planner/components/publications/textes";
import { Button } from "@planner/components/ui/button";
import { FUSEAU_PAR_DEFAUT } from "@planner/lib/constants";
import { formatDansFuseau, villeDuFuseau } from "@planner/lib/dates";
import { pluriel } from "@planner/lib/format";
import { nomPublication } from "@planner/lib/publications/nom";
import { lienPublication } from "@planner/lib/publications/retour";
import type { PublicationVue } from "@planner/lib/publications/vues";
import { cn } from "@planner/lib/utils";

const ICONES_ACTION = {
  validation: Send,
  programmer: CalendarClock,
  annuler: Ban,
  supprimer: Trash2,
} as const;

const EN_COURS: Record<ActionGroupee, string> = {
  validation: "Envoi…",
  programmer: "Programmation…",
  annuler: "Annulation…",
  supprimer: "Suppression…",
};

function extrait(publication: PublicationVue): string {
  return publication.texte.replace(/\s+/g, " ").trim();
}

function CaseACocher({
  coche,
  indetermine = false,
  onChange,
  libelle,
  disabled,
}: {
  coche: boolean;
  indetermine?: boolean;
  onChange(coche: boolean): void;
  libelle: string;
  disabled?: boolean;
}) {
  return (
    <label className="relative z-10 inline-flex size-10 cursor-pointer items-center justify-center rounded-[10px] has-focus-visible:ring-4 has-focus-visible:ring-navy-100 hover:bg-navy-50">
      <input
        type="checkbox"
        checked={coche}
        ref={(element) => {
          if (element) element.indeterminate = indetermine;
        }}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        aria-label={libelle}
        className="size-[18px] cursor-pointer accent-navy-700 outline-none"
      />
    </label>
  );
}

export function ListePublications({ publications }: { publications: readonly PublicationVue[] }) {
  const ecran = useEcranActuel();
  const [choisies, setChoisies] = useState<ReadonlySet<string>>(new Set());
  const [enCours, demarrer] = useTransition();
  const [action, setAction] = useState<ActionGroupee | null>(null);
  const [aConfirmer, setAConfirmer] = useState<"annuler" | "supprimer" | null>(null);
  const [rendu, setRendu] = useState<(CompteRendu & { action: ActionGroupee }) | null>(null);
  const [panne, setPanne] = useState<string | null>(null);

  // Seules les publications encore à l'écran comptent (la liste change après une action).
  const selection = publications.filter((p) => choisies.has(p.id)).map((p) => p.id);
  const toutCoche = selection.length > 0 && selection.length === publications.length;

  function basculer(id: string, coche: boolean) {
    setChoisies((avant) => {
      const apres = new Set(avant);
      if (coche) apres.add(id);
      else apres.delete(id);
      return apres;
    });
  }

  function appliquer(voulue: ActionGroupee) {
    if (selection.length === 0 || enCours) return;
    const noms = new Map(publications.map((p) => [p.id, nomPublication(p, 70)]));
    setAction(voulue);
    setPanne(null);
    setRendu(null);
    demarrer(async () => {
      const resultat = await appliquerActionGroupee({ action: voulue, ids: selection });
      setAConfirmer(null);
      setAction(null);
      if (!resultat.ok) {
        setPanne(resultat.erreur);
        toast.error(resultat.erreur);
        return;
      }
      const compte = compteRendu(voulue, resultat.resultats, noms);
      setRendu({ ...compte, action: voulue });
      // Ce qui a été refusé reste coché : on voit tout de suite de quoi il s'agit.
      setChoisies(new Set(compte.refus.map((r) => r.id)));
      if (compte.refus.length === 0) toast.success(compte.resume);
      else if (compte.nbReussies === 0) {
        // Un seul refus : la raison tient dans le message, inutile d'aller la chercher en haut de la liste.
        const seul = compte.refus.length === 1 ? compte.refus[0] : undefined;
        toast.error(seul ? `${seul.nom} : ${seul.raison}` : compte.resume);
      }
      else toast.warning(`${compte.resume} ${pluriel(compte.refus.length, "refus", "refus")}.`);
    });
  }

  return (
    <div className={cn("min-w-0 space-y-4", selection.length > 0 && "pb-28 md:pb-20")}>
      {/* Compte rendu de la dernière action groupée */}
      <div aria-live="polite">
        {panne && (
          <Encart teinte="rouge" icone={CircleAlert} alerte>
            <p className="font-bold">{panne}</p>
          </Encart>
        )}
        {rendu && (
          <Encart
            teinte={rendu.refus.length === 0 ? "vert" : rendu.nbReussies === 0 ? "rouge" : "or"}
            icone={rendu.refus.length === 0 ? CircleCheck : CircleAlert}
            titre={rendu.resume}
          >
            {rendu.refus.length > 0 && (
              <>
                <p className="font-semibold">
                  {rendu.refus.length > 1
                    ? `${rendu.refus.length} publications n'ont pas été traitées :`
                    : "Une publication n'a pas été traitée :"}
                </p>
                <ul className="list-disc space-y-1 pl-4">
                  {rendu.refus.map((refus) => (
                    <li key={refus.id}>
                      <Link
                        href={lienPublication(refus.id, ecran)}
                        className="font-bold underline underline-offset-2"
                      >
                        {refus.nom}
                      </Link>{" "}
                      : {refus.raison}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <button
              type="button"
              onClick={() => setRendu(null)}
              className="-ml-1.5 inline-flex min-h-10 items-center gap-1 rounded-[10px] px-1.5 text-[13px] font-bold text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
            >
              <X aria-hidden="true" className="size-3.5" />
              Fermer ce message
            </button>
          </Encart>
        )}
      </div>

      {/* Tableau (à partir de 768 px) */}
      <div className="hidden overflow-hidden rounded-[16px] border border-border bg-card md:block">
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <caption className="sr-only">Publications</caption>
          <thead>
            <tr className="border-b border-border bg-navy-50/60 text-xs font-bold text-muted-foreground">
              <th scope="col" className="w-12 px-1 py-1">
                <CaseACocher
                  coche={toutCoche}
                  indetermine={selection.length > 0 && !toutCoche}
                  onChange={(coche) =>
                    setChoisies(coche ? new Set(publications.map((p) => p.id)) : new Set())
                  }
                  libelle="Tout sélectionner sur cette page"
                  disabled={enCours}
                />
              </th>
              <th scope="col" className="w-[25%] px-3 py-2.5">
                Client
              </th>
              <th scope="col" className="px-3 py-2.5">
                Publication
              </th>
              <th scope="col" className="w-[92px] px-3 py-2.5">
                Réseaux
              </th>
              <th scope="col" className="w-[148px] px-3 py-2.5">
                Date
              </th>
              <th scope="col" className="w-[236px] px-3 py-2.5">
                État
              </th>
            </tr>
          </thead>
          <tbody>
            {publications.map((publication) => {
              const nom = nomPublication(publication, 90);
              const titre = (publication.titre ?? "").trim();
              const texte = extrait(publication);
              const coche = choisies.has(publication.id);
              return (
                <tr
                  key={publication.id}
                  className={cn(
                    "relative border-b border-border transition-colors last:border-b-0 focus-within:bg-navy-50/70 hover:bg-navy-50/70",
                    coche && "bg-navy-50",
                    publication.statut === "ANNULE" && "text-muted-foreground",
                  )}
                >
                  <td className="px-1 py-1 align-middle">
                    <CaseACocher
                      coche={coche}
                      onChange={(valeur) => basculer(publication.id, valeur)}
                      libelle={`Sélectionner « ${nom} »`}
                      disabled={enCours}
                    />
                  </td>
                  <td className="px-3 py-2.5 align-middle">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <AvatarMarque marque={publication.marque} taille={30} />
                      <span className="min-w-0 truncate font-bold text-foreground">
                        {publication.marque.nom}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-2.5 align-middle">
                    <Link
                      href={lienPublication(publication.id, ecran)}
                      className="block min-w-0 rounded-[6px] outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2 focus-visible:ring-navy-700"
                    >
                      <span
                        className={cn(
                          "block truncate font-bold text-foreground",
                          publication.statut === "ANNULE" && "line-through",
                          !titre && !texte && "font-medium text-muted-foreground italic",
                        )}
                      >
                        {titre || texte || "Publication sans titre"}
                      </span>
                      {titre && texte && (
                        <span className="block truncate text-[13px] text-muted-foreground">
                          {texte}
                        </span>
                      )}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 align-middle">
                    {publication.cibles.length > 0 ? (
                      <PastillesReseaux reseaux={publication.cibles.map((c) => c.reseau)} max={3} />
                    ) : (
                      <span className="text-xs text-muted-foreground">Aucun</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-middle text-[13px] tabular-nums">
                    {publication.dateProgrammee ? (
                      <time dateTime={publication.dateProgrammee}>
                        <span className="block font-bold text-foreground">
                          {formatDansFuseau(
                            new Date(publication.dateProgrammee),
                            publication.fuseau,
                            "EEE d MMM yyyy",
                          )}
                        </span>
                        <span className="block text-muted-foreground">
                          {formatDansFuseau(
                            new Date(publication.dateProgrammee),
                            publication.fuseau,
                            "HH:mm",
                          )}
                          {publication.fuseau !== FUSEAU_PAR_DEFAUT &&
                            ` (${villeDuFuseau(publication.fuseau)})`}
                        </span>
                      </time>
                    ) : (
                      <span className="text-muted-foreground">Sans date</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-middle">
                    <BadgeStatut etat={publication.etat} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Cartes (téléphone) */}
      <ul className="space-y-3 md:hidden" aria-label="Publications">
        {publications.map((publication) => {
          const coche = choisies.has(publication.id);
          return (
            <li key={publication.id}>
              <CartePublication
                publication={publication}
                href={lienPublication(publication.id, ecran)}
                className={cn(coche && "border-navy-700 bg-navy-50")}
                actions={
                  <label className="inline-flex min-h-10 cursor-pointer items-center gap-2.5 text-[13px] font-bold text-foreground">
                    <input
                      type="checkbox"
                      checked={coche}
                      onChange={(e) => basculer(publication.id, e.target.checked)}
                      disabled={enCours}
                      className="size-[18px] accent-navy-700"
                    />
                    {coche ? "Sélectionnée" : "Sélectionner"}
                    <span className="sr-only"> « {nomPublication(publication, 60)} »</span>
                  </label>
                }
              />
            </li>
          );
        })}
      </ul>

      {/* Barre d'actions groupées */}
      {selection.length > 0 && (
        <div
          role="region"
          aria-label="Actions sur la sélection"
          className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 z-40 w-[min(calc(100vw-1.5rem),46rem)] -translate-x-1/2 rounded-[16px] border border-border-strong bg-card p-2.5 shadow-arena-lg md:bottom-5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto px-1.5 text-sm font-extrabold text-foreground" role="status">
              {selection.length > 1
                ? `${selection.length} sélectionnées`
                : "1 sélectionnée"}
            </p>
            <button
              type="button"
              onClick={() => setChoisies(new Set())}
              disabled={enCours}
              className="inline-flex min-h-10 items-center rounded-[10px] px-2 text-[13px] font-bold text-muted-foreground outline-none hover:bg-navy-50 hover:text-foreground focus-visible:ring-4 focus-visible:ring-navy-100 disabled:opacity-50"
            >
              Tout désélectionner
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {(["validation", "programmer", "annuler", "supprimer"] as const).map((voulue) => {
              const Icone = ICONES_ACTION[voulue];
              const actif = enCours && action === voulue;
              const destructif = voulue === "annuler" || voulue === "supprimer";
              return (
                <Button
                  key={voulue}
                  type="button"
                  variant={destructif ? "destructive" : voulue === "validation" ? "default" : "outline"}
                  size="lg"
                  disabled={enCours}
                  onClick={() => (destructif ? setAConfirmer(voulue) : appliquer(voulue))}
                  className="min-w-0 px-3 sm:px-[18px]"
                >
                  {actif ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <Icone aria-hidden="true" />
                  )}
                  {actif ? (
                    <span className="truncate">{EN_COURS[voulue]}</span>
                  ) : voulue === "validation" ? (
                    // Libellé court sur téléphone, où deux boutons partagent la largeur.
                    <>
                      <span aria-hidden="true" className="truncate sm:hidden">
                        En validation
                      </span>
                      <span className="sr-only sm:not-sr-only sm:truncate">
                        {LIBELLES_ACTION_GROUPEE.validation}
                      </span>
                    </>
                  ) : (
                    <span className="truncate">{LIBELLES_ACTION_GROUPEE[voulue]}</span>
                  )}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      <DialogueConfirmation
        ouvert={aConfirmer === "annuler"}
        onFermer={() => setAConfirmer(null)}
        titre={
          selection.length > 1
            ? `Annuler ${selection.length} publications ?`
            : "Annuler cette publication ?"
        }
        libelleConfirmer="Annuler la sélection"
        libelleEnCours="Annulation…"
        libelleRetour="Ne pas annuler"
        destructif
        enCours={enCours}
        onConfirmer={() => appliquer("annuler")}
      >
        <p>
          {selection.length > 1 ? "Elles ne partiront pas." : "Elle ne partira pas."} Le contenu est
          gardé : une publication dont rien n&apos;est parti peut redevenir un brouillon.
        </p>
        <p>Ce qui est déjà en ligne le reste.</p>
      </DialogueConfirmation>

      <DialogueConfirmation
        ouvert={aConfirmer === "supprimer"}
        onFermer={() => setAConfirmer(null)}
        titre={
          selection.length > 1
            ? `Supprimer ${selection.length} publications ?`
            : "Supprimer cette publication ?"
        }
        libelleConfirmer="Supprimer définitivement"
        libelleEnCours="Suppression…"
        libelleRetour="Garder"
        destructif
        enCours={enCours}
        onConfirmer={() => appliquer("supprimer")}
      >
        <p>
          Texte, réglages, commentaires et historique seront perdus pour de bon. Les médias restent
          dans la médiathèque.
        </p>
        <p>Une publication déjà partie, même en échec, ne se supprime pas : elle sera gardée.</p>
      </DialogueConfirmation>
    </div>
  );
}
