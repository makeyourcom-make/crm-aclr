"use client";

/**
 * Fiche d'un client, onglet « Marque » (contrat, section 64) : ce que
 * l'agence attend du référencement, et le plan du blog sur douze mois. L'agent
 * s'en sert pour travailler sur le site et écrire les articles. Le client ne
 * voit ni l'un ni l'autre.
 */
import { CalendarRange, Loader2, Newspaper, Search, Sparkles, TriangleAlert } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { enregistrerPlan } from "@/app/(app)/planner/clients/actions-plan-site";
import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { formatDateHeure } from "@planner/lib/format";
import { libellePlateforme } from "@planner/lib/hebergement/regles";
import type { LigneVue, PlanVue } from "@planner/lib/plan-site";
import {
  CHAMP_MAX,
  debutParDefaut,
  FREQUENCES,
  LIBELLE_ETAT,
  lignesPerdues,
  recalerPlan,
  REFERENCEMENT_VIDE,
  RUBRIQUES_REFERENCEMENT,
  SUJET_MAX,
  type EtatLigne,
  type Frequence,
  type Referencement,
} from "@planner/lib/plan-site/regles";
import { cn } from "@planner/lib/utils";

const idTemporaire = () => `n${Math.random().toString(36).slice(2, 10)}`;

const COULEUR_ETAT: Record<EtatLigne, string> = {
  sans_sujet: "bg-navy-50 text-muted-foreground",
  a_ecrire: "bg-gold-50 text-gold-700",
  en_preparation: "bg-info-50 text-info-700",
  programme: "bg-info-50 text-info-700",
  en_ligne: "bg-win-50 text-win-700",
};

function jourCourt(jour: string): string {
  return new Date(`${jour}T12:00:00Z`).toLocaleDateString("fr-CH", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

interface BlogEdite {
  frequence: Frequence;
  debut: string;
  canalId: string | null;
  lignes: LigneVue[];
}

export function SectionPlanSite({ marqueId, vue: initiale, aujourdhui, erreurLecture }: { marqueId: string; vue: PlanVue | null; aujourdhui: string; erreurLecture: string | null }) {
  const id = useId();
  const [vue, setVue] = useState(initiale);
  const [ref, setRef] = useState<Referencement>(initiale?.plan?.referencement ?? REFERENCEMENT_VIDE);
  const [blog, setBlog] = useState<BlogEdite | null>(
    initiale?.plan?.blog ? { frequence: initiale.plan.blog.frequence, debut: initiale.plan.blog.debut, canalId: initiale.plan.blog.canalId, lignes: initiale.lignes } : null,
  );
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();

  if (erreurLecture || !vue) {
    return (
      <CarteSection titre="Référencement et blog" icone={Search} teinte="or">
        <Encart teinte="rouge" alerte>
          {erreurLecture ?? "Le plan du site n'a pas pu être lu."}
        </Encart>
      </CarteSection>
    );
  }

  const sitesActifs = vue.sites.filter((s) => s.actif);
  const siteChoisi = vue.sites.find((s) => s.id === blog?.canalId) ?? sitesActifs[0] ?? null;

  function creerPlan() {
    const debut = debutParDefaut(aujourdhui);
    setBlog({
      frequence: "mois",
      debut,
      canalId: sitesActifs[0]?.id ?? null,
      lignes: recalerPlan([], "mois", debut, idTemporaire).map((l) => ({ ...l, etat: "sans_sujet", titreArticle: null })),
    });
  }

  function recaler(frequence: Frequence, debut: string) {
    if (!blog || !/^\d{4}-\d{2}-\d{2}$/.test(debut)) return;
    const perdues = lignesPerdues(blog.lignes, frequence);
    if (perdues.length > 0 && !window.confirm(`${perdues.length} ligne(s) avec un sujet seront retirées du plan. Continuer ?`)) return;
    const parId = new Map(blog.lignes.map((l) => [l.id, l]));
    const lignes = recalerPlan(blog.lignes, frequence, debut, idTemporaire).map((l) => {
      const a = parId.get(l.id);
      return { ...l, etat: a?.etat ?? ("sans_sujet" as EtatLigne), titreArticle: a?.titreArticle ?? null };
    });
    setBlog({ ...blog, frequence, debut, lignes });
  }

  function changerLigne(ligneId: string, champ: "sujet" | "motCle", valeur: string) {
    setBlog((b) => (b ? { ...b, lignes: b.lignes.map((l) => (l.id === ligneId ? { ...l, [champ]: valeur, parAgent: undefined } : l)) } : b));
  }

  function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    demarrer(async () => {
      const r = await enregistrerPlan({
        marqueId,
        donnees: {
          referencement: ref,
          blog: blog
            ? { frequence: blog.frequence, debut: blog.debut, canalId: blog.canalId, lignes: blog.lignes.map(({ id: lid, date, sujet, motCle }) => ({ id: lid, date, sujet, motCle })) }
            : null,
          version: vue?.plan?.modifieLe ?? null,
        },
      });
      if (!r.ok) {
        setErreur(r.erreur);
        return;
      }
      setVue(r.vue);
      setRef(r.vue.plan?.referencement ?? REFERENCEMENT_VIDE);
      const b = r.vue.plan?.blog;
      setBlog(b ? { frequence: b.frequence, debut: b.debut, canalId: b.canalId, lignes: r.vue.lignes } : null);
      toast.success("Enregistré. L'agent s'en servira dès son prochain passage.");
    });
  }

  const remplies = blog?.lignes.filter((l) => l.sujet.trim()).length ?? 0;

  return (
    <form onSubmit={enregistrer} className="flex flex-col gap-5">
      <CarteSection
        id="referencement"
        titre="Référencement"
        icone={Search}
        teinte="or"
        description={
          vue.plan
            ? `Enregistré par ${vue.plan.modifiePar}, ${formatDateHeure(vue.plan.modifieLe)}. Lu par l'agent à chaque passage, avant de travailler sur le site. Le client ne le voit pas.`
            : "Ce que tu attends du référencement de ce client. L'agent le lit à chaque passage, avant de travailler sur le site. Le client ne le voit pas."
        }
      >
        <div className="grid gap-x-6 gap-y-5 lg:grid-cols-2">
          {RUBRIQUES_REFERENCEMENT.map(({ cle, titre, aide }) => (
            <div key={cle} className="min-w-0">
              <label htmlFor={`${id}-${cle}`} className={CLASSE_LIBELLE}>
                {titre}
              </label>
              <textarea
                id={`${id}-${cle}`}
                rows={3}
                maxLength={CHAMP_MAX}
                value={ref[cle]}
                onChange={(e) => setRef((a) => ({ ...a, [cle]: e.target.value }))}
                className={cn(CLASSE_ZONE_TEXTE, "field-sizing-content min-h-24")}
              />
              <p className={CLASSE_AIDE}>{aide}</p>
            </div>
          ))}
        </div>
      </CarteSection>

      <CarteSection
        id="plan-blog"
        titre="Plan du blog"
        icone={Newspaper}
        teinte="vert"
        description="Les sujets des articles sur douze mois. L'agent écrit l'article de chaque ligne quelques jours avant sa date, dans le style du site. Le client ne voit que les articles parus."
      >
        {vue.sites.length === 0 ? (
          <Encart icone={TriangleAlert} titre="Pas encore de site">
            Ajoute d&apos;abord le site internet de ce client dans l&apos;onglet « Canaux ».
          </Encart>
        ) : !blog ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">Aucun plan pour l&apos;instant.</p>
            <Button type="button" onClick={creerPlan}>
              <CalendarRange aria-hidden="true" />
              Créer le plan du blog
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-3">
              {vue.sites.length > 1 && (
                <div>
                  <label htmlFor={`${id}-site`} className={CLASSE_LIBELLE}>
                    Site
                  </label>
                  <select id={`${id}-site`} value={siteChoisi?.id ?? ""} onChange={(e) => setBlog({ ...blog, canalId: e.target.value || null })} className={CLASSE_CHAMP}>
                    {vue.sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.libelle}
                        {s.actif ? "" : " (désactivé)"}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor={`${id}-frequence`} className={CLASSE_LIBELLE}>
                  Fréquence
                </label>
                <select id={`${id}-frequence`} value={blog.frequence} onChange={(e) => recaler(e.target.value as Frequence, blog.debut)} className={CLASSE_CHAMP}>
                  {FREQUENCES.map((f) => (
                    <option key={f.cle} value={f.cle}>
                      {f.libelle}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${id}-debut`} className={CLASSE_LIBELLE}>
                  Premier article le
                </label>
                <input id={`${id}-debut`} type="date" value={blog.debut} onChange={(e) => recaler(blog.frequence, e.target.value)} className={CLASSE_CHAMP} />
              </div>
            </div>

            {siteChoisi && (
              <p className="text-[13px] text-muted-foreground">
                {siteChoisi.blogRegle
                  ? `Les articles partent seuls sur ${siteChoisi.adresse ?? siteChoisi.libelle}.`
                  : `Le blog n'est pas encore réglé sur ${siteChoisi.adresse ?? siteChoisi.libelle} : les articles seront écrits, puis à mettre en ligne à la main (réglage dans l'onglet « Canaux »).`}
                {siteChoisi.hebergement && siteChoisi.hebergement.plateforme !== "inconnu"
                  ? ` Site ${libellePlateforme(siteChoisi.hebergement.plateforme)}.`
                  : " Hébergement pas encore renseigné."}
              </p>
            )}

            <p className="text-xs font-bold text-muted-foreground">{`${remplies} sujet(s) sur ${blog.lignes.length} · une ligne vide peut être remplie par l'agent`}</p>

            <div className="overflow-x-auto rounded-[12px] border border-border">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-navy-50 text-left text-xs font-bold text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-36 px-3 py-2">Date</th>
                    <th scope="col" className="px-3 py-2">Sujet</th>
                    <th scope="col" className="w-52 px-3 py-2">Mot-clé visé</th>
                    <th scope="col" className="w-32 px-3 py-2">État</th>
                  </tr>
                </thead>
                <tbody>
                  {blog.lignes.map((l) => {
                    const fige = l.etat === "en_ligne" || l.etat === "programme";
                    return (
                      <tr key={l.id} className="border-t border-border align-top">
                        <td className="px-3 py-2 text-[13px] font-semibold whitespace-nowrap text-foreground">{jourCourt(l.date)}</td>
                        <td className="px-3 py-1.5">
                          {fige ? (
                            <span className="block py-1 text-[13px] text-foreground">{l.titreArticle ?? l.sujet}</span>
                          ) : (
                            <input
                              aria-label={`Sujet du ${jourCourt(l.date)}`}
                              value={l.sujet}
                              maxLength={SUJET_MAX}
                              onChange={(e) => changerLigne(l.id, "sujet", e.target.value)}
                              className={cn(CLASSE_CHAMP, "h-9")}
                            />
                          )}
                          {l.parAgent && (
                            <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-info-700">
                              <Sparkles aria-hidden="true" className="size-3" />
                              Sujet choisi par l&apos;agent
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5">
                          {fige ? (
                            <span className="block py-1 text-[13px] text-muted-foreground">{l.motCle || "—"}</span>
                          ) : (
                            <input
                              aria-label={`Mot-clé du ${jourCourt(l.date)}`}
                              value={l.motCle}
                              maxLength={SUJET_MAX}
                              onChange={(e) => changerLigne(l.id, "motCle", e.target.value)}
                              className={cn(CLASSE_CHAMP, "h-9")}
                            />
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-bold", COULEUR_ETAT[l.etat])}>{LIBELLE_ETAT[l.etat]}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </CarteSection>

      {erreur && (
        <Encart teinte="rouge" alerte>
          {erreur}
        </Encart>
      )}
      <div className="flex justify-end">
        <Button type="submit" size="lg" disabled={enCours} className="w-full sm:w-auto">
          {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
          {enCours ? "Un instant…" : "Enregistrer le référencement et le plan"}
        </Button>
      </div>
    </form>
  );
}
