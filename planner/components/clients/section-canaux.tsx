"use client";

/**
 * Onglet « Canaux » de la fiche d'un client : les comptes et sites, rangés par
 * réseau, avec leur état de synchronisation (le Planner y publie-t-il lui-même ?).
 * Ajouter, modifier, désactiver, réactiver, supprimer, et surtout synchroniser un
 * compte sans quitter la fiche : écran d'accord de Meta ou de Google pour
 * Facebook, Instagram et YouTube ; fenêtre connectée pour LinkedIn et TikTok.
 * Pour Instagram et une page Facebook, la personne choisit : accord de Meta, ou
 * fenêtre où elle se connecte elle-même.
 */
import {
  AppWindow,
  CircleCheck,
  CircleDashed,
  ExternalLink,
  Link2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Share2,
  Trash2,
  TriangleAlert,
  Unlink,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";

import {
  activerCanal,
  reconnecterCanal,
  supprimerCanalClient,
} from "@/app/(app)/planner/clients/actions";
import { deconnecterChaine, deconnecterPage, rattacher } from "@/app/(app)/planner/connexions/actions";
import { DialogueCanal } from "@planner/components/clients/dialogue-canal";
import { DialogueChoixVoie } from "@planner/components/clients/dialogue-choix-voie";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { DialogueEssaiFenetre } from "@planner/components/clients/dialogue-essai-fenetre";
import { DialogueFenetre } from "@planner/components/clients/dialogue-fenetre";
import { LigneFicheGoogle } from "@planner/components/clients/ligne-fiche-google";
import { LigneSite } from "@planner/components/clients/ligne-site";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { Button, buttonVariants } from "@planner/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@planner/components/ui/dropdown-menu";
import { pluriel } from "@planner/lib/format";
import type { ChoixFiches } from "@planner/lib/fiches-google/chrome";
import { LIBELLES_RESEAU } from "@planner/lib/labels";
import {
  adresseCourte,
  EXPLICATIONS_FOURNISSEUR,
  FOURNISSEURS_CANAL,
  libelleSousType,
} from "@planner/lib/marques/regles";
import {
  adresseAccord,
  bilanSynchro,
  choixDeVoie,
  essaiParFenetre,
  etatSynchro,
  voieSynchro,
  type EtatSynchro,
} from "@planner/lib/marques/synchro";
import type { CanalFiche, FenetreFiche } from "@planner/lib/marques/vues";
import { LISTE_RESEAUX } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

interface SectionCanauxProps {
  marqueId: string;
  marqueNom: string;
  canaux: CanalFiche[];
  /** Fenêtres connectées des réseaux de ce client. */
  fenetres: FenetreFiche[];
  posteEnLigne: boolean;
  /** Message laissé par l'écran d'accord de Meta ou de Google, au retour sur la fiche. */
  retour: { ok: boolean; message: string; titre?: string } | null;
  /** Un compte Google Ads est relié : il compte dans les canaux. */
  avecAds?: boolean;
  /** Ligne « Google Ads », à la suite des canaux. */
  ligneAds: ReactNode;
  /** Fiches Google à relier (administrateur), lues par l'extension Chrome. */
  choixGoogle?: ChoixFiches | null;
}

/** Pastille d'état à côté du nom du canal (« à reconnecter » a déjà la sienne). */
const PASTILLE_SYNCHRO: Record<Exclude<EtatSynchro, "A_RECONNECTER">, { texte: string; classe: string; icone: typeof CircleCheck }> = {
  SYNCHRONISE: { texte: "Synchronisé", classe: "bg-win-50 text-win-700", icone: CircleCheck },
  FENETRE_A_CONNECTER: { texte: "Fenêtre à connecter", classe: "bg-gold-50 text-gold-700", icone: AppWindow },
  PAS_SYNCHRONISE: { texte: "Pas synchronisé", classe: "bg-navy-100 text-navy-700", icone: CircleDashed },
  SANS_SYNCHRO: { texte: "À la main", classe: "bg-navy-50 text-muted-foreground", icone: CircleDashed },
};

/** Libellé du bouton qui fait avancer la synchronisation, ou null s'il n'y a rien à faire. */
const BOUTON_SYNCHRO: Record<EtatSynchro, string | null> = {
  SYNCHRONISE: null,
  SANS_SYNCHRO: null,
  PAS_SYNCHRONISE: "Synchroniser",
  A_RECONNECTER: "Reconnecter",
  FENETRE_A_CONNECTER: "Me connecter",
};

/** Ce que dit la deuxième ligne d'un canal : comment il publie aujourd'hui. */
/** Compte qui peut tenir les deux voies à la fois : Instagram, ou une page Facebook (pas un profil). */
function doubleVoie(canal: CanalFiche): boolean {
  return canal.reseau === "INSTAGRAM" || (canal.reseau === "FACEBOOK" && canal.sousType !== "PROFIL");
}

/** Le canal avec « site relié à Search Console » et « présent sur Bing », pour `etatSynchro`/`bilanSynchro`. */
function avecRecherche(canal: CanalFiche) {
  return { ...canal, rechercheReliee: canal.site?.recherche === "RELIE", bingPresent: Boolean(canal.site?.bing) };
}

function faconDePublier(canal: CanalFiche, etat: EtatSynchro, fenetre: FenetreFiche | null): string {
  if (canal.fournisseur === "SITE") return "Le Planner met les articles en ligne lui-même, par le blog du site";
  // Site relié à Search Console sans blog : les chiffres sont relevés, mais les publications restent à la main.
  if (canal.reseau === "SITE_WEB" && etat === "SYNCHRONISE") {
    return "Chiffres relevés chaque jour par Search Console ; publications à la main, avec un rappel";
  }
  if (etat === "PAS_SYNCHRONISE" || etat === "SANS_SYNCHRO") {
    const titre = EXPLICATIONS_FOURNISSEUR[canal.fournisseur].titre;
    return etat === "SANS_SYNCHRO" && canal.reseau !== "SITE_WEB"
      ? `${titre} (pas de publication automatique pour ce réseau)`
      : titre;
  }
  if (canal.reseau === "GBP" && canal.fournisseur === "NAVIGATEUR") return "Le Planner programme les posts chez Google, par ton Chrome";
  if (canal.fournisseur === "NAVIGATEUR") {
    const nom = fenetre ? `la fenêtre « ${fenetre.libelle} »` : "une fenêtre connectée";
    return etat === "SYNCHRONISE" ? `Le Planner publie par ${nom}, ordinateur allumé` : `Rattaché à ${nom}`;
  }
  const service = canal.fournisseur === "YOUTUBE" ? "Google" : "Meta";
  if (etat === "SYNCHRONISE" && canal.fournisseur === "META" && fenetre) {
    return `Le Planner publie lui-même, avec l'accord de Meta, et par la fenêtre « ${fenetre.libelle} » pour les réglages que Meta ne propose pas`;
  }
  return etat === "SYNCHRONISE"
    ? `Le Planner publie lui-même, avec l'accord de ${service}`
    : `L'accord de ${service} est à redonner`;
}

type Fenetre = { type: "ajout" } | { type: "modification"; canal: CanalFiche } | null;

export function SectionCanaux({ marqueId, marqueNom, canaux, fenetres, posteEnLigne, retour, avecAds = false, ligneAds, choixGoogle = null }: SectionCanauxProps) {
  const router = useRouter();
  const [fenetre, setFenetre] = useState<Fenetre>(null);
  const [aSupprimer, setASupprimer] = useState<CanalFiche | null>(null);
  const [aDesynchroniser, setADesynchroniser] = useState<CanalFiche | null>(null);
  /** Canal dont la fenêtre connectée est ouverte en dialogue (synchroniser, se connecter). */
  const [parFenetre, setParFenetre] = useState<string | null>(null);
  /** Canal pour lequel on demande le chemin : accord de Meta, ou fenêtre (Instagram, page Facebook). */
  const [choixVoie, setChoixVoie] = useState<string | null>(null);
  /** Réseau dont l'essai de connexion par fenêtre est ouvert (fiche Google). */
  const [essai, setEssai] = useState<CanalFiche["reseau"] | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [, demarrer] = useTransition();

  const tries = [...canaux].sort(
    (a, b) =>
      LISTE_RESEAUX.indexOf(a.reseau) - LISTE_RESEAUX.indexOf(b.reseau) || a.ordre - b.ordre,
  );
  // Metricool n'est plus proposé : aucun numéro n'est repris pour un nouveau canal.
  const numeroMetricoolConnu: string | null = null;
  const actifs = canaux.filter((c) => c.actif);
  const nbActifs = actifs.length;
  const synchro = bilanSynchro(actifs.map(avecRecherche));
  const fenetreDe = (canal: CanalFiche) => fenetres.find((f) => f.canalIds.includes(canal.id)) ?? null;
  const canalParFenetre = parFenetre ? (canaux.find((c) => c.id === parFenetre) ?? null) : null;
  const canalChoixVoie = choixVoie ? (canaux.find((c) => c.id === choixVoie) ?? null) : null;

  // Une connexion faite dans une fenêtre, sur l'ordinateur, apparaît ici sans rien toucher.
  const attendUneFenetre = actifs.some((c) => c.fournisseur === "NAVIGATEUR" && c.statutConnexion !== "CONNECTE");
  useEffect(() => {
    if (!attendUneFenetre && !parFenetre && !essai) return;
    const minuteur = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 6_000);
    return () => clearInterval(minuteur);
  }, [attendUneFenetre, parFenetre, essai, router]);

  function lancer(canal: CanalFiche, geste: () => Promise<{ ok: true } | { ok: false; erreur: string }>, succes: string) {
    setOccupe(canal.id);
    demarrer(async () => {
      const resultat = await geste();
      setOccupe(null);
      if (resultat.ok) toast.success(succes);
      else toast.error(resultat.erreur);
    });
  }

  const boutonAjouter = (
    <Button type="button" size="lg" onClick={() => setFenetre({ type: "ajout" })}>
      <Plus aria-hidden="true" />
      Ajouter un canal
    </Button>
  );

  return (
    <div className="space-y-5">
      {retour && (
        <Encart
          teinte={retour.ok ? "vert" : "or"}
          icone={retour.ok ? CircleCheck : TriangleAlert}
          titre={retour.titre ?? (retour.ok ? "Compte synchronisé" : "La synchronisation n'a pas abouti")}
          vivant={retour.ok}
          alerte={!retour.ok}
        >
          {retour.message}
        </Encart>
      )}
      <CarteSection
        titre="Canaux"
        icone={Share2}
        teinte="bleu"
        description={
          canaux.length === 0
            ? "Les comptes et les sites sur lesquels tu publies pour ce client."
            : `${pluriel(nbActifs + (avecAds ? 1 : 0), "canal actif", "canaux actifs")}${avecAds ? ", dont Google Ads" : ""}${
                nbActifs > 0 ? ` · ${pluriel(synchro.synchronises, "synchronisé", "synchronisés")}` : ""
              }${synchro.aFaire > 0 ? ` · ${synchro.aFaire} à synchroniser` : ""}${
                canaux.length > nbActifs ? ` · ${pluriel(canaux.length - nbActifs, "désactivé", "désactivés")}` : ""
              }`
        }
        action={canaux.length > 0 ? boutonAjouter : undefined}
      >
        {canaux.length === 0 ? (
          <>
          <EtatVide
            icone={Share2}
            teinte="bleu"
            titre={avecAds ? "Google Ads est relié" : "Aucun canal pour l'instant"}
            description={
              avecAds
                ? "Le compte est juste en dessous. Pour publier aussi pour ce client, ajoute un réseau ou un site."
                : "Ajoute le premier compte ou site de ce client : il sera proposé dès la prochaine publication."
            }
            action={boutonAjouter}
          />
          <div className="border-t border-border pt-3.5">{ligneAds}</div>
          </>
        ) : (
          <ul className="divide-y divide-border">
            {tries.map((canal) => {
              const sousType = libelleSousType(canal.reseau, canal.sousType);
              const aReconnecter = canal.actif && canal.statutConnexion === "A_RECONNECTER";
              const enCours = occupe === canal.id;
              const etat = etatSynchro(avecRecherche(canal));
              const voie = voieSynchro(canal);
              const saFenetre = fenetreDe(canal);
              const pastille = etat === "A_RECONNECTER" ? null : PASTILLE_SYNCHRO[etat];
              const libelleBouton = canal.actif ? BOUTON_SYNCHRO[etat] : null;
              const boutonSynchro = (classe: string) =>
                !libelleBouton ? null : choixDeVoie(canal) ? (
                  // Instagram, page Facebook : la personne choisit d'abord son chemin.
                  <Button
                    type="button"
                    aria-label={`${libelleBouton} : canal ${canal.libelle}`}
                    className={classe}
                    onClick={() => setChoixVoie(canal.id)}
                  >
                    <Link2 aria-hidden="true" />
                    {libelleBouton}
                  </Button>
                ) : voie === "META" || voie === "GOOGLE" ? (
                  // Un vrai lien : il quitte le Planner pour l'écran d'accord, puis revient sur cette fiche.
                  <a
                    href={adresseAccord(voie, canal.id, marqueId)}
                    aria-label={`${libelleBouton} : canal ${canal.libelle}`}
                    className={cn(buttonVariants({ variant: etat === "A_RECONNECTER" ? "outline" : "default" }), classe)}
                  >
                    <Link2 aria-hidden="true" />
                    {libelleBouton}
                  </a>
                ) : (
                  <Button
                    type="button"
                    variant={etat === "PAS_SYNCHRONISE" ? "default" : "outline"}
                    aria-label={`${libelleBouton} : canal ${canal.libelle}`}
                    className={classe}
                    onClick={() => setParFenetre(canal.id)}
                  >
                    <AppWindow aria-hidden="true" />
                    {libelleBouton}
                  </Button>
                );
              return (
                <li key={canal.id} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-start gap-3">
                    <PastilleReseau
                      reseau={canal.reseau}
                      taille="lg"
                      className={cn("mt-0.5", !canal.actif && "opacity-40")}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p
                          className={cn(
                            "min-w-0 text-[15px] leading-snug font-extrabold break-words",
                            canal.actif ? "text-foreground" : "text-muted-foreground",
                          )}
                        >
                          {canal.libelle}
                        </p>
                        {!canal.actif && (
                          <span className="inline-flex h-5 items-center rounded-full bg-navy-100 px-2 text-[11px] font-bold text-navy-700">
                            Désactivé
                          </span>
                        )}
                        {aReconnecter && (
                          <span className="inline-flex h-5 items-center gap-1 rounded-full bg-gold-50 px-2 text-[11px] font-bold text-gold-700">
                            <TriangleAlert aria-hidden="true" className="size-3" />À reconnecter
                          </span>
                        )}
                        {pastille && (
                          <span
                            className={cn(
                              "inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-bold",
                              pastille.classe,
                            )}
                          >
                            <pastille.icone aria-hidden="true" className="size-3" />
                            {pastille.texte}
                          </span>
                        )}
                        {canal.aBlanc && canal.fournisseur === "YOUTUBE" && (
                          <span className="inline-flex h-5 items-center rounded-full bg-info-50 px-2 text-[11px] font-bold text-info-700">
                            Essai en privé
                          </span>
                        )}
                        {canal.aBlanc && canal.fournisseur === "META" && (
                          <span className="inline-flex h-5 items-center rounded-full bg-info-50 px-2 text-[11px] font-bold text-info-700">
                            Essai sans publier
                          </span>
                        )}
                        {canal.aBlanc && canal.fournisseur === "NAVIGATEUR" && (
                          <span className="inline-flex h-5 items-center rounded-full bg-info-50 px-2 text-[11px] font-bold text-info-700">
                            Essai à blanc
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[13px] font-medium text-muted-foreground">
                        {LIBELLES_RESEAU[canal.reseau]}
                        {sousType && ` · ${sousType}`}
                        {" · "}
                        {faconDePublier(canal, etat, saFenetre)}
                      </p>
                      {canal.urlPublique && (
                        <a
                          href={canal.urlPublique}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 inline-flex max-w-full items-center gap-1 text-[13px] font-bold text-info-700 underline-offset-4 hover:underline"
                        >
                          <span className="truncate">{adresseCourte(canal.urlPublique)}</span>
                          <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                          <span className="sr-only">(nouvel onglet)</span>
                        </a>
                      )}
                      {/* Site web : liaison à Search Console et blog (contrat, sections 23 et 24). */}
                      {canal.site && <LigneSite canal={canal} marqueId={marqueId} site={canal.site} />}
                      {/* Fiche Google : la fiche Bing Places repliée dessous (contrat, section 31). */}
                      {canal.reseau === "GBP" && (
                        <LigneFicheGoogle
                          canal={canal}
                          ficheBing={canal.ficheBing ?? null}
                          choix={choixGoogle}
                          onOuvrirFenetre={() => setEssai(canal.reseau)}
                        />
                      )}
                      {/* Sur un petit écran, le bouton passe sous le nom du canal. */}
                      {libelleBouton && <div className="mt-2 sm:hidden">{boutonSynchro("w-full")}</div>}
                    </div>

                    {boutonSynchro("mt-1 hidden sm:inline-flex")}

                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-lg"
                            disabled={enCours}
                            aria-label={`Actions pour le canal ${canal.libelle}`}
                          />
                        }
                      >
                        {enCours ? (
                          <Loader2 aria-hidden="true" className="animate-spin" />
                        ) : (
                          <MoreHorizontal aria-hidden="true" />
                        )}
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-60">
                        <DropdownMenuItem
                          className="min-h-10 gap-2 px-2.5 font-semibold"
                          onClick={() => setFenetre({ type: "modification", canal })}
                        >
                          <Pencil aria-hidden="true" />
                          Modifier
                        </DropdownMenuItem>
                        {((canal.fournisseur === "NAVIGATEUR" && canal.reseau !== "GBP") || (canal.fournisseur === "META" && doubleVoie(canal))) && (
                          <DropdownMenuItem
                            className="min-h-10 gap-2 px-2.5 font-semibold"
                            onClick={() => setParFenetre(canal.id)}
                          >
                            <AppWindow aria-hidden="true" />
                            {canal.fournisseur === "META" && !saFenetre ? "Ajouter sa fenêtre" : "Sa fenêtre connectée"}
                          </DropdownMenuItem>
                        )}
                        {canal.actif && canal.fournisseur === "NAVIGATEUR" && doubleVoie(canal) && (
                          <DropdownMenuItem
                            className="min-h-10 gap-2 px-2.5 font-semibold"
                            onClick={() => window.location.assign(adresseAccord("META", canal.id, marqueId))}
                          >
                            <Link2 aria-hidden="true" />
                            Relier aussi par Meta
                          </DropdownMenuItem>
                        )}
                        {canal.actif && essaiParFenetre(canal) && (
                          <DropdownMenuItem
                            className="min-h-10 gap-2 px-2.5 font-semibold"
                            onClick={() => setEssai(canal.reseau)}
                          >
                            <AppWindow aria-hidden="true" />
                            Essayer par une fenêtre
                          </DropdownMenuItem>
                        )}
                        {(canal.fournisseur === "META" || canal.fournisseur === "YOUTUBE") && (
                          <DropdownMenuItem
                            className="min-h-10 gap-2 px-2.5 font-semibold"
                            onClick={() => setADesynchroniser(canal)}
                          >
                            <Unlink aria-hidden="true" />
                            Désynchroniser
                          </DropdownMenuItem>
                        )}
                        {canal.actif ? (
                          <DropdownMenuItem
                            className="min-h-10 gap-2 px-2.5 font-semibold"
                            onClick={() =>
                              lancer(
                                canal,
                                () => activerCanal({ marqueId, canalId: canal.id, actif: false }),
                                "Canal désactivé : il n'est plus proposé pour les nouvelles publications.",
                              )
                            }
                          >
                            <PowerOff aria-hidden="true" />
                            Désactiver
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            className="min-h-10 gap-2 px-2.5 font-semibold"
                            onClick={() =>
                              lancer(
                                canal,
                                () => activerCanal({ marqueId, canalId: canal.id, actif: true }),
                                "Canal réactivé.",
                              )
                            }
                          >
                            <Power aria-hidden="true" />
                            Réactiver
                          </DropdownMenuItem>
                        )}
                        {canal.nbPublications === 0 && (
                          <DropdownMenuItem
                            variant="destructive"
                            className="min-h-10 gap-2 px-2.5 font-semibold"
                            onClick={() => setASupprimer(canal)}
                          >
                            <Trash2 aria-hidden="true" />
                            Supprimer
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {aReconnecter && (
                    <Encart teinte="or" icone={TriangleAlert} className="mt-3 sm:ml-12" titre="La connexion de ce compte est à refaire">
                      <p>
                        {canal.erreurConnexion ??
                          "Les publications sur ce canal échoueront tant que ce n'est pas fait."}{" "}
                        {canal.fournisseur === "YOUTUBE"
                          ? "Clique sur « Reconnecter » pour redonner l'accord sur l'écran de Google."
                          : canal.fournisseur === "META"
                          ? "Clique sur « Reconnecter » pour redonner l'accord sur l'écran de Meta."
                          : canal.fournisseur === "NAVIGATEUR"
                          ? "Clique sur « Reconnecter » : tu ouvres la fenêtre du compte et tu t'y reconnectes toi-même."
                          : "Une fois que c'est fait, dis-le ici."}
                      </p>
                      {/* Un compte synchronisé ne se déclare pas reconnecté à la main : le bouton « Reconnecter » refait la connexion. */}
                      {etat !== "A_RECONNECTER" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="lg"
                          className="mt-1.5"
                          disabled={enCours}
                          onClick={() =>
                            lancer(
                              canal,
                              () => reconnecterCanal({ marqueId, canalId: canal.id }),
                              "C'est noté : le canal est de nouveau considéré comme connecté.",
                            )
                          }
                        >
                          {enCours ? "Un instant…" : "C'est reconnecté"}
                        </Button>
                      )}
                    </Encart>
                  )}
                </li>
              );
            })}
            <li className="py-3.5 last:pb-0">{ligneAds}</li>
          </ul>
        )}
      </CarteSection>

      <section aria-labelledby="facons-de-publier" className="rounded-[16px] bg-navy-50 px-4 py-4 sm:px-5">
        <h2 id="facons-de-publier" className="text-sm font-extrabold text-foreground">
          Trois façons de publier
        </h2>
        <dl className="mt-3 grid gap-x-6 gap-y-3 md:grid-cols-3">
          {FOURNISSEURS_CANAL.map((fournisseur) => (
            <div key={fournisseur} className="min-w-0">
              <dt className="text-[13px] font-bold text-foreground">
                {EXPLICATIONS_FOURNISSEUR[fournisseur].titre}
              </dt>
              <dd className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                {EXPLICATIONS_FOURNISSEUR[fournisseur].detail}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {fenetre && (
        <DialogueCanal
          marqueId={marqueId}
          canal={fenetre.type === "modification" ? fenetre.canal : undefined}
          numeroMetricoolConnu={numeroMetricoolConnu}
          onFermer={() => setFenetre(null)}
        />
      )}

      {canalChoixVoie && (
        <DialogueChoixVoie
          canal={canalChoixVoie}
          adresseMeta={adresseAccord("META", canalChoixVoie.id, marqueId)}
          onFenetre={() => {
            setChoixVoie(null);
            setParFenetre(canalChoixVoie.id);
          }}
          onFermer={() => setChoixVoie(null)}
        />
      )}

      {canalParFenetre && (
        <DialogueFenetre
          key={canalParFenetre.id}
          canal={canalParFenetre}
          marqueNom={marqueNom}
          fenetres={fenetres.filter((f) => f.reseau === canalParFenetre.reseau)}
          actuelle={fenetreDe(canalParFenetre)}
          posteEnLigne={posteEnLigne}
          onFermer={() => setParFenetre(null)}
        />
      )}

      {essai && (
        <DialogueEssaiFenetre
          reseau={essai}
          fenetres={fenetres.filter((f) => f.reseau === essai)}
          posteEnLigne={posteEnLigne}
          onFermer={() => setEssai(null)}
        />
      )}

      <DialogueConfirmation
        ouvert={aDesynchroniser !== null}
        onOuvertChange={(ouvert) => {
          if (!ouvert) setADesynchroniser(null);
        }}
        titre={aDesynchroniser ? `Désynchroniser « ${aDesynchroniser.libelle} » ?` : "Désynchroniser ce canal ?"}
        libelleConfirmer="Désynchroniser"
        libelleEnCours="Un instant…"
        destructif
        onConfirmer={async () => {
          if (!aDesynchroniser) return null;
          const resultat =
            aDesynchroniser.fournisseur === "YOUTUBE"
              ? await deconnecterChaine({ canalId: aDesynchroniser.id })
              : aDesynchroniser.fournisseur === "META"
                ? await deconnecterPage({ canalId: aDesynchroniser.id })
                : await rattacher({ canalId: aDesynchroniser.id, sessionId: null });
          if (!resultat.ok) return resultat.erreur;
          toast.success(
            aDesynchroniser.fournisseur === "META" && fenetreDe(aDesynchroniser)
              ? "Accord Meta retiré : le canal publie par sa fenêtre connectée."
              : "Canal désynchronisé : il repasse en publication à la main.",
          );
          router.refresh();
          return null;
        }}
      >
        {aDesynchroniser?.fournisseur === "META" && fenetreDe(aDesynchroniser) ? (
          <p>
            L&apos;accord de Meta est retiré de ce canal. Il garde sa fenêtre connectée et publiera par
            elle ; la musique des Reels Instagram ne sera plus proposée.
          </p>
        ) : (
          <p>
            Le Planner ne publiera plus lui-même sur ce compte : à l&apos;heure prévue, tu recevras un
            rappel et tu publieras à la main. Tu pourras le synchroniser à nouveau d&apos;un clic.
          </p>
        )}
      </DialogueConfirmation>

      <DialogueConfirmation
        ouvert={aSupprimer !== null}
        onOuvertChange={(ouvert) => {
          if (!ouvert) setASupprimer(null);
        }}
        titre={aSupprimer ? `Supprimer le canal « ${aSupprimer.libelle} » ?` : "Supprimer ce canal ?"}
        libelleConfirmer="Supprimer le canal"
        libelleEnCours="Suppression…"
        destructif
        onConfirmer={async () => {
          if (!aSupprimer) return null;
          const resultat = await supprimerCanalClient({ marqueId, canalId: aSupprimer.id });
          if (!resultat.ok) return resultat.erreur;
          toast.success("Canal supprimé.");
          return null;
        }}
      >
        <p>
          Ce canal n&apos;a servi à aucune publication : il sera effacé pour de bon, avec ses
          réglages. Tu pourras le recréer plus tard.
        </p>
      </DialogueConfirmation>
    </div>
  );
}
