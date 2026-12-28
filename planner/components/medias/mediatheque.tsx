"use client";

/**
 * Médiathèque (écran /medias) : choix du client, filtres, recherche, envoi de
 * fichiers (bouton ou glisser-déposer), grille, fiche d'un média.
 *
 * Les filtres vivent dans l'adresse (`?client=…&type=…&q=…&page=…`) : la page
 * serveur relit les données, ce composant n'en garde aucune copie.
 */
import type { TypeMedia } from "@myc/planner-prisma";
import { ChevronLeft, ChevronRight, Images, Plus, Search, SearchX, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { EntetePage } from "@planner/components/commun/entete-page";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { MiniatureMedia } from "@planner/components/commun/miniature-media";
import { PageShell } from "@planner/components/commun/page-shell";
import { CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_LISTE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@planner/components/ui/dialog";
import { formatDate, pluriel } from "@planner/lib/format";
import type { MediaBibliotheque, ModeStockage, PageMedias } from "@planner/lib/medias/vues";
import { cn } from "@planner/lib/utils";

import { adresseMedias, resumeMedia } from "./details";
import { BarreSelection, BlocDossiers, EntreesDossiers, glisser, useRangement } from "./dossiers";
import { FicheMedia } from "./fiche-media";
import { FileEnvois } from "./file-envois";
import { useEnvois } from "./use-envois";
import { ChampFichiers, useDepot, ZoneDepot, type ChampFichiersRef } from "./zone-depot";

export interface ClientMediatheque {
  id: string;
  nom: string;
}

export interface FiltresMediatheque {
  marqueId: string | null;
  type: TypeMedia | null;
  recherche: string;
}

const ONGLETS: { type: TypeMedia | null; libelle: string }[] = [
  { type: null, libelle: "Tous" },
  { type: "IMAGE", libelle: "Images" },
  { type: "VIDEO", libelle: "Vidéos" },
  { type: "DOCUMENT", libelle: "Documents" },
];

const DELAI_RECHERCHE_MS = 350;

function TuileMedia({
  media,
  avecClient,
  surOuverture,
  choix = null,
  glisse,
}: {
  media: MediaBibliotheque;
  avecClient: boolean;
  surOuverture(): void;
  /** Rang dans la sélection (0 : pas choisi) ; null : un clic ouvre la fiche. */
  choix?: number | null;
  /** Médiathèque rangée en dossiers : la tuile se glisse vers un dossier. */
  glisse?: ReturnType<typeof glisser>;
}) {
  return (
    <li className="relative min-w-0" {...glisse}>
      {choix !== null && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute top-4 right-4 z-10 flex size-7 items-center justify-center rounded-full border-2 border-white text-xs font-extrabold text-white tabular-nums shadow-arena",
            choix > 0 ? "bg-info-700" : "bg-navy-700/40",
          )}
        >
          {choix > 0 ? choix : ""}
        </span>
      )}
      <button
        type="button"
        onClick={surOuverture}
        aria-label={choix === null ? `Ouvrir ${media.nom}` : `Choisir ${media.nom}`}
        aria-pressed={choix === null ? undefined : choix > 0}
        className="group flex w-full min-w-0 flex-col gap-2 rounded-[16px] border border-border bg-card p-2 text-left shadow-arena transition-colors outline-none hover:border-border-strong hover:bg-navy-50/60 focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100 aria-pressed:border-info-700 aria-pressed:bg-info-50 [&_img]:pointer-events-none"
      >
        <MiniatureMedia
          media={media}
          tailles="(min-width: 1280px) 220px, (min-width: 640px) 30vw, 46vw"
          className="aspect-square w-full rounded-[11px]"
        />
        <span className="flex min-w-0 flex-col gap-0.5 px-1 pb-1">
          <span className="truncate text-[13px] font-bold text-foreground" title={media.nom}>
            {media.nom}
          </span>
          <span className="truncate text-xs font-medium text-muted-foreground tabular-nums">
            {resumeMedia(media)}
          </span>
          <span className="truncate text-xs text-muted-foreground tabular-nums">
            {formatDate(media.creeLe, media.marque.fuseau)}
            {media.nbPublications > 0 ? ` · ${pluriel(media.nbPublications, "publication")}` : ""}
          </span>
          {avecClient && (
            <span className="mt-1 flex min-w-0 items-center gap-1.5">
              <AvatarMarque marque={media.marque} taille={18} />
              <span className="truncate text-xs font-semibold text-foreground">{media.marque.nom}</span>
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

export function Mediatheque({
  page,
  clients,
  avecDossiers = [],
  filtres,
  mode,
}: {
  page: PageMedias;
  clients: ClientMediatheque[];
  /** Clients rangés en dossiers (contrat, section 96) : proposés dans la vue « Tous les clients ». */
  avecDossiers?: ClientMediatheque[];
  filtres: FiltresMediatheque;
  mode: ModeStockage;
}) {
  const router = useRouter();
  const idClient = useId();
  const idRecherche = useId();
  const idChoixClient = useId();
  const [enTransition, demarrer] = useTransition();

  const champ = useRef<ChampFichiersRef>(null);
  /** Client qui recevra les fichiers choisis dans la fenêtre du navigateur. */
  const clientDesFichiers = useRef<string | null>(null);
  const dossierDesFichiers = useRef<string | null>(null);

  const [fiche, setFiche] = useState<MediaBibliotheque | null>(null);
  /** Fenêtre « pour quel client ? » : fichiers déjà déposés, ou [] si rien n'est encore choisi. */
  const [demande, setDemande] = useState<File[] | null>(null);
  const [clientChoisi, setClientChoisi] = useState("");

  // Recherche : la saisie part vers l'adresse après une courte pause.
  const [saisie, setSaisie] = useState(filtres.recherche);
  const [demandee, setDemandee] = useState(filtres.recherche);
  const [connue, setConnue] = useState(filtres.recherche);
  if (filtres.recherche !== connue) {
    // L'adresse a changé (retour arrière, filtres retirés) : le champ suit, sauf si ce changement vient de lui.
    setConnue(filtres.recherche);
    if (filtres.recherche !== demandee) {
      setSaisie(filtres.recherche);
      setDemandee(filtres.recherche);
    }
  }

  // Dossiers (contrat, section 96) : seulement chez un client qui en a.
  const rangement = page.rangement;
  const { ranger } = useRangement();
  const [choix, setChoix] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const viderSelection = () => {
    setSelection([]);
    setChoix(false);
  };
  const [clientConnu, setClientConnu] = useState(filtres.marqueId);
  if (filtres.marqueId !== clientConnu) {
    // Autre client : ses fichiers ne se mélangent pas à la sélection en cours.
    setClientConnu(filtres.marqueId);
    viderSelection();
  }

  const file = useEnvois({
    mode,
    surAjout: (media, marqueId, dossier) => {
      if (dossier) ranger({ geste: "deplacer", marqueId, medias: [media.id], dossiers: [], vers: dossier }, null);
      else router.refresh();
    },
  });

  function aller(suite: { marqueId?: string | null; type?: TypeMedia | null; recherche?: string; page?: number }) {
    const recherche = (suite.recherche !== undefined ? suite.recherche : saisie).trim();
    const cible = adresseMedias({
      marqueId: suite.marqueId !== undefined ? suite.marqueId : filtres.marqueId,
      type: suite.type !== undefined ? suite.type : filtres.type,
      recherche,
      // Le dossier ouvert reste ouvert quand on filtre ; un autre client commence à son premier niveau.
      ...(suite.marqueId === undefined && rangement ? { dossier: rangement.dossier, restants: rangement.restants } : {}),
      page: suite.page ?? 1,
    });
    // La recherche part avec le reste : la pause de saisie n'a plus rien à envoyer.
    setDemandee(recherche);
    demarrer(() => router.replace(cible, { scroll: false }));
  }

  const dossier = rangement?.dossier ?? null;
  const restants = rangement?.restants ?? false;
  useEffect(() => {
    const voulue = saisie.trim();
    if (voulue === demandee) return;
    const minuterie = setTimeout(() => {
      setDemandee(voulue);
      demarrer(() =>
        router.replace(adresseMedias({ marqueId: filtres.marqueId, type: filtres.type, recherche: voulue, dossier, restants }), {
          scroll: false,
        }),
      );
    }, DELAI_RECHERCHE_MS);
    return () => clearTimeout(minuterie);
  }, [saisie, demandee, filtres.marqueId, filtres.type, dossier, restants, router, demarrer]);

  /** Point d'entrée unique de l'ajout : bouton, zone de dépôt, fichiers lâchés sur la page. */
  function ajouterFichiers(fichiers: File[] | null) {
    if (filtres.marqueId) {
      if (fichiers) file.ajouter(fichiers, filtres.marqueId, dossier);
      else {
        clientDesFichiers.current = filtres.marqueId;
        dossierDesFichiers.current = dossier;
        champ.current?.ouvrir();
      }
      return;
    }
    // Aucun client affiché : on demande à qui appartiennent les fichiers.
    setClientChoisi("");
    setDemande(fichiers ?? []);
  }

  function confirmerClient() {
    if (!clientChoisi || demande === null) return;
    const fichiers = demande;
    setDemande(null);
    if (fichiers.length > 0) file.ajouter(fichiers, clientChoisi);
    else {
      clientDesFichiers.current = clientChoisi;
      dossierDesFichiers.current = null;
      champ.current?.ouvrir();
    }
    setSaisie("");
    aller({ marqueId: clientChoisi, type: null, recherche: "" });
  }

  const { survol, cible } = useDepot((fichiers) => ajouterFichiers(fichiers), clients.length > 0);

  const clientAffiche = clients.find((c) => c.id === filtres.marqueId) ?? null;
  const totalSansType = page.parType.IMAGE + page.parType.VIDEO + page.parType.DOCUMENT;
  const filtre = Boolean(filtres.type || filtres.recherche);
  const compte = (type: TypeMedia | null) => (type ? page.parType[type] : totalSansType);

  const description =
    clients.length === 0
      ? "Aucun client"
      : `${pluriel(page.total, "fichier")}${clientAffiche ? ` · ${clientAffiche.nom}` : " · tous les clients"}`;

  return (
    <div {...cible} className="min-h-full">
      <PageShell largeur="pleine">
        <EntetePage
          titre="Médiathèque"
          icone={Images}
          teinte="turquoise"
          description={description}
          actions={
            clients.length > 0 ? (
              <Button type="button" variant="hero" onClick={() => ajouterFichiers(null)}>
                <Plus aria-hidden="true" />
                Ajouter des fichiers
              </Button>
            ) : undefined
          }
        />

        <ChampFichiers
          ref={champ}
          surFichiers={(fichiers) => {
            const client = clientDesFichiers.current ?? filtres.marqueId;
            if (client) file.ajouter(fichiers, client, dossierDesFichiers.current);
          }}
        />

        {clients.length === 0 ? (
          <EtatVide
            icone={Users}
            teinte="turquoise"
            titre="Aucun client ne t'est attribué"
            description="La médiathèque est rangée par client. Demande à un administrateur de t'attribuer les clients dont tu t'occupes."
          />
        ) : (
          <div className="flex flex-col gap-4">
            {/* Filtres */}
            <div className="grid gap-3 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)_minmax(0,300px)] md:items-end">
              <div className="min-w-0">
                <label htmlFor={idClient} className={CLASSE_LIBELLE}>
                  Client
                </label>
                <select
                  id={idClient}
                  value={filtres.marqueId ?? ""}
                  onChange={(evenement) => aller({ marqueId: evenement.target.value || null })}
                  className={CLASSE_LISTE}
                >
                  <option value="">Tous les clients</option>
                  {clients.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.nom}
                    </option>
                  ))}
                </select>
              </div>

              <nav aria-label="Type de fichier" className="min-w-0">
                <ul className="flex w-full items-center gap-1 rounded-[14px] bg-navy-50 p-1 sm:inline-flex sm:w-auto">
                  {ONGLETS.map((onglet) => {
                    const actif = filtres.type === onglet.type;
                    return (
                      <li key={onglet.libelle} className="min-w-0 flex-1 sm:flex-none">
                        <Link
                          href={adresseMedias({
                            marqueId: filtres.marqueId,
                            type: onglet.type,
                            recherche: filtres.recherche,
                            dossier,
                            restants,
                          })}
                          replace
                          scroll={false}
                          aria-current={actif ? "page" : undefined}
                          className={cn(
                            "flex h-10 items-center justify-center gap-1.5 rounded-[10px] px-1.5 text-[13px] font-bold whitespace-nowrap transition-colors outline-none focus-visible:ring-4 focus-visible:ring-navy-100 sm:px-3 sm:text-sm",
                            actif
                              ? "bg-card text-foreground shadow-[0_1px_2px_rgba(14,25,54,0.08)]"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {onglet.libelle}
                          <span className="hidden text-xs font-semibold text-muted-foreground tabular-nums min-[420px]:inline">
                            {compte(onglet.type)}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </nav>

              <div className="relative min-w-0">
                <label htmlFor={idRecherche} className={CLASSE_LIBELLE}>
                  Chercher par nom
                </label>
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-[13px] left-3 size-[18px] text-muted-foreground"
                />
                <input
                  id={idRecherche}
                  type="search"
                  value={saisie}
                  onChange={(evenement) => setSaisie(evenement.target.value)}
                  placeholder="Nom du fichier"
                  maxLength={120}
                  autoComplete="off"
                  className={cn(CLASSE_CHAMP, "pl-10")}
                />
              </div>
            </div>

            <ZoneDepot
              className="hidden md:flex"
              compacte
              survol={survol}
              surFichiers={(fichiers) => ajouterFichiers(fichiers)}
              surParcourir={() => ajouterFichiers(null)}
            />

            <FileEnvois file={file} />

            {!filtres.marqueId && <EntreesDossiers clients={avecDossiers} />}
            {rangement && clientAffiche && (
              <BlocDossiers
                marque={clientAffiche}
                rangement={rangement}
                recherche={filtres.recherche}
                selectionOuverte={choix}
                surSelectionner={() => (choix ? viderSelection() : setChoix(true))}
              />
            )}

            {/* Grille */}
            {page.medias.length === 0 ? (
              filtre ? (
                <EtatVide
                  icone={SearchX}
                  teinte="turquoise"
                  titre="Aucun fichier ne correspond"
                  description="Essaie un autre mot, ou retire les filtres pour tout revoir."
                  action={
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      onClick={() => {
                        setSaisie("");
                        aller({ type: null, recherche: "" });
                      }}
                    >
                      Retirer les filtres
                    </Button>
                  }
                />
              ) : rangement && (restants || dossier || rangement.dossiers.length > 0) ? (
                <p className="rounded-[16px] border border-dashed border-border-strong bg-card/70 px-6 py-8 text-center text-sm text-muted-foreground">
                  {restants
                    ? "Toutes les photos et vidéos sont déjà dans une publication."
                    : dossier
                      ? "Pas de fichier ici pour le moment. Ajoute-en avec « Ajouter des fichiers », ou déplaces-en depuis un autre dossier."
                      : "Tous les fichiers sont rangés dans les dossiers."}
                </p>
              ) : (
                <EtatVide
                  icone={Images}
                  teinte="turquoise"
                  titre={clientAffiche ? `Aucun fichier pour ${clientAffiche.nom}` : "La médiathèque est vide"}
                  description="Ajoute les images, les vidéos et les PDF qui serviront aux publications. Tu les retrouveras ensuite dans l'éditeur."
                  action={
                    <Button type="button" size="lg" onClick={() => ajouterFichiers(null)}>
                      <Plus aria-hidden="true" />
                      Ajouter des fichiers
                    </Button>
                  }
                />
              )
            ) : (
              <ul
                aria-label="Fichiers"
                aria-busy={enTransition}
                className={cn(
                  "grid grid-cols-2 gap-3 transition-opacity sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6",
                  enTransition && "opacity-60",
                )}
              >
                {page.medias.map((media) => (
                  <TuileMedia
                    key={media.id}
                    media={media}
                    avecClient={!filtres.marqueId}
                    surOuverture={() =>
                      choix ? setSelection((s) => (s.includes(media.id) ? s.filter((id) => id !== media.id) : [...s, media.id])) : setFiche(media)
                    }
                    choix={choix ? selection.indexOf(media.id) + 1 : null}
                    glisse={rangement ? glisser(() => ({ medias: selection.includes(media.id) ? selection : [media.id], dossiers: [] })) : undefined}
                  />
                ))}
              </ul>
            )}

            {page.nbPages > 1 && (
              <nav aria-label="Pages de la médiathèque" className="flex items-center justify-between gap-3 pt-1">
                {page.page > 1 ? (
                  <Link
                    href={adresseMedias({ ...filtres, dossier, restants, page: page.page - 1 })}
                    className={buttonVariants({ variant: "outline", size: "lg" })}
                  >
                    <ChevronLeft aria-hidden="true" />
                    Précédente
                  </Link>
                ) : (
                  <span />
                )}
                <p className="text-sm font-semibold text-muted-foreground tabular-nums">
                  Page {page.page} sur {page.nbPages}
                </p>
                {page.page < page.nbPages ? (
                  <Link
                    href={adresseMedias({ ...filtres, dossier, restants, page: page.page + 1 })}
                    className={buttonVariants({ variant: "outline", size: "lg" })}
                  >
                    Suivante
                    <ChevronRight aria-hidden="true" />
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            )}

            {rangement && clientAffiche && (
              <BarreSelection marqueId={clientAffiche.id} dossiers={rangement.dossiers} selection={selection} surVider={viderSelection} />
            )}
          </div>
        )}
      </PageShell>

      {fiche && (
        <FicheMedia
          key={fiche.id}
          media={fiche}
          avecClient={!filtres.marqueId}
          surFermeture={() => setFiche(null)}
          surRenomme={(media) => {
            setFiche(media);
            router.refresh();
          }}
          surSupprime={() => {
            setFiche(null);
            router.refresh();
          }}
        />
      )}

      <Dialog open={demande !== null} onOpenChange={(ouvert) => !ouvert && setDemande(null)}>
        <DialogContent className="gap-5 rounded-[20px] p-5 sm:max-w-md sm:p-6">
          <DialogHeader className="pr-8">
            <DialogTitle className="font-display text-lg leading-snug font-extrabold tracking-[-0.01em]">
              Pour quel client ?
            </DialogTitle>
            <DialogDescription>
              {demande && demande.length > 0
                ? `${pluriel(demande.length, "fichier")} à ranger : choisis le client à qui ${
                    demande.length > 1 ? "ils appartiennent" : "il appartient"
                  }.`
                : "Chaque fichier est rangé chez un client. Choisis-le, puis sélectionne tes fichiers."}
            </DialogDescription>
          </DialogHeader>
          <div>
            <label htmlFor={idChoixClient} className={CLASSE_LIBELLE}>
              Client
            </label>
            <select
              id={idChoixClient}
              value={clientChoisi}
              onChange={(evenement) => setClientChoisi(evenement.target.value)}
              className={CLASSE_LISTE}
            >
              <option value="">Choisir un client</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.nom}
                </option>
              ))}
            </select>
          </div>
          <DialogFooter className="-mx-5 -mb-5 rounded-b-[20px] p-4 sm:-mx-6 sm:-mb-6 sm:px-6">
            <Button type="button" size="lg" variant="outline" onClick={() => setDemande(null)}>
              Annuler
            </Button>
            <Button type="button" size="lg" disabled={!clientChoisi} onClick={confirmerClient}>
              {demande && demande.length > 0 ? "Ajouter les fichiers" : "Choisir les fichiers"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
