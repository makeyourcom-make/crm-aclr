"use client";

/**
 * Éditeur de publication : le même écran pour une nouvelle publication
 * (`/planner/publications/nouvelle`) et pour une publication encore modifiable
 * (`/planner/publications/[id]`, brouillon ou programmée dont rien n'est parti).
 *
 * Le formulaire à gauche, l'aperçu à droite (dessous sur téléphone). Les
 * étapes se suivent sur un seul écran : client, canaux, texte, réglages par
 * canal, médias, date, puis les contrôles et les boutons.
 *
 * Les contrôles (`controlerPublication`) tournent dans le navigateur à chaque
 * frappe pour guider ; le serveur les refait et reste juge.
 */
import {
  CalendarClock,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Images,
  Loader2,
  Megaphone,
  Save,
  Send,
  SlidersHorizontal,
  TriangleAlert,
  Type,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  creerBrouillon,
  enregistrerModifications,
  envoyerPublicationEnValidation,
  programmerPublication,
} from "@/app/(app)/planner/publications/actions";
import { CarteSection } from "@planner/components/commun/carte-section";
import { ChampDateHeure } from "@planner/components/commun/champ-date-heure";
import { Encart } from "@planner/components/commun/encart";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import { SelecteurMedias } from "@planner/components/commun/selecteur-medias";
import {
  CLASSE_AIDE,
  CLASSE_CHAMP,
  CLASSE_LIBELLE,
  CLASSE_ZONE_TEXTE,
} from "@planner/components/commun/styles-formulaire";
import { Apercus, type CanalApercu } from "@planner/components/publications/apercus";
import { ChoixClient } from "@planner/components/publications/choix-client";
import {
  aujourdhuiLocal,
  basculerCanal,
  changerDeClient,
  choixRapides,
  compteursTexte,
  contenuModifie,
  empreintePublication,
  entreeControle,
  estModifiee,
  limitesMedias,
  remplacerCible,
  saisieDepuisPublication,
  saisieVide,
  versCreation,
  versModification,
  type SaisiePublication,
} from "@planner/components/publications/formulaire";
import { MenuActions } from "@planner/components/publications/menu-actions";
import { ReglagesCanal } from "@planner/components/publications/reglages-canal";
import { actionsEditeur, type GesteEditeur } from "@planner/components/publications/textes";
import { Button } from "@planner/components/ui/button";
import { departSansValidation } from "@planner/lib/blog/delai";
import { formatLongDansFuseau } from "@planner/lib/dates";
import { formatNombre } from "@planner/lib/format";
import {
  PREMIER_COMMENTAIRE_MAX,
  TITRE_INTERNE_MAX,
} from "@planner/lib/publications/schemas";
import type { CanalVue, MarqueVue, MediaVue, PublicationVue } from "@planner/lib/publications/vues";
import { controlerPublication, LISTE_RESEAUX, RESEAUX } from "@planner/lib/reseaux";
import { cn } from "@planner/lib/utils";

export interface EditeurPublicationProps {
  /** null : nouvelle publication. */
  publication: PublicationVue | null;
  /** Clients proposés, avec leurs canaux. Pour une publication existante, le sien y figure. */
  marques: readonly MarqueVue[];
  /** Nouvelle publication : client et date de départ (lus dans l'adresse). */
  depart?: { marqueId: string | null; heureLocale: string | null; medias?: MediaVue[] };
  /** Affiché sous les boutons, dans la colonne du formulaire (commentaires, historique). */
  apres?: ReactNode;
}

const LIBELLES_EN_COURS: Record<GesteEditeur, string> = {
  enregistrer: "Enregistrement…",
  programmer: "Programmation…",
  validation: "Envoi en validation…",
};

const ICONES_GESTE: Record<GesteEditeur, LucideIcon> = {
  enregistrer: Save,
  programmer: CalendarClock,
  validation: Send,
};

const LIBELLES_RACCOURCIS = ["Demain 9 h", "Demain 12 h", "Demain 18 h", "Lundi 9 h"] as const;

/**
 * Enveloppe : elle garde ce qui doit survivre quand le formulaire repart de
 * l'état enregistré (requête en cours, dernier message d'erreur).
 *
 * Le formulaire est remonté à neuf quand le contenu enregistré change (le
 * serveur fait foi) et après chaque enregistrement réussi.
 */
export function EditeurPublication({
  publication,
  marques,
  depart,
  apres,
}: EditeurPublicationProps) {
  const [generation, setGeneration] = useState(0);
  const [geste, setGeste] = useState<GesteEditeur | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const cle = `${publication ? empreintePublication(publication) : "nouvelle"}#${generation}`;

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)] xl:grid-cols-[minmax(0,1fr)_420px]">
      <Formulaire
        key={cle}
        publication={publication}
        marques={marques}
        depart={depart}
        geste={geste}
        setGeste={setGeste}
        erreur={erreur}
        setErreur={setErreur}
        onEnregistre={() => setGeneration((g) => g + 1)}
      />
      {/* Commentaires et historique : hors du formulaire, pour ne pas perdre un message en cours de frappe. */}
      {apres && <div className="min-w-0 space-y-5 lg:col-start-1">{apres}</div>}
    </div>
  );
}

interface FormulaireProps extends Omit<EditeurPublicationProps, "apres"> {
  geste: GesteEditeur | null;
  setGeste(geste: GesteEditeur | null): void;
  erreur: string | null;
  setErreur(erreur: string | null): void;
  onEnregistre(): void;
}

function Formulaire({
  publication,
  marques,
  depart,
  geste,
  setGeste,
  erreur,
  setErreur,
  onEnregistre,
}: FormulaireProps) {
  const id = useId();
  const router = useRouter();
  const [initiale] = useState<SaisiePublication>(() =>
    publication
      ? saisieDepuisPublication(publication)
      : saisieVide(depart?.marqueId ?? null, depart?.heureLocale ?? null, depart?.medias),
  );
  const [saisie, setSaisie] = useState<SaisiePublication>(initiale);
  const [plusOuvert, setPlusOuvert] = useState(
    () => initiale.titre.trim() !== "" || initiale.premierCommentaire.trim() !== "",
  );
  const [controlesDemandes, setControlesDemandes] = useState(false);
  const [maintenant] = useState(() => new Date());
  const resume = useRef<HTMLDivElement>(null);
  const departVoulu = useRef(false);

  const marque = marques.find((m) => m.id === saisie.marqueId) ?? null;
  const canaux: readonly CanalVue[] = useMemo(() => marque?.canaux ?? [], [marque]);
  const fuseau = marque?.fuseau ?? publication?.fuseau ?? "Europe/Zurich";
  const occupe = geste !== null;

  const controle = useMemo(
    () => controlerPublication(entreeControle(saisie, canaux)),
    [saisie, canaux],
  );
  const modifiee = estModifiee(initiale, saisie);
  const remiseAZero =
    publication !== null &&
    (publication.validation === "APPROUVEE" || publication.validation === "EN_ATTENTE") &&
    contenuModifie(initiale, saisie);
  const actions = actionsEditeur({
    statut: publication?.statut ?? "BROUILLON",
    validation:
      publication?.validation ?? (marque?.validationRequise === false ? "NON_REQUISE" : "A_ENVOYER"),
    remiseAZero,
  });
  const sansDate = saisie.heureLocale === null;
  const compteurs = compteursTexte(saisie);
  const limites = limitesMedias(saisie.cibles);

  // ── Avertir avant de quitter avec des modifications non enregistrées ──
  useEffect(() => {
    if (!modifiee) return;
    const message = "Tu as des modifications non enregistrées. Quitter quand même ?";

    function avantFermeture(evenement: BeforeUnloadEvent) {
      if (departVoulu.current) return;
      evenement.preventDefault();
    }
    // Liens de l'application (menu, fil d'Ariane…) : on demande avant de partir.
    function auClic(evenement: MouseEvent) {
      if (departVoulu.current || evenement.defaultPrevented || evenement.button !== 0) return;
      if (evenement.metaKey || evenement.ctrlKey || evenement.shiftKey || evenement.altKey) return;
      const lien = (evenement.target as Element | null)?.closest?.("a[href]");
      if (!(lien instanceof HTMLAnchorElement)) return;
      if (lien.target && lien.target !== "_self") return;
      if (lien.origin !== window.location.origin) return;
      if (lien.pathname === window.location.pathname) return;
      if (!window.confirm(message)) {
        evenement.preventDefault();
        evenement.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", avantFermeture);
    document.addEventListener("click", auClic, true);
    return () => {
      window.removeEventListener("beforeunload", avantFermeture);
      document.removeEventListener("click", auClic, true);
    };
  }, [modifiee]);

  // ── Enregistrer, programmer, envoyer en validation ──
  async function lancer(voulu: GesteEditeur) {
    if (occupe) return;
    setErreur(null);

    if (!saisie.marqueId) {
      setErreur("Choisis d'abord le client pour lequel tu prépares cette publication.");
      document.getElementById(`${id}-client`)?.focus();
      return;
    }
    if (voulu !== "enregistrer" && (controle.bloquants.length > 0 || sansDate)) {
      setControlesDemandes(true);
      toast.error("Corrige d'abord les points signalés avant de continuer.");
      resume.current?.focus();
      return;
    }

    setGeste(voulu);
    // Après une création, l'écran change : les boutons restent bloqués jusque-là.
    let enRoute = false;
    try {
      // 1. Enregistrer ce qui a changé.
      let publicationId: string;
      if (publication) {
        publicationId = publication.id;
        const donnees = versModification(initiale, saisie);
        if (Object.keys(donnees).length > 0) {
          const resultat = await enregistrerModifications({ id: publication.id, donnees });
          if (!resultat.ok) {
            setErreur(resultat.erreur);
            return;
          }
        }
      } else {
        const creation = versCreation(saisie);
        if (!creation) return;
        const resultat = await creerBrouillon(creation);
        if (!resultat.ok) {
          setErreur(resultat.erreur);
          return;
        }
        publicationId = resultat.id;
      }

      // 2. Le geste demandé, s'il y en a un de plus.
      const dejaProgrammee = publication?.statut === "PROGRAMME";
      let suite: { ok: true } | { ok: false; erreur: string } = { ok: true };
      if (voulu === "programmer" && !dejaProgrammee) {
        suite = await programmerPublication({ id: publicationId });
      } else if (voulu === "validation") {
        suite = await envoyerPublicationEnValidation({ id: publicationId });
      }

      const enregistre = publication ? "Modifications enregistrées" : "Brouillon enregistré";
      if (!suite.ok) {
        setErreur(
          voulu === "programmer"
            ? `${enregistre}, mais la publication n'est pas programmée. ${suite.erreur}`
            : `${enregistre}, mais la publication n'est pas partie en validation. ${suite.erreur}`,
        );
      } else if (voulu === "programmer") {
        toast.success(
          dejaProgrammee ? "Modifications enregistrées." : "Publication programmée.",
        );
      } else if (voulu === "validation") {
        toast.success("Publication envoyée en validation au client.");
      } else {
        toast.success(`${enregistre}.`);
      }

      // 3. Repartir de l'état enregistré.
      departVoulu.current = true;
      if (publication) {
        onEnregistre();
      } else {
        enRoute = true;
        router.replace(`/planner/publications/${publicationId}`);
      }
    } finally {
      if (!enRoute) setGeste(null);
    }
  }

  const canauxProposes = canaux.filter(
    (c) => c.actif || saisie.cibles.some((cible) => cible.canalId === c.id),
  );
  const apercus: CanalApercu[] = saisie.cibles.map((cible) => ({
    canalId: cible.canalId,
    reseau: cible.reseau,
    libelle: canaux.find((c) => c.id === cible.canalId)?.libelle ?? RESEAUX[cible.reseau].libelle,
    format: cible.format,
    texte: cible.textePropre ? cible.texte : null,
    titre: cible.titre,
    options: cible.options,
  }));
  const reseauxSansCommentaire = [
    ...new Set(
      saisie.cibles.filter((c) => !RESEAUX[c.reseau].premierCommentaire).map((c) => c.reseau),
    ),
  ];
  const pointsBloquants = [
    ...controle.bloquants,
    ...(sansDate && saisie.cibles.length > 0 ? ["Choisis la date et l'heure de publication."] : []),
  ];

  return (
    <>
      {/* ───────── Formulaire ───────── */}
      <div className="min-w-0 space-y-5">
        {publication && <BandeauValidation publication={publication} remiseAZero={remiseAZero} />}

        <CarteSection titre="Client et canaux" icone={Megaphone} teinte="coral">
          <div className="space-y-5">
            <div>
              <label
                id={`${id}-client-libelle`}
                htmlFor={`${id}-client`}
                className={CLASSE_LIBELLE}
              >
                Client
              </label>
              <ChoixClient
                id={`${id}-client`}
                idLibelle={`${id}-client-libelle`}
                marques={
                  publication && marque
                    ? [marque]
                    : marques
                }
                valeur={saisie.marqueId}
                onChange={(marqueId) => setSaisie((s) => changerDeClient(s, marqueId))}
                disabled={publication !== null || occupe}
                decritPar={`${id}-client-aide`}
              />
              <p id={`${id}-client-aide`} className={CLASSE_AIDE}>
                {publication
                  ? "Le client ne se change plus. Pour un autre client, duplique la publication."
                  : saisie.cibles.length > 0 || saisie.medias.length > 0
                    ? "Changer de client retire les canaux et les médias déjà choisis."
                    : "Ses canaux et sa médiathèque s'affichent juste après."}
              </p>
            </div>

            {marque && (
              <ChoixCanaux
                marque={marque}
                canaux={canauxProposes}
                choisis={saisie.cibles.map((c) => c.canalId)}
                onBasculer={(canal) => setSaisie((s) => basculerCanal(s, canal, canaux))}
                disabled={occupe}
              />
            )}
          </div>
        </CarteSection>

        {marque && (
          <>
            <CarteSection titre="Texte" icone={Type} teinte="navy">
              <div>
                <label htmlFor={`${id}-texte`} className={CLASSE_LIBELLE}>
                  Texte commun à tous les canaux
                </label>
                <textarea
                  id={`${id}-texte`}
                  value={saisie.texte}
                  onChange={(e) => setSaisie((s) => ({ ...s, texte: e.target.value }))}
                  rows={7}
                  disabled={occupe}
                  aria-describedby={`${id}-compteurs`}
                  placeholder="Écris ici ce qui sera publié…"
                  className={CLASSE_ZONE_TEXTE}
                />
                <ul
                  id={`${id}-compteurs`}
                  className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5"
                  aria-label="Longueur du texte par réseau"
                >
                  {compteurs.length === 0 ? (
                    <li className="text-xs font-semibold text-muted-foreground tabular-nums">
                      {formatNombre(saisie.texte.length)}{" "}
                      {saisie.texte.length > 1 ? "caractères" : "caractère"}
                    </li>
                  ) : (
                    compteurs.map((compteur) => (
                      <li
                        key={compteur.reseau}
                        className={cn(
                          "inline-flex items-center gap-1.5 text-xs tabular-nums",
                          compteur.depasse
                            ? "font-extrabold text-alert-700"
                            : "font-semibold text-muted-foreground",
                        )}
                      >
                        <PastilleReseau reseau={compteur.reseau} taille="xs" />
                        <span>
                          {formatNombre(compteur.longueur)}
                          {compteur.max !== null && ` / ${formatNombre(compteur.max)}`}
                          {compteur.hashtagsMax !== null &&
                            ` · ${compteur.hashtags} / ${compteur.hashtagsMax} hashtags`}
                          {compteur.depasse && <span className="sr-only"> (limite dépassée)</span>}
                        </span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </CarteSection>

            {saisie.cibles.length > 0 && (
              <CarteSection
                titre="Réglages par canal"
                icone={SlidersHorizontal}
                teinte="bleu"
                description="Format, texte propre et options de chaque canal choisi."
              >
                <div className="space-y-2.5">
                  {saisie.cibles.map((cible) => (
                    <ReglagesCanal
                      key={cible.canalId}
                      cible={cible}
                      libelle={
                        canaux.find((c) => c.id === cible.canalId)?.libelle ??
                        RESEAUX[cible.reseau].libelle
                      }
                      fuseau={fuseau}
                      texteCommun={saisie.texte}
                      medias={saisie.medias}
                      marqueId={marque.id}
                      controle={controle.parCible[cible.canalId]}
                      onChange={(modifier) =>
                        setSaisie((s) => remplacerCible(s, cible.canalId, modifier))
                      }
                      onRetirer={() =>
                        setSaisie((s) =>
                          basculerCanal(s, { id: cible.canalId, reseau: cible.reseau, ordre: 0 }),
                        )
                      }
                      disabled={occupe}
                    />
                  ))}
                </div>
              </CarteSection>
            )}

            <CarteSection
              titre="Médias"
              icone={Images}
              teinte="violet"
              description="Images, vidéos ou document, dans l'ordre de publication."
            >
              <SelecteurMedias
                key={marque.id}
                marqueId={marque.id}
                valeur={saisie.medias}
                onChange={(medias) => setSaisie((s) => ({ ...s, medias }))}
                max={limites.max}
                types={limites.types}
              />
            </CarteSection>

            <CarteSection titre="Date et heure" icone={CalendarClock} teinte="turquoise">
              <div className="space-y-3">
                <ChampDateHeure
                  valeur={saisie.heureLocale}
                  onChange={(heureLocale) => setSaisie((s) => ({ ...s, heureLocale }))}
                  fuseau={fuseau}
                  min={aujourdhuiLocal(maintenant, fuseau)}
                  disabled={occupe}
                  erreur={
                    controlesDemandes && sansDate
                      ? "Choisis la date et l'heure pour programmer la publication."
                      : null
                  }
                  aide="Un brouillon peut rester sans date."
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-bold text-muted-foreground">Raccourcis</span>
                  {LIBELLES_RACCOURCIS.map((libelle, index) => (
                    <button
                      key={libelle}
                      type="button"
                      disabled={occupe}
                      onClick={() =>
                        setSaisie((s) => ({
                          ...s,
                          heureLocale: choixRapides(new Date(), fuseau)[index].valeur,
                        }))
                      }
                      className="inline-flex min-h-10 items-center rounded-[12px] border border-border-strong bg-card px-3 text-[13px] font-bold text-foreground transition-colors outline-none hover:bg-navy-50 focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100 disabled:opacity-50"
                    >
                      {libelle}
                    </button>
                  ))}
                </div>
              </div>
            </CarteSection>

            {/* Options rarement utiles : repliées. */}
            <section className="min-w-0 rounded-[20px] border border-border bg-card shadow-arena">
              <button
                type="button"
                onClick={() => setPlusOuvert((o) => !o)}
                aria-expanded={plusOuvert}
                aria-controls={`${id}-plus`}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-[20px] px-5 py-3 text-left outline-none hover:bg-navy-50 focus-visible:ring-4 focus-visible:ring-navy-100 sm:px-6"
              >
                <span>
                  <span className="block text-sm font-extrabold text-foreground">
                    Premier commentaire et libellé interne
                  </span>
                  <span className="block text-xs font-medium text-muted-foreground">
                    Facultatif
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-transform",
                    plusOuvert && "rotate-180",
                  )}
                />
              </button>
              {plusOuvert && (
                <div id={`${id}-plus`} className="space-y-4 border-t border-border p-5 sm:p-6">
                  <div>
                    <label htmlFor={`${id}-commentaire`} className={CLASSE_LIBELLE}>
                      Premier commentaire
                    </label>
                    <textarea
                      id={`${id}-commentaire`}
                      value={saisie.premierCommentaire}
                      onChange={(e) =>
                        setSaisie((s) => ({ ...s, premierCommentaire: e.target.value }))
                      }
                      rows={3}
                      maxLength={PREMIER_COMMENTAIRE_MAX}
                      disabled={occupe}
                      aria-describedby={`${id}-commentaire-aide`}
                      className={CLASSE_ZONE_TEXTE}
                    />
                    <p id={`${id}-commentaire-aide`} className={CLASSE_AIDE}>
                      Publié juste après la publication, sous ton nom de compte (pratique pour les
                      hashtags ou un lien).
                      {reseauxSansCommentaire.length > 0 &&
                        ` Il ne part pas ${reseauxSansCommentaire.map((r) => RESEAUX[r].sur).join(", ")}.`}
                    </p>
                  </div>
                  <div>
                    <label htmlFor={`${id}-libelle`} className={CLASSE_LIBELLE}>
                      Libellé interne
                    </label>
                    <input
                      id={`${id}-libelle`}
                      type="text"
                      value={saisie.titre}
                      onChange={(e) => setSaisie((s) => ({ ...s, titre: e.target.value }))}
                      maxLength={TITRE_INTERNE_MAX}
                      disabled={occupe}
                      aria-describedby={`${id}-libelle-aide`}
                      className={CLASSE_CHAMP}
                    />
                    <p id={`${id}-libelle-aide`} className={CLASSE_AIDE}>
                      Un nom pour retrouver la publication dans les listes. Il n&apos;est jamais
                      publié, mais le client le voit dans son espace.
                    </p>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* ───────── Aperçu ───────── */}
      <aside aria-label="Aperçu" className="min-w-0 lg:sticky lg:top-4 lg:row-span-2 lg:self-start">
        <h2 className="mb-3 font-display text-lg font-extrabold tracking-[-0.02em] text-foreground">
          Aperçu
        </h2>
        <Apercus
          canaux={apercus}
          texte={saisie.texte}
          medias={saisie.medias}
          marque={marque ?? undefined}
          heureLocale={saisie.heureLocale}
          fuseau={fuseau}
          premierCommentaire={saisie.premierCommentaire}
        />
      </aside>

      {/* ───────── Contrôles et boutons ───────── */}
      <div className="min-w-0 space-y-4">
        {marque && (
          <div
            ref={resume}
            tabIndex={-1}
            role="region"
            aria-label="Contrôles avant programmation"
            aria-live="polite"
            className="space-y-2.5 rounded-[14px] outline-none focus-visible:ring-4 focus-visible:ring-navy-100"
          >
            {pointsBloquants.length > 0 && (
              <Encart
                teinte="rouge"
                icone={CircleAlert}
                titre={
                  pointsBloquants.length > 1
                    ? `${pointsBloquants.length} points à corriger avant de programmer`
                    : "Un point à corriger avant de programmer"
                }
              >
                <ul className="list-disc space-y-0.5 pl-4">
                  {pointsBloquants.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </Encart>
            )}
            {controle.avertissements.length > 0 && (
              <Encart teinte="or" icone={TriangleAlert} titre="À vérifier (sans bloquer)">
                <ul className="list-disc space-y-0.5 pl-4">
                  {controle.avertissements.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              </Encart>
            )}
            {pointsBloquants.length === 0 && saisie.cibles.length > 0 && (
              <Encart teinte="vert" icone={CircleCheck}>
                <p className="font-bold">
                  Rien à corriger : le contenu respecte les règles de chaque réseau.
                </p>
              </Encart>
            )}
          </div>
        )}

        {remiseAZero && (
          <Encart teinte="or" icone={TriangleAlert} titre="La validation sera à refaire" vivant>
            <p>
              Tu as modifié le contenu d&apos;une publication{" "}
              {publication?.validation === "APPROUVEE"
                ? "déjà approuvée"
                : "que le client est en train de relire"}
              . En enregistrant, son accord ne vaudra plus : il faudra la lui renvoyer.
            </p>
          </Encart>
        )}

        {erreur && (
          <Encart teinte="rouge" icone={CircleAlert} alerte>
            <p className="font-bold">{erreur}</p>
          </Encart>
        )}

        {marque && (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <BoutonGeste
              geste={actions.principal}
              libelle={actions.libelles[actions.principal]}
              principal
              enCours={geste}
              desactive={actions.principal === "enregistrer" && publication !== null && !modifiee}
              onClick={lancer}
            />
            {actions.secondaires.map((secondaire) => (
              <BoutonGeste
                key={secondaire}
                geste={secondaire}
                libelle={actions.libelles[secondaire]}
                enCours={geste}
                desactive={secondaire === "enregistrer" && publication !== null && !modifiee}
                onClick={lancer}
              />
            ))}
            {publication && (
              <div className="sm:ml-auto">
                <MenuActions
                  publication={publication}
                  marques={marques}
                  modifsNonEnregistrees={modifiee}
                  occupe={occupe}
                  minCopie={aujourdhuiLocal(maintenant, fuseau)}
                  onAvantDepart={() => {
                    departVoulu.current = true;
                  }}
                />
              </div>
            )}
          </div>
        )}
        <p className="text-xs font-medium text-muted-foreground" role="status">
          {!marque
            ? "Commence par choisir le client : ses canaux et sa médiathèque s'afficheront."
            : modifiee
              ? "Des modifications ne sont pas encore enregistrées."
              : publication
                ? "Tout est enregistré."
                : "Rien n'est enregistré tant que tu n'as pas cliqué sur un des boutons."}
        </p>
      </div>
    </>
  );
}

// ───────────────────────── Boutons ─────────────────────────

function BoutonGeste({
  geste,
  libelle,
  principal = false,
  enCours,
  desactive = false,
  onClick,
}: {
  geste: GesteEditeur;
  libelle: string;
  principal?: boolean;
  /** Geste en cours sur l'écran, ou null. */
  enCours: GesteEditeur | null;
  desactive?: boolean;
  onClick(geste: GesteEditeur): void;
}) {
  const Icone = ICONES_GESTE[geste];
  const actif = enCours === geste;
  return (
    <Button
      type="button"
      variant={principal ? "hero" : "outline"}
      size="lg"
      disabled={enCours !== null || desactive}
      title={desactive ? "Aucune modification à enregistrer" : undefined}
      onClick={() => onClick(geste)}
      className="w-full sm:w-auto"
    >
      {actif ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Icone aria-hidden="true" />}
      {actif ? LIBELLES_EN_COURS[geste] : libelle}
    </Button>
  );
}

// ───────────────────────── Canaux ─────────────────────────

function ChoixCanaux({
  marque,
  canaux,
  choisis,
  onBasculer,
  disabled,
}: {
  marque: MarqueVue;
  canaux: readonly CanalVue[];
  choisis: readonly string[];
  onBasculer(canal: CanalVue): void;
  disabled: boolean;
}) {
  if (canaux.length === 0) {
    return (
      <Encart teinte="or" icone={TriangleAlert} titre="Ce client n'a pas encore de canal">
        <p>
          Ajoute ses comptes (Instagram, LinkedIn, fiche Google…) dans{" "}
          <Link
            href={`/planner/clients/${marque.id}?onglet=canaux`}
            className="font-bold text-info-700 underline underline-offset-2"
          >
            sa fiche client
          </Link>
          , puis reviens ici.
        </p>
      </Encart>
    );
  }

  return (
    <fieldset className="min-w-0 border-0 p-0" disabled={disabled}>
      <legend className={CLASSE_LIBELLE}>Sur quels canaux publier ?</legend>
      <div className="space-y-2.5">
        {LISTE_RESEAUX.filter((reseau) => canaux.some((c) => c.reseau === reseau)).map((reseau) => (
          <div
            key={reseau}
            role="group"
            aria-label={RESEAUX[reseau].libelle}
            className="flex min-w-0 flex-wrap items-center gap-1.5"
          >
            <span className="inline-flex w-full items-center gap-1.5 text-xs font-bold text-muted-foreground sm:w-32 sm:shrink-0">
              <PastilleReseau reseau={reseau} taille="sm" avecLibelle />
            </span>
            {canaux
              .filter((c) => c.reseau === reseau)
              .map((canal) => {
                const choisi = choisis.includes(canal.id);
                const aReconnecter =
                  canal.fournisseur !== "MANUEL" && canal.statutConnexion === "A_RECONNECTER";
                const nonConnecte =
                  canal.fournisseur !== "MANUEL" && canal.statutConnexion === "NON_CONNECTE";
                const alerte = !canal.actif
                  ? "désactivé"
                  : aReconnecter
                    ? "à reconnecter"
                    : nonConnecte
                      ? "pas encore connecté"
                      : null;
                return (
                  <button
                    key={canal.id}
                    type="button"
                    aria-pressed={choisi}
                    onClick={() => onBasculer(canal)}
                    title={alerte ? `Canal ${alerte}` : undefined}
                    className={cn(
                      "inline-flex min-h-10 max-w-full min-w-0 items-center gap-1.5 rounded-[12px] border px-3 text-[13px] font-bold transition-colors outline-none focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100 disabled:opacity-60",
                      choisi
                        ? "border-navy-700 bg-navy-700 text-white"
                        : "border-border-strong bg-card text-foreground hover:bg-navy-50",
                    )}
                  >
                    {choisi && <CircleCheck aria-hidden="true" className="size-4 shrink-0" />}
                    <span className="min-w-0 truncate">{canal.libelle}</span>
                    {alerte && (
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-extrabold",
                          choisi ? "bg-white text-gold-700" : "bg-gold-50 text-gold-700",
                        )}
                      >
                        <TriangleAlert aria-hidden="true" className="size-3" />
                        {alerte}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    </fieldset>
  );
}

// ───────────────────────── Bandeau de validation ─────────────────────────

/** Où en est l'accord du client, et ce qu'une modification changera (règle 3). */
function BandeauValidation({
  publication,
  remiseAZero,
}: {
  publication: PublicationVue;
  remiseAZero: boolean;
}) {
  if (publication.etat === "validation_en_retard") {
    return (
      <Encart teinte="rouge" icone={CircleAlert} titre="Validation en retard : rien n'est parti">
        <p>
          L&apos;heure prévue est passée sans l&apos;accord du client. Si tu l&apos;as reçu
          autrement, approuve en interne (dans « Autres actions ») : la publication partira au
          prochain passage. Sinon, choisis une nouvelle date.
        </p>
        {publication.dateProgrammee && publication.cibles.some((c) => c.format === "ARTICLE") && (
          <p>
            Sans validation, cet article sera mis en ligne tout seul le{" "}
            {formatLongDansFuseau(departSansValidation(publication.dateProgrammee), publication.fuseau)}. Pour
            l&apos;empêcher, annule-le ou remets-le en brouillon.
          </p>
        )}
      </Encart>
    );
  }
  if (publication.validation === "MODIFS_DEMANDEES") {
    return (
      <Encart teinte="violet" icone={TriangleAlert} titre="Le client a demandé une modification">
        <p>
          Sa demande est dans les commentaires, plus bas. Une fois la correction faite, valide-la dans
          « Retour du client » si ce bloc le propose, sinon renvoie la publication en validation.
        </p>
      </Encart>
    );
  }
  if (publication.validation === "APPROUVEE" || publication.validation === "EN_ATTENTE") {
    const approuvee = publication.validation === "APPROUVEE";
    return (
      <Encart
        teinte={remiseAZero ? "or" : approuvee ? "vert" : "bleu"}
        icone={remiseAZero ? TriangleAlert : approuvee ? CircleCheck : Send}
        titre={
          approuvee
            ? `Publication approuvée${publication.valideeParNom ? ` par ${publication.valideeParNom}` : ""}`
            : "Le client est en train de la relire"
        }
        vivant
      >
        {remiseAZero ? (
          <p>
            Tu as modifié le contenu : en enregistrant, la validation repartira de zéro et il
            faudra la renvoyer au client.
          </p>
        ) : (
          <p>
            Tu peux changer la date sans rien perdre. Si tu modifies le contenu (texte, médias,
            canaux, format), la validation repartira de zéro.
          </p>
        )}
      </Encart>
    );
  }
  return null;
}
