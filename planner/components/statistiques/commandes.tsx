"use client";

/**
 * Commandes de l'écran « Statistiques » : filtres (période, comparaison, client, réseau),
 * bouton « Relever maintenant » et saisie à la main du nombre d'abonnés.
 */
import type { Reseau } from "@myc/planner-prisma";
import { CalendarDays, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { releverMaintenant, saisirAbonnes } from "@/app/(app)/planner/statistiques/actions";
import { CLASSE_CHAMP, CLASSE_CHAMP_PETIT, CLASSE_LIBELLE, CLASSE_LISTE_PETITE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { pluriel } from "@planner/lib/format";
import { RESEAUX } from "@planner/lib/reseaux";
import {
  adresseStats,
  JOURS_MAX_PERIODE,
  jourValide,
  nombreDeJours,
  PERIODES_STATS,
  periodeComparee,
  type ComparaisonStats,
  type CriteresStats,
  type Periode,
} from "@planner/lib/statistiques/criteres";
import { cn } from "@planner/lib/utils";

const CLASSE_CHOIX = "inline-flex h-8 items-center rounded-[10px] px-3 text-[13px] font-bold whitespace-nowrap transition-colors";
const CLASSE_CHOIX_ACTIF = "bg-primary text-primary-foreground";
const CLASSE_CHOIX_INACTIF = "text-muted-foreground hover:bg-navy-50 hover:text-foreground";

/** Les deux dates d'une saisie au calendrier, ou la raison pour laquelle elles ne vont pas. */
function verifierDates(du: string, au: string, aujourdhui: string): string | null {
  if (!jourValide(du) || !jourValide(au)) return "Il faut les deux dates.";
  if (du > au) return "La première date doit être avant la seconde.";
  if (au > aujourdhui) return "La période ne peut pas dépasser aujourd'hui.";
  if (nombreDeJours(du, au) > JOURS_MAX_PERIODE) return "La période ne peut pas dépasser un an.";
  return null;
}

/** Deux dates « Du … au … » et leur bouton : le calendrier est celui du navigateur. */
function SaisieDates({
  titre,
  du,
  au,
  max,
  erreur,
  enCours,
  surDu,
  surAu,
  surValider,
}: {
  titre: string;
  du: string;
  au: string;
  max: string;
  erreur: string | null;
  enCours: boolean;
  surDu: (valeur: string) => void;
  surAu: (valeur: string) => void;
  surValider: () => void;
}) {
  const id = useId();
  return (
    <form
      noValidate
      aria-label={titre}
      className="flex flex-wrap items-end gap-3 rounded-[14px] border border-border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault();
        surValider();
      }}
    >
      <p className="w-full text-xs font-bold text-foreground">{titre}</p>
      <div className="w-[150px]">
        <label htmlFor={`${id}-du`} className={CLASSE_LIBELLE}>
          Du
        </label>
        <input
          id={`${id}-du`}
          type="date"
          className={CLASSE_CHAMP_PETIT}
          value={du}
          max={au && au < max ? au : max}
          onChange={(e) => surDu(e.target.value)}
          aria-invalid={erreur ? true : undefined}
          aria-describedby={erreur ? `${id}-erreur` : undefined}
        />
      </div>
      <div className="w-[150px]">
        <label htmlFor={`${id}-au`} className={CLASSE_LIBELLE}>
          Au
        </label>
        <input
          id={`${id}-au`}
          type="date"
          className={CLASSE_CHAMP_PETIT}
          value={au}
          min={du || undefined}
          max={max}
          onChange={(e) => surAu(e.target.value)}
          aria-invalid={erreur ? true : undefined}
          aria-describedby={erreur ? `${id}-erreur` : undefined}
        />
      </div>
      <Button type="submit" disabled={enCours}>
        {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
        Afficher
      </Button>
      {erreur && (
        <p id={`${id}-erreur`} role="alert" className="w-full text-xs font-bold text-alert-700">
          {erreur}
        </p>
      )}
    </form>
  );
}

/**
 * Période et comparaison, pour le résumé comme pour le détail d'un compte :
 * 7, 30, 90, 180 ou 365 derniers jours, ou deux dates au calendrier ; puis, si on
 * veut, la période à laquelle comparer. `children` : d'autres filtres sur la même ligne.
 */
export function FiltresPeriode({
  criteres,
  periode,
  aujourdhui,
  base,
  children,
}: {
  criteres: CriteresStats;
  /** La période affichée : elle remplit le calendrier à son ouverture. */
  periode: Periode;
  /** Le jour d'aujourd'hui, en heure suisse (« 2026-12-08 ») : dernière date qu'on peut choisir. */
  aujourdhui: string;
  base?: string;
  children?: React.ReactNode;
}) {
  const id = useId();
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const auChoix = Boolean(criteres.du && criteres.au);
  const [calendrier, setCalendrier] = useState(auChoix);
  const [du, setDu] = useState(periode.debut);
  const [au, setAu] = useState(periode.fin);
  const [erreur, setErreur] = useState<string | null>(null);

  const precedente = periodeComparee({ jours: criteres.jours, comparer: "precedente" }, periode) as Periode;
  const [autreComparaison, setAutreComparaison] = useState(criteres.comparer === "choisie");
  const [compareDu, setCompareDu] = useState(criteres.compareDu ?? precedente.debut);
  const [compareAu, setCompareAu] = useState(criteres.compareAu ?? precedente.fin);
  const [erreurComparee, setErreurComparee] = useState<string | null>(null);

  const aller = (changement: Partial<CriteresStats>) =>
    demarrer(() => router.replace(adresseStats({ ...criteres, ...changement }, base), { scroll: false }));

  function ouvrirCalendrier() {
    if (!calendrier) {
      setDu(periode.debut);
      setAu(periode.fin);
      setErreur(null);
    }
    setCalendrier(!calendrier);
  }

  function validerDates() {
    const probleme = verifierDates(du, au, aujourdhui);
    setErreur(probleme);
    if (!probleme) aller({ du, au });
  }

  function choisirComparaison(valeur: string) {
    if (valeur === "choisie") {
      setCompareDu(criteres.compareDu ?? precedente.debut);
      setCompareAu(criteres.compareAu ?? precedente.fin);
      setErreurComparee(null);
      setAutreComparaison(true);
      return;
    }
    setAutreComparaison(false);
    aller({ comparer: (valeur || null) as ComparaisonStats | null, compareDu: null, compareAu: null });
  }

  function validerComparaison() {
    const probleme = verifierDates(compareDu, compareAu, aujourdhui);
    setErreurComparee(probleme);
    if (!probleme) aller({ comparer: "choisie", compareDu, compareAu });
  }

  return (
    <div aria-busy={enCours} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div
          role="group"
          aria-label="Période"
          className="inline-flex max-w-full flex-wrap rounded-[12px] border border-border-strong bg-card p-0.5"
        >
          {PERIODES_STATS.map((jours) => {
            const choisi = !auChoix && criteres.jours === jours;
            return (
              <Link
                key={jours}
                href={adresseStats({ ...criteres, jours, du: null, au: null }, base)}
                scroll={false}
                aria-current={choisi ? "true" : undefined}
                onClick={() => setCalendrier(false)}
                className={cn(CLASSE_CHOIX, choisi ? CLASSE_CHOIX_ACTIF : CLASSE_CHOIX_INACTIF)}
              >
                {jours} jours
              </Link>
            );
          })}
          <button
            type="button"
            aria-expanded={calendrier}
            aria-controls={`${id}-calendrier`}
            aria-current={auChoix ? "true" : undefined}
            onClick={ouvrirCalendrier}
            className={cn(CLASSE_CHOIX, "gap-1.5", auChoix ? CLASSE_CHOIX_ACTIF : CLASSE_CHOIX_INACTIF)}
          >
            <CalendarDays aria-hidden="true" className="size-3.5" />
            Dates au choix
          </button>
        </div>

        <div className="min-w-[200px] flex-1 sm:max-w-[290px]">
          <label htmlFor={`${id}-comparer`} className="sr-only">
            Comparer à une autre période
          </label>
          <select
            id={`${id}-comparer`}
            className={CLASSE_LISTE_PETITE}
            value={autreComparaison ? "choisie" : (criteres.comparer ?? "")}
            onChange={(e) => choisirComparaison(e.target.value)}
          >
            <option value="">Sans comparaison</option>
            <option value="precedente">Comparer à la période précédente</option>
            <option value="annee">Comparer à la même période, un an avant</option>
            <option value="choisie">Comparer à d&apos;autres dates…</option>
          </select>
        </div>

        {children}
        {enCours && <Loader2 aria-hidden="true" className="mb-2 size-4 animate-spin text-muted-foreground" />}
      </div>

      <div id={`${id}-calendrier`} className={calendrier || autreComparaison ? "flex flex-wrap items-start gap-3" : "hidden"}>
        {calendrier && (
          <SaisieDates
            titre="Période à regarder"
            du={du}
            au={au}
            max={aujourdhui}
            erreur={erreur}
            enCours={enCours}
            surDu={setDu}
            surAu={setAu}
            surValider={validerDates}
          />
        )}
        {autreComparaison && (
          <SaisieDates
            titre="Période à comparer"
            du={compareDu}
            au={compareAu}
            max={aujourdhui}
            erreur={erreurComparee}
            enCours={enCours}
            surDu={setCompareDu}
            surAu={setCompareAu}
            surValider={validerComparaison}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Libellés du filtre réseau qui disent ce que la catégorie regroupe (contrat section 31) :
 * « Site web » couvre ses deux moteurs de recherche, « Fiche Google » inclut Bing Places.
 * Les autres réseaux gardent leur libellé habituel.
 */
const LIBELLE_FILTRE_RESEAU: Partial<Record<Reseau, string>> = {
  SITE_WEB: "Site web (Search Console + Bing Webmaster)",
  GBP: "Fiche Google (+ Bing Places)",
};

export function FiltresStats({
  criteres,
  periode,
  aujourdhui,
  marques,
  reseaux,
}: {
  criteres: CriteresStats;
  periode: Periode;
  aujourdhui: string;
  marques: readonly { id: string; nom: string }[];
  /** Réseaux proposés (ceux pour lesquels un compte existe). */
  reseaux: readonly Reseau[];
}) {
  const id = useId();
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const aller = (changement: Partial<CriteresStats>) =>
    demarrer(() => router.replace(adresseStats({ ...criteres, ...changement }), { scroll: false }));

  return (
    <FiltresPeriode criteres={criteres} periode={periode} aujourdhui={aujourdhui}>
      <div className="min-w-[180px] flex-1 sm:max-w-[260px]">
        <label htmlFor={`${id}-client`} className="sr-only">
          Client
        </label>
        <select
          id={`${id}-client`}
          className={CLASSE_LISTE_PETITE}
          value={criteres.marqueId ?? ""}
          onChange={(e) => aller({ marqueId: e.target.value || null })}
        >
          <option value="">Tous les clients</option>
          {marques.map((m) => (
            <option key={m.id} value={m.id}>
              {m.nom}
            </option>
          ))}
        </select>
      </div>
      <div className="min-w-[160px] flex-1 sm:max-w-[220px]">
        <label htmlFor={`${id}-reseau`} className="sr-only">
          Réseau
        </label>
        <select
          id={`${id}-reseau`}
          className={CLASSE_LISTE_PETITE}
          value={criteres.reseau ?? ""}
          onChange={(e) => aller({ reseau: (e.target.value || null) as Reseau | null })}
        >
          <option value="">Tous les réseaux</option>
          {reseaux.map((r) => (
            <option key={r} value={r}>
              {LIBELLE_FILTRE_RESEAU[r] ?? RESEAUX[r].libelle}
            </option>
          ))}
        </select>
      </div>
      {enCours && <Loader2 aria-hidden="true" className="mb-2 size-4 animate-spin text-muted-foreground" />}
    </FiltresPeriode>
  );
}

export function BoutonRelever({ marqueId }: { marqueId: string | null }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();

  function relever() {
    demarrer(async () => {
      const resultat = await releverMaintenant({ marqueId });
      if (!resultat.ok) {
        toast.error(resultat.erreur);
        return;
      }
      const f = resultat.fenetres;
      if (f.comptes > 0) {
        if (!f.posteAJour) {
          toast.warning(
            "LinkedIn et TikTok : le poste des fenêtres est à relancer pour lire les chiffres (arrête-le, puis « npm run poste »).",
          );
        } else if (f.demandees > 0) {
          toast.message(
            `${pluriel(f.demandees, "lecture demandée", "lectures demandées")} au poste des fenêtres (LinkedIn, TikTok)${f.posteEnLigne ? " : les chiffres arrivent dans quelques minutes." : " : elles partiront dès que le poste tournera."}`,
          );
        }
      }
      if (resultat.sansVues > 0 && resultat.motifSansVues) {
        toast.message(`Vues et portée absentes pour ${pluriel(resultat.sansVues, "compte")}. ${resultat.motifSansVues}`);
      }
      if (resultat.releves === 0 && resultat.echecs.length === 0) {
        if (f.comptes === 0) toast.message("Aucun compte n'est relié par une connexion officielle : il n'y a rien à relever.");
      } else if (resultat.echecs.length > 0) {
        toast.warning(
          `${pluriel(resultat.releves, "compte relevé", "comptes relevés")}. Sans réponse : ${resultat.echecs.slice(0, 4).join(", ")}${resultat.echecs.length > 4 ? "…" : ""}.`,
        );
      } else {
        toast.success(`${pluriel(resultat.releves, "compte relevé", "comptes relevés")}.`);
      }
      router.refresh();
    });
  }

  return (
    <Button type="button" variant="outline" onClick={relever} disabled={enCours}>
      {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <RefreshCw aria-hidden="true" />}
      {enCours ? "Relevé en cours…" : "Relever maintenant"}
    </Button>
  );
}

export function SaisieAbonnes({ canalId, actuel }: { canalId: string; actuel: number | null }) {
  const id = useId();
  const router = useRouter();
  const [valeur, setValeur] = useState(actuel === null ? "" : String(actuel));
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  function enregistrer(evenement: React.FormEvent) {
    evenement.preventDefault();
    const propre = valeur.replace(/['’\s]/g, "");
    if (!/^\d{1,10}$/.test(propre)) {
      setErreur("Écris un nombre entier, par exemple 1250.");
      return;
    }
    setErreur(null);
    demarrer(async () => {
      const resultat = await saisirAbonnes({ canalId, abonnes: Number(propre) });
      if (!resultat.ok) {
        setErreur(resultat.erreur);
        return;
      }
      toast.success("Chiffre enregistré pour aujourd'hui.");
      router.refresh();
    });
  }

  return (
    <form onSubmit={enregistrer} className="flex flex-wrap items-end gap-3" noValidate>
      <div className="w-full sm:w-56">
        <label htmlFor={`${id}-abonnes`} className={CLASSE_LIBELLE}>
          Abonnés aujourd&apos;hui
        </label>
        <input
          id={`${id}-abonnes`}
          inputMode="numeric"
          autoComplete="off"
          className={CLASSE_CHAMP}
          value={valeur}
          onChange={(e) => setValeur(e.target.value)}
          aria-invalid={erreur ? true : undefined}
          aria-describedby={erreur ? `${id}-erreur` : undefined}
          placeholder="1250"
        />
      </div>
      <Button type="submit" size="lg" disabled={enCours}>
        {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
        Enregistrer
      </Button>
      {erreur && (
        <p id={`${id}-erreur`} role="alert" className="w-full text-xs font-bold text-alert-700">
          {erreur}
        </p>
      )}
    </form>
  );
}
