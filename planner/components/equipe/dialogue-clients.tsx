"use client";

import type { DroitClient } from "@myc/planner-prisma";
import { Loader2, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";

import { definirClientsDuContact, definirClientsDuMembre } from "@/app/(app)/planner/equipe/actions";
import { Encart } from "@planner/components/commun/encart";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_LISTE_PETITE,
} from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { pluriel } from "@planner/lib/format";
import { LIBELLES_DROIT_COURT } from "@planner/lib/marques/regles";
import { cn } from "@planner/lib/utils";

export interface ClientAChoisir {
  id: string;
  nom: string;
  /** Client archivé déjà attribué : il reste dans la liste pour pouvoir le retirer. */
  archive?: boolean;
}

export interface CompteDesClients {
  id: string;
  nom: string;
  role: "COLLABORATEUR" | "CLIENT";
  toutesLesMarques: boolean;
  marques: { id: string; droit: DroitClient }[];
}

const DROITS: readonly DroitClient[] = ["VALIDATION", "LECTURE"];
const DROIT_PAR_DEFAUT: DroitClient = "VALIDATION";
/** En dessous, la liste se lit d'un coup d'œil : pas de champ de recherche. */
const SEUIL_RECHERCHE = 8;

const CARTE_CHOIX =
  "flex min-h-11 cursor-pointer items-start gap-3 rounded-[12px] border border-border-strong bg-card px-3 py-2.5 transition-colors hover:bg-navy-50 has-checked:border-navy-700 has-checked:bg-navy-50 has-focus-visible:ring-4 has-focus-visible:ring-navy-100";
const PUCE = "mt-0.5 size-[18px] shrink-0 accent-navy-700";

/** Sans accents ni majuscules, pour chercher « clemo » et trouver « Clémo ». */
function simplifier(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/**
 * Fenêtre « Clients de … » de la page « Équipe » : ajouter ou enlever des
 * clients à une personne, à tout moment.
 *
 *  - collaborateur : tous les clients, ou seulement ceux cochés ;
 *  - contact d'un client : les entreprises cochées, avec pour chacune ce qu'il
 *    peut y faire (valider ou seulement consulter).
 *
 * Rien n'est envoyé tant qu'on n'a pas cliqué « Enregistrer » ; la ligne du bas
 * dit ce qui va changer.
 */
export function DialogueClients({
  compte,
  clients,
  onFermer,
}: {
  compte: CompteDesClients;
  clients: ClientAChoisir[];
  onFermer(): void;
}) {
  const router = useRouter();
  const id = useId();
  const [enCours, lancer] = useTransition();
  const contact = compte.role === "CLIENT";

  const depart = useMemo(
    () => new Map(compte.marques.map((m) => [m.id, m.droit])),
    [compte.marques],
  );
  const [toutes, setToutes] = useState(!contact && compte.toutesLesMarques);
  const [choix, setChoix] = useState<Record<string, DroitClient>>(() =>
    Object.fromEntries(compte.marques.map((m) => [m.id, m.droit])),
  );
  const [recherche, setRecherche] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);

  const liste = useMemo(
    () => [...clients].sort((a, b) => a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" })),
    [clients],
  );
  const cherche = simplifier(recherche.trim());
  const visibles = cherche === "" ? liste : liste.filter((c) => simplifier(c.nom).includes(cherche));
  const coches = liste.filter((c) => c.id in choix).length;

  // Ce qui change par rapport à l'état enregistré.
  const ajoutes = liste.filter((c) => c.id in choix && !depart.has(c.id)).length;
  const retires = [...depart.keys()].filter((marqueId) => !(marqueId in choix)).length;
  const droitsModifies = contact
    ? [...depart].filter(([marqueId, droit]) => marqueId in choix && choix[marqueId] !== droit).length
    : 0;
  const accesChange = !contact && toutes !== compte.toutesLesMarques;
  const listeChange = ajoutes + retires + droitsModifies > 0;
  // « Tous les clients » : la liste cochée ne compte plus.
  const change = accesChange || (!toutes && listeChange);

  function basculer(marqueId: string, coche: boolean) {
    setChoix((actuel) => {
      const suivant = { ...actuel };
      if (coche) suivant[marqueId] = depart.get(marqueId) ?? DROIT_PAR_DEFAUT;
      else delete suivant[marqueId];
      return suivant;
    });
  }

  function cocherLesVisibles(coche: boolean) {
    setChoix((actuel) => {
      const suivant = { ...actuel };
      for (const client of visibles) {
        // Un client archivé ne s'ajoute pas : seul le retrait est possible.
        if (coche && !(client.id in suivant) && (!client.archive || depart.has(client.id))) {
          suivant[client.id] = depart.get(client.id) ?? DROIT_PAR_DEFAUT;
        }
        if (!coche) delete suivant[client.id];
      }
      return suivant;
    });
  }

  function resume(): string {
    if (!change) return "Aucun changement.";
    if (!contact && toutes) return "Verra tous les clients, y compris les prochains.";
    const morceaux = [
      ajoutes > 0 ? `${pluriel(ajoutes, "client ajouté", "clients ajoutés")}` : null,
      retires > 0 ? `${pluriel(retires, "client retiré", "clients retirés")}` : null,
      droitsModifies > 0 ? `${pluriel(droitsModifies, "droit modifié", "droits modifiés")}` : null,
    ].filter(Boolean);
    if (morceaux.length === 0) {
      return coches === 0
        ? "Ne verra plus aucun client."
        : `Ne verra que ${pluriel(coches, "client coché", "clients cochés")}.`;
    }
    return `À enregistrer : ${morceaux.join(", ")}.`;
  }

  function enregistrer(evenement: FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    setErreur(null);
    lancer(async () => {
      const resultat = contact
        ? await definirClientsDuContact({
            userId: compte.id,
            clients: Object.entries(choix).map(([marqueId, droit]) => ({ marqueId, droit })),
          })
        : await definirClientsDuMembre({
            userId: compte.id,
            toutesLesMarques: toutes,
            marqueIds: Object.keys(choix),
          });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        router.refresh();
        return;
      }
      toast.success(`Clients de ${compte.nom} enregistrés.`);
      router.refresh();
      onFermer();
    });
  }

  const listeClients = (
    <div>
      <div className="mb-1.5 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <p id={`${id}-titre`} className={cn(CLASSE_LIBELLE, "mb-0")}>
          {contact ? "Entreprises suivies" : "Clients attribués"}{" "}
          <span className="font-medium text-muted-foreground">
            ({coches} sur {liste.length})
          </span>
        </p>
        {liste.length > 1 && (
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="xs" onClick={() => cocherLesVisibles(true)}>
              Tout cocher
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => cocherLesVisibles(false)}>
              Tout décocher
            </Button>
          </div>
        )}
      </div>

      {liste.length > SEUIL_RECHERCHE && (
        <div className="relative mb-2">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            aria-label="Chercher un client"
            placeholder="Chercher un client"
            className={cn(CLASSE_CHAMP, "pl-9")}
          />
        </div>
      )}

      {liste.length === 0 ? (
        <Encart teinte="or">Aucun client n&apos;existe encore. Crée d&apos;abord un client.</Encart>
      ) : visibles.length === 0 ? (
        <p className="rounded-[12px] border border-border-strong bg-card px-3 py-4 text-sm text-muted-foreground">
          Aucun client ne correspond à « {recherche.trim()} ».
        </p>
      ) : (
        <ul
          aria-labelledby={`${id}-titre`}
          className="max-h-72 overflow-y-auto rounded-[12px] border border-border-strong bg-card p-1"
        >
          {visibles.map((client) => {
            const coche = client.id in choix;
            return (
              <li
                key={client.id}
                className="flex items-center gap-2 rounded-[9px] pr-1.5 hover:bg-navy-50 has-focus-visible:bg-navy-50"
              >
                <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 px-2.5 py-1.5 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={coche}
                    // Un client archivé pas encore attribué ne se coche pas.
                    disabled={client.archive && !coche && !depart.has(client.id)}
                    onChange={(e) => basculer(client.id, e.target.checked)}
                    className="size-[18px] shrink-0 accent-navy-700"
                  />
                  <span className="min-w-0 break-words">{client.nom}</span>
                  {client.archive && (
                    <span className="shrink-0 rounded-full bg-navy-100 px-2 py-0.5 text-[11px] font-bold text-navy-700">
                      archivé
                    </span>
                  )}
                </label>
                {contact && coche && (
                  <>
                    <label htmlFor={`${id}-droit-${client.id}`} className="sr-only">
                      Ce que {compte.nom} peut faire pour {client.nom}
                    </label>
                    <select
                      id={`${id}-droit-${client.id}`}
                      value={choix[client.id]}
                      onChange={(e) =>
                        setChoix((actuel) => ({ ...actuel, [client.id]: e.target.value as DroitClient }))
                      }
                      className={cn(CLASSE_LISTE_PETITE, "w-auto shrink-0")}
                    >
                      {DROITS.map((droit) => (
                        <option key={droit} value={droit}>
                          {LIBELLES_DROIT_COURT[droit]}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <Dialog
      open
      onOpenChange={(etat) => {
        if (!etat && !enCours) onFermer();
      }}
    >
      <DialogContent className="flex flex-col gap-0 overflow-hidden rounded-[20px] p-0 sm:max-w-lg">
        <form onSubmit={enregistrer} noValidate className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0 gap-1.5 p-5 pr-12 sm:p-6 sm:pr-12">
            <DialogTitle className="font-display text-xl leading-tight font-extrabold tracking-[-0.02em]">
              Clients de {compte.nom}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {contact
                ? "Coche les entreprises dont cette personne voit les publications, et choisis ce qu'elle peut y faire. Tu peux en ajouter ou en enlever à tout moment."
                : "Choisis les clients que cette personne peut voir et préparer. Tu peux en ajouter ou en enlever à tout moment."}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5 sm:px-6 sm:pb-6">
            {!contact && (
              <fieldset>
                <legend className={CLASSE_LIBELLE}>Accès aux clients</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className={CARTE_CHOIX}>
                    <input
                      type="radio"
                      name={`${id}-acces`}
                      checked={toutes}
                      onChange={() => setToutes(true)}
                      className={PUCE}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-foreground">Tous les clients</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        Y compris ceux qui arriveront plus tard.
                      </span>
                    </span>
                  </label>
                  <label className={CARTE_CHOIX}>
                    <input
                      type="radio"
                      name={`${id}-acces`}
                      checked={!toutes}
                      onChange={() => setToutes(false)}
                      className={PUCE}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-foreground">Certains clients</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        Seulement ceux que tu coches.
                      </span>
                    </span>
                  </label>
                </div>
              </fieldset>
            )}

            {(contact || !toutes) && listeClients}

            {(contact || !toutes) && coches === 0 && liste.length > 0 && (
              <p className={cn(CLASSE_AIDE, "mt-0")}>
                {contact
                  ? "Aucune entreprise cochée : cette personne ne verra plus aucune publication."
                  : "Aucun client coché : cette personne ne verra rien dans le Planner."}
              </p>
            )}

            {contact && (
              <p className={cn(CLASSE_AIDE, "mt-0")}>
                Aucun e-mail ne part. Pour prévenir la personne, utilise « Envoyer un lien
                d&apos;accès » dans le menu « … » de sa ligne.
              </p>
            )}

            {erreur && (
              <Encart teinte="rouge" alerte>
                {erreur}
              </Encart>
            )}
          </div>

          <div className="flex shrink-0 flex-col gap-3 border-t border-border bg-navy-50/60 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p
              aria-live="polite"
              className={cn(
                "text-[13px] leading-snug",
                change ? "font-bold text-foreground" : "font-medium text-muted-foreground",
              )}
            >
              {resume()}
            </p>
            <div className="flex shrink-0 flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" size="lg" onClick={onFermer} disabled={enCours}>
                Annuler
              </Button>
              <Button type="submit" size="lg" disabled={enCours || !change}>
                {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
                {enCours ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
