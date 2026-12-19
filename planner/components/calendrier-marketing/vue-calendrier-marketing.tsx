"use client";

/**
 * Calendrier marketing (contrat, section 66) : les 365 prochains jours, mois
 * par mois, avec recherche, pays et type. L'équipe ajoute ses propres dates.
 */
import { Loader2, Plus, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { ajouterDate, retirerDate } from "@/app/(app)/planner/calendrier-marketing/actions";
import { CarteSection } from "@planner/components/commun/carte-section";
import { CLASSE_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { LIBELLE_PAYS, LIBELLE_TYPE_DATE, type Pays, type TypeDate } from "@planner/lib/calendrier-marketing/dates";
import type { DateMarketing } from "@planner/lib/calendrier-marketing/regles";
import { cn } from "@planner/lib/utils";

const FILTRES_PAYS = { tous: "Tous les pays", CH: "Suisse", FR: "France" } as const;
type FiltrePays = keyof typeof FILTRES_PAYS;

const COULEUR_TYPE: Record<TypeDate, string> = {
  ferie: "bg-alert-50 text-alert-700",
  commerce: "bg-gold-50 text-gold-700",
  fete: "bg-info-50 text-info-700",
  journee: "bg-win-50 text-win-700",
};

const sansAccents = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const enDate = (jour: string) => new Date(`${jour}T12:00:00Z`);
const libelleJour = (jour: string) => enDate(jour).toLocaleDateString("fr-CH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const libelleMois = (jour: string) => enDate(jour).toLocaleDateString("fr-CH", { month: "long", year: "numeric", timeZone: "UTC" });

export function VueCalendrierMarketing({ depuis, dates }: { depuis: string; dates: DateMarketing[] }) {
  const id = useId();
  const [recherche, setRecherche] = useState("");
  const [pays, setPays] = useState<FiltrePays>("tous");
  const [types, setTypes] = useState<Set<TypeDate>>(new Set(["ferie", "commerce", "fete", "journee"]));

  const visibles = useMemo(() => {
    const q = sansAccents(recherche.trim());
    return dates.filter(
      (d) => types.has(d.type) && (pays === "tous" || d.pays === "INT" || d.pays === pays) && (!q || sansAccents(`${d.nom} ${d.lieu ?? ""} ${d.note ?? ""}`).includes(q)),
    );
  }, [dates, recherche, pays, types]);

  const parMois = useMemo(() => {
    const groupes = new Map<string, Map<string, DateMarketing[]>>();
    for (const d of visibles) {
      const mois = d.date.slice(0, 7);
      const jours = groupes.get(mois) ?? new Map<string, DateMarketing[]>();
      jours.set(d.date, [...(jours.get(d.date) ?? []), d]);
      groupes.set(mois, jours);
    }
    return [...groupes.entries()];
  }, [visibles]);

  function basculer(t: TypeDate) {
    setTypes((avant) => {
      const apres = new Set(avant);
      if (apres.has(t) && apres.size > 1) apres.delete(t);
      else apres.add(t);
      return apres;
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-3.5 shadow-arena">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="relative">
            <label htmlFor={`${id}-q`} className="sr-only">
              Chercher une date
            </label>
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id={`${id}-q`}
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Chocolat, fête des mères, Genève…"
              className={cn(CLASSE_CHAMP, "pl-9")}
            />
          </div>
          <div role="group" aria-label="Pays" className="flex flex-wrap gap-2">
            {(Object.keys(FILTRES_PAYS) as FiltrePays[]).map((p) => (
              <Button key={p} type="button" size="lg" variant={p === pays ? "default" : "outline"} aria-pressed={p === pays} onClick={() => setPays(p)}>
                {FILTRES_PAYS[p]}
              </Button>
            ))}
          </div>
        </div>
        <div role="group" aria-label="Types de dates" className="flex flex-wrap gap-2">
          {(Object.keys(LIBELLE_TYPE_DATE) as TypeDate[]).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={types.has(t)}
              onClick={() => basculer(t)}
              className={cn(
                "rounded-full px-3 py-1.5 text-xs font-bold transition-opacity",
                COULEUR_TYPE[t],
                types.has(t) ? "" : "opacity-40 line-through",
              )}
            >
              {LIBELLE_TYPE_DATE[t]}
            </button>
          ))}
        </div>
      </div>

      <AjouterDate />

      {parMois.length === 0 && <p className="text-sm text-muted-foreground">Aucune date ne correspond.</p>}
      {parMois.map(([mois, jours]) => (
        <CarteSection key={mois} id={`mois-${mois}`} titre={libelleMois(`${mois}-01`)} teinte="coral">
          <ul className="flex flex-col divide-y divide-border">
            {[...jours.entries()].map(([jour, items]) => (
              <li key={jour} className={cn("flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:gap-4", jour === depuis && "rounded-[10px] bg-coral-50/60 px-2")}>
                <span className={cn("w-28 shrink-0 text-[13px] font-extrabold text-foreground capitalize", jour === depuis && "text-coral-600")}>
                  {jour === depuis ? `Aujourd'hui · ${libelleJour(jour)}` : libelleJour(jour)}
                </span>
                <ul className="flex min-w-0 flex-1 flex-col gap-1.5">
                  {items.map((d) => (
                    <LigneDate key={`${d.nom}|${d.pays}|${d.ajoutId ?? ""}`} date={d} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </CarteSection>
      ))}
    </div>
  );
}

function LigneDate({ date: d }: { date: DateMarketing }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-foreground">
      <span className="font-bold break-words">{d.nom}</span>
      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", COULEUR_TYPE[d.type])}>{LIBELLE_TYPE_DATE[d.type]}</span>
      {d.pays !== "INT" && <span className="rounded-full bg-navy-50 px-2 py-0.5 text-[11px] font-bold text-navy-700">{LIBELLE_PAYS[d.pays]}</span>}
      {d.lieu && <span className="text-xs text-muted-foreground">{d.lieu}</span>}
      {d.note && <span className="w-full text-xs text-muted-foreground">{d.note}</span>}
      {d.ajoutId && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={enCours}
          aria-label={`Retirer « ${d.nom} »`}
          onClick={() =>
            demarrer(async () => {
              const r = await retirerDate(d.ajoutId!);
              if (!r.ok) return void toast.error(r.erreur);
              toast.success("Date retirée.");
              router.refresh();
            })
          }
        >
          {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Trash2 aria-hidden="true" />}
        </Button>
      )}
    </li>
  );
}

function AjouterDate() {
  const id = useId();
  const router = useRouter();
  const vide = { nom: "", date: "", chaqueAnnee: true, pays: "INT" as Pays, type: "journee" as TypeDate, lieu: "", note: "" };
  const [s, setS] = useState(vide);
  const [enCours, demarrer] = useTransition();

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    demarrer(async () => {
      const r = await ajouterDate({ ...s, lieu: s.lieu.trim() || null, note: s.note.trim() || null });
      if (!r.ok) return void toast.error(r.erreur);
      toast.success("Date ajoutée : les agents la voient aussi.");
      setS(vide);
      router.refresh();
    });
  }

  return (
    <details className="rounded-[16px] border border-border bg-card p-3.5 shadow-arena">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-extrabold text-foreground">
        <Plus aria-hidden="true" className="size-4" />
        Ajouter une date (un salon, une fête locale, le Nouvel An chinois…)
      </summary>
      <form onSubmit={envoyer} className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
            Nom
          </label>
          <input id={`${id}-nom`} value={s.nom} maxLength={140} disabled={enCours} onChange={(e) => setS({ ...s, nom: e.target.value })} className={CLASSE_CHAMP} />
        </div>
        <div>
          <label htmlFor={`${id}-date`} className={CLASSE_LIBELLE}>
            Date
          </label>
          <input id={`${id}-date`} type="date" value={s.date} disabled={enCours} onChange={(e) => setS({ ...s, date: e.target.value })} className={CLASSE_CHAMP} />
        </div>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-foreground">
          <input type="checkbox" checked={s.chaqueAnnee} disabled={enCours} onChange={(e) => setS({ ...s, chaqueAnnee: e.target.checked })} />
          Revient chaque année à la même date
        </label>
        <div>
          <label htmlFor={`${id}-pays`} className={CLASSE_LIBELLE}>
            Pays
          </label>
          <select id={`${id}-pays`} value={s.pays} disabled={enCours} onChange={(e) => setS({ ...s, pays: e.target.value as Pays })} className={CLASSE_CHAMP}>
            {(Object.keys(LIBELLE_PAYS) as Pays[]).map((p) => (
              <option key={p} value={p}>
                {LIBELLE_PAYS[p]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-type`} className={CLASSE_LIBELLE}>
            Type
          </label>
          <select id={`${id}-type`} value={s.type} disabled={enCours} onChange={(e) => setS({ ...s, type: e.target.value as TypeDate })} className={CLASSE_CHAMP}>
            {(Object.keys(LIBELLE_TYPE_DATE) as TypeDate[]).map((t) => (
              <option key={t} value={t}>
                {LIBELLE_TYPE_DATE[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-lieu`} className={CLASSE_LIBELLE}>
            Lieu (facultatif)
          </label>
          <input id={`${id}-lieu`} value={s.lieu} maxLength={80} disabled={enCours} placeholder="Valais, Genève…" onChange={(e) => setS({ ...s, lieu: e.target.value })} className={CLASSE_CHAMP} />
        </div>
        <div>
          <label htmlFor={`${id}-note`} className={CLASSE_LIBELLE}>
            Note pour les agents (facultatif)
          </label>
          <input id={`${id}-note`} value={s.note} maxLength={300} disabled={enCours} placeholder="Utile pour les restaurants…" onChange={(e) => setS({ ...s, note: e.target.value })} className={CLASSE_CHAMP} />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" size="lg" disabled={enCours || !s.nom.trim() || !s.date}>
            {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Plus aria-hidden="true" />}
            Ajouter
          </Button>
        </div>
      </form>
    </details>
  );
}
