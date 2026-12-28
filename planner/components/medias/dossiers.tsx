"use client";

/**
 * Dossiers de la médiathèque (contrat, section 96) : fil d'Ariane, dossiers,
 * fenêtres « nommer » et « déplacer », barre des fichiers sélectionnés.
 *
 * À la souris, on glisse un fichier ou un dossier sur un autre dossier. Au
 * téléphone, on passe par « Sélectionner » puis « Déplacer ».
 */
import { ChevronRight, Ellipsis, Folder, FolderInput, FolderPlus, House, Loader2, PenLine, Plus, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { rangerMediasAction, type SaisieGesteDossier } from "@/app/(app)/planner/medias/actions";
import { CLASSE_CHAMP, CLASSE_ERREUR_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@planner/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@planner/components/ui/dropdown-menu";
import { pluriel } from "@planner/lib/format";
import { arbreDossiers, brancheDossier, cheminDossier, NOM_DOSSIER_MAX, PUBLICATION_MAX, sousDossiers, type DossierMedias, type RangementVue } from "@planner/lib/medias/dossiers-regles";
import { cn } from "@planner/lib/utils";

import { adresseMedias } from "./details";

export interface Contenu {
  medias: string[];
  dossiers: string[];
}

// ───────────────────────── Glisser vers un dossier ─────────────────────────

const TYPE_GLISSE = "application/x-myc-medias";

/** À poser sur ce qui se glisse. */
export function glisser(contenu: () => Contenu) {
  return {
    draggable: true,
    onDragStart: (evenement: DragEvent) => {
      evenement.dataTransfer.setData(TYPE_GLISSE, JSON.stringify(contenu()));
      evenement.dataTransfer.effectAllowed = "move";
    },
  };
}

function Cible({ surDepot, className, children }: { surDepot(contenu: Contenu): void; className?: string; children: ReactNode }) {
  const [survol, setSurvol] = useState(false);
  const accepte = (e: DragEvent) => e.dataTransfer.types.includes(TYPE_GLISSE);
  return (
    <div
      onDragOver={(e) => {
        if (!accepte(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setSurvol(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSurvol(false);
      }}
      onDrop={(e) => {
        if (!accepte(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setSurvol(false);
        surDepot(JSON.parse(e.dataTransfer.getData(TYPE_GLISSE)) as Contenu);
      }}
      className={cn(className, survol && "ring-4 ring-info-500/50")}
    >
      {children}
    </div>
  );
}

// ───────────────────────── Gestes ─────────────────────────

/** Envoie un geste de rangement, dit ce qui s'est passé, relit la page. */
export function useRangement() {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  function ranger(saisie: SaisieGesteDossier, reussite: string | null, options: { surReussite?(): void; surErreur?(message: string): void } = {}) {
    demarrer(async () => {
      const reponse = await rangerMediasAction(saisie).catch(() => ({ ok: false as const, erreur: "La connexion a été coupée. Réessaie." }));
      if (!reponse.ok) {
        (options.surErreur ?? toast.error)(reponse.erreur);
        return;
      }
      if (reussite) toast.success(reussite);
      options.surReussite?.();
      router.refresh();
    });
  }
  return { ranger, enCours };
}

// ───────────────────────── Fenêtres ─────────────────────────

const CLASSE_FENETRE = "gap-5 rounded-[20px] p-5 sm:max-w-md sm:p-6";
const CLASSE_PIED = "-mx-5 -mb-5 rounded-b-[20px] p-4 sm:-mx-6 sm:-mb-6 sm:px-6";
const CLASSE_TITRE = "font-display text-lg leading-snug font-extrabold tracking-[-0.01em]";

function FenetreNom({ marqueId, dossier, parent, surFermeture }: { marqueId: string; dossier: DossierMedias | null; parent: string | null; surFermeture(): void }) {
  const id = useId();
  const [nom, setNom] = useState(dossier?.nom ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const { ranger, enCours } = useRangement();
  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && surFermeture()}>
      <DialogContent className={CLASSE_FENETRE}>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            setErreur(null);
            ranger(
              dossier ? { geste: "renommer", marqueId, id: dossier.id, nom } : { geste: "creer", marqueId, nom, parent },
              dossier ? "Dossier renommé." : "Dossier créé.",
              { surReussite: surFermeture, surErreur: setErreur },
            );
          }}
        >
          <DialogHeader className="pr-8">
            <DialogTitle className={CLASSE_TITRE}>{dossier ? "Renommer le dossier" : "Nouveau dossier"}</DialogTitle>
            <DialogDescription>{dossier ? "Son contenu ne change pas." : "Par exemple : Plats, Terrasse, Équipe, Rushs de décembre."}</DialogDescription>
          </DialogHeader>
          <div>
            <label htmlFor={id} className={CLASSE_LIBELLE}>
              Nom du dossier
            </label>
            <input id={id} value={nom} onChange={(e) => setNom(e.target.value)} maxLength={NOM_DOSSIER_MAX} autoComplete="off" autoFocus aria-invalid={erreur !== null} className={CLASSE_CHAMP} />
            {erreur && (
              <p role="alert" className={CLASSE_ERREUR_CHAMP}>
                {erreur}
              </p>
            )}
          </div>
          <DialogFooter className={CLASSE_PIED}>
            <Button type="button" size="lg" variant="outline" onClick={surFermeture}>
              Annuler
            </Button>
            <Button type="submit" size="lg" disabled={enCours || !nom.trim()}>
              {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
              {dossier ? "Renommer" : "Créer le dossier"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function FenetreDeplacer({ marqueId, dossiers, contenu, surFermeture, surFin }: { marqueId: string; dossiers: readonly DossierMedias[]; contenu: Contenu; surFermeture(): void; surFin?(): void }) {
  const { ranger, enCours } = useRangement();
  // Un dossier ne va ni dans lui-même, ni dans un de ses sous-dossiers.
  const interdits = new Set(contenu.dossiers.flatMap((id) => [...brancheDossier(dossiers, id)]));
  const lignes = [{ id: null as string | null, nom: "Médiathèque", niveau: 0 }, ...arbreDossiers(dossiers).map(({ dossier, niveau }) => ({ id: dossier.id, nom: dossier.nom, niveau: niveau + 1 }))];
  const quoi = contenu.dossiers.length > 0 ? "le dossier" : pluriel(contenu.medias.length, "fichier");
  return (
    <Dialog open onOpenChange={(ouvert) => !ouvert && surFermeture()}>
      <DialogContent className={CLASSE_FENETRE}>
        <DialogHeader className="pr-8">
          <DialogTitle className={CLASSE_TITRE}>Déplacer {quoi}</DialogTitle>
          <DialogDescription>Choisis l&apos;endroit où ranger.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[50dvh] divide-y divide-border overflow-y-auto rounded-[14px] border border-border">
          {lignes.map((l) => (
            <li key={l.id ?? "racine"}>
              <button
                type="button"
                disabled={enCours || (l.id !== null && interdits.has(l.id))}
                onClick={() =>
                  ranger({ geste: "deplacer", marqueId, ...contenu, vers: l.id }, `Rangé dans « ${l.nom} ».`, {
                    surReussite: () => {
                      surFermeture();
                      surFin?.();
                    },
                  })
                }
                style={{ paddingLeft: 12 + Math.min(l.niveau, 6) * 18 }}
                className="flex min-h-12 w-full min-w-0 items-center gap-2.5 pr-3 text-left text-sm font-bold text-foreground outline-none hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100 focus-visible:ring-inset disabled:opacity-40"
              >
                {l.id === null ? <House aria-hidden="true" className="size-[18px] shrink-0 text-muted-foreground" /> : <Folder aria-hidden="true" className="size-[18px] shrink-0 text-gold-700" />}
                <span className="min-w-0 truncate">{l.nom}</span>
              </button>
            </li>
          ))}
        </ul>
        {dossiers.length === 0 && <p className="text-[13px] text-muted-foreground">Aucun dossier pour le moment : crée-en un avec « Nouveau dossier ».</p>}
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Barre et dossiers ─────────────────────────

const CLASSE_PASTILLE = "inline-flex h-11 items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold outline-none focus-visible:ring-4 focus-visible:ring-navy-100";

export function BlocDossiers({
  marque,
  rangement,
  recherche,
  selectionOuverte,
  surSelectionner,
}: {
  marque: { id: string; nom: string };
  rangement: RangementVue;
  recherche: string;
  selectionOuverte: boolean;
  surSelectionner(): void;
}) {
  const [nommer, setNommer] = useState<{ dossier: DossierMedias | null } | null>(null);
  const [aDeplacer, setADeplacer] = useState<DossierMedias | null>(null);
  const [aRetirer, setARetirer] = useState<DossierMedias | null>(null);
  const { ranger, enCours } = useRangement();
  const { dossiers, dossier, restants } = rangement;
  const chemin = cheminDossier(dossiers, dossier);
  const visibles = restants || recherche ? [] : sousDossiers(dossiers, dossier);
  const deposer = (vers: string | null, nom: string) => (contenu: Contenu) => {
    if (contenu.dossiers.length === 1 && contenu.dossiers[0] === vers) return;
    ranger({ geste: "deplacer", marqueId: marque.id, ...contenu, vers }, `Rangé dans « ${nom} ».`);
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={adresseMedias({ marqueId: marque.id })} aria-current={!restants ? "page" : undefined} className={cn(CLASSE_PASTILLE, restants ? "border-border-strong bg-card text-foreground hover:bg-navy-50" : "border-navy-700 bg-navy-700 text-white")}>
          <Folder aria-hidden="true" className="size-4" />
          Dossiers
        </Link>
        <Link
          href={adresseMedias({ marqueId: marque.id, restants: true })}
          aria-current={restants ? "page" : undefined}
          className={cn(CLASSE_PASTILLE, restants ? "border-navy-700 bg-navy-700 text-white" : "border-border-strong bg-card text-foreground hover:bg-navy-50")}
        >
          Pas encore utilisés
          <span className="tabular-nums opacity-75">{rangement.nbRestants}</span>
        </Link>
        <span className="hidden flex-1 sm:block" />
        <Button type="button" size="lg" variant="outline" aria-pressed={selectionOuverte} onClick={surSelectionner}>
          {selectionOuverte ? "Terminer" : "Sélectionner"}
        </Button>
        {!restants && (
          <Button type="button" size="lg" variant="outline" onClick={() => setNommer({ dossier: null })}>
            <FolderPlus aria-hidden="true" />
            Nouveau dossier
          </Button>
        )}
      </div>

      {restants ? (
        <p className="text-[13px] text-muted-foreground">Les photos et vidéos qui ne sont dans aucune publication, tous dossiers confondus. Sélectionne-les pour créer une publication.</p>
      ) : recherche ? (
        <p className="text-[13px] text-muted-foreground">La recherche porte sur tous les dossiers.</p>
      ) : (
        chemin.length > 0 && (
          <nav aria-label="Où je suis" className="flex min-w-0 flex-wrap items-center gap-x-0.5">
            {[{ id: null as string | null, nom: "Médiathèque" }, ...chemin].map((d, i) => (
              <span key={d.id ?? "racine"} className="flex min-w-0 items-center">
                {i > 0 && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
                <Cible surDepot={deposer(d.id, d.nom)} className="min-w-0 rounded-[10px]">
                  <Link
                    href={adresseMedias({ marqueId: marque.id, dossier: d.id })}
                    aria-current={d.id === dossier ? "page" : undefined}
                    className={cn("flex min-h-11 min-w-0 items-center rounded-[10px] px-2 text-sm font-bold outline-none hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100", d.id === dossier ? "text-foreground" : "text-info-700")}
                  >
                    <span className="truncate">{d.nom}</span>
                  </Link>
                </Cible>
              </span>
            ))}
          </nav>
        )
      )}

      {visibles.length > 0 && (
        <ul aria-label="Dossiers" aria-busy={enCours} className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4", enCours && "opacity-60")}>
          {visibles.map((d) => (
            <li key={d.id} className="min-w-0" {...glisser(() => ({ medias: [], dossiers: [d.id] }))}>
              <Cible surDepot={deposer(d.id, d.nom)} className="flex min-w-0 items-center rounded-[16px] border border-border bg-card pr-1 shadow-arena hover:border-border-strong">
                <Link
                  href={adresseMedias({ marqueId: marque.id, dossier: d.id })}
                  draggable={false}
                  className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-[16px] py-2 pl-3 outline-none focus-visible:ring-4 focus-visible:ring-navy-100"
                >
                  <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-gold-50 text-gold-700">
                    <Folder className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-extrabold text-foreground" title={d.nom}>
                      {d.nom}
                    </span>
                    <span className="block text-xs font-medium text-muted-foreground tabular-nums">{rangement.parDossier[d.id] ? pluriel(rangement.parDossier[d.id], "fichier") : "Vide"}</span>
                  </span>
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-lg" aria-label={`Actions sur le dossier ${d.nom}`} className="shrink-0 text-muted-foreground" />}>
                    <Ellipsis aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 p-1.5">
                    <DropdownMenuGroup>
                      <DropdownMenuItem className="min-h-11 gap-2.5 px-2.5 text-sm font-semibold" onClick={() => setNommer({ dossier: d })}>
                        <PenLine aria-hidden="true" /> Renommer
                      </DropdownMenuItem>
                      <DropdownMenuItem className="min-h-11 gap-2.5 px-2.5 text-sm font-semibold" onClick={() => setADeplacer(d)}>
                        <FolderInput aria-hidden="true" /> Déplacer
                      </DropdownMenuItem>
                      <DropdownMenuItem className="min-h-11 gap-2.5 px-2.5 text-sm font-semibold" onClick={() => setARetirer(d)}>
                        <Trash2 aria-hidden="true" /> Supprimer le dossier
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </Cible>
            </li>
          ))}
        </ul>
      )}

      {nommer && <FenetreNom marqueId={marque.id} dossier={nommer.dossier} parent={dossier} surFermeture={() => setNommer(null)} />}
      {aDeplacer && <FenetreDeplacer marqueId={marque.id} dossiers={dossiers} contenu={{ medias: [], dossiers: [aDeplacer.id] }} surFermeture={() => setADeplacer(null)} />}
      {aRetirer && (
        <Dialog open onOpenChange={(ouvert) => !ouvert && setARetirer(null)}>
          <DialogContent className={CLASSE_FENETRE}>
            <DialogHeader className="pr-8">
              <DialogTitle className={CLASSE_TITRE}>Supprimer le dossier « {aRetirer.nom} » ?</DialogTitle>
              <DialogDescription>Aucun fichier n&apos;est effacé : ce qu&apos;il contient remonte d&apos;un niveau.</DialogDescription>
            </DialogHeader>
            <DialogFooter className={CLASSE_PIED}>
              <Button type="button" size="lg" variant="outline" onClick={() => setARetirer(null)}>
                Annuler
              </Button>
              <Button type="button" size="lg" variant="destructive" disabled={enCours} onClick={() => ranger({ geste: "supprimer", marqueId: marque.id, id: aRetirer.id }, "Dossier supprimé.", { surReussite: () => setARetirer(null) })}>
                Supprimer le dossier
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** Vue « Tous les clients » : l'entrée vers les dossiers, sinon rien ne dit qu'ils existent. */
export function EntreesDossiers({ clients }: { clients: readonly { id: string; nom: string }[] }) {
  if (clients.length === 0) return null;
  return (
    <ul aria-label="Clients rangés en dossiers" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {clients.map((c) => (
        <li key={c.id} className="min-w-0">
          <Link
            href={adresseMedias({ marqueId: c.id })}
            className="flex min-h-16 min-w-0 items-center gap-3 rounded-[16px] border border-border bg-card px-3 py-2 shadow-arena outline-none hover:border-border-strong focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-gold-50 text-gold-700">
              <Folder className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-foreground">Dossiers de {c.nom}</span>
              <span className="block text-xs font-medium text-muted-foreground">Ouvrir ses dossiers ou en créer un</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

// ───────────────────────── Fichiers sélectionnés ─────────────────────────

export function BarreSelection({ marqueId, dossiers, selection, surVider }: { marqueId: string; dossiers: readonly DossierMedias[]; selection: string[]; surVider(): void }) {
  const router = useRouter();
  const [deplacer, setDeplacer] = useState(false);
  if (selection.length === 0) return null;
  const trop = selection.length > PUBLICATION_MAX;
  return (
    <>
      <div role="region" aria-label="Fichiers sélectionnés" className="sticky bottom-3 z-30 flex flex-wrap items-center gap-2 rounded-[18px] border border-border-strong bg-card p-2.5 shadow-arena">
        <p aria-live="polite" className="flex min-w-0 flex-1 basis-full items-center justify-between gap-2 pl-1.5 text-sm font-extrabold text-foreground sm:basis-auto">
          {pluriel(selection.length, "fichier choisi", "fichiers choisis")}
          <Button type="button" variant="ghost" size="icon-lg" aria-label="Vider la sélection" className="-my-1" onClick={surVider}>
            <X aria-hidden="true" />
          </Button>
        </p>
        <Button type="button" size="lg" variant="outline" className="flex-1 sm:flex-none" onClick={() => setDeplacer(true)}>
          <FolderInput aria-hidden="true" />
          Déplacer
        </Button>
        <Button
          type="button"
          size="lg"
          className="flex-1 sm:flex-none"
          disabled={trop}
          onClick={() => router.push(`/planner/publications/nouvelle?marque=${marqueId}&medias=${selection.join(",")}`)}
        >
          <Plus aria-hidden="true" />
          Publication
        </Button>
        {trop && <p className="basis-full pl-1.5 text-xs text-muted-foreground">Pas plus de {PUBLICATION_MAX} fichiers pour une publication.</p>}
      </div>
      {deplacer && <FenetreDeplacer marqueId={marqueId} dossiers={dossiers} contenu={{ medias: selection, dossiers: [] }} surFermeture={() => setDeplacer(false)} surFin={surVider} />}
    </>
  );
}
