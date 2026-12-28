"use client";

/**
 * Travail du référencement, tous les 15 jours (contrat, section 82), onglet « Marque » :
 * où en sont les mots-clés visés dans Google, ce qui freine le site, les
 * améliorations proposées et leur effet.
 */
import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, Copy, Gauge, Loader2, Pencil, RefreshCw, RotateCcw, Search, TrendingUp, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { analyserLeSite, controlerPagesDansGoogle, deciderAmeliorationSite, donnerClePageSpeed, marquerFaiteSite, mesurerLaVitesse, reglerTravailMensuel, remettreAncienTexte } from "@/app/(app)/planner/clients/actions-referencement";
import { CarteSection } from "@planner/components/commun/carte-section";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_LISTE_PETITE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button, buttonVariants } from "@planner/components/ui/button";
import { Switch } from "@planner/components/ui/switch";
import { formatDateHeure, formatNombre } from "@planner/lib/format";
import type { ModifVue, ReferencementVue } from "@planner/lib/referencement";
import { DESCRIPTION_MAX, LIBELLE_INDEXATION, LIBELLE_STATUT, REGLAGE_YOAST, TITRE_MAX, type Amelioration, type MotSuivi, type StatutAmelioration } from "@planner/lib/referencement/regles";
import { cn } from "@planner/lib/utils";

const COULEUR_STATUT: Record<StatutAmelioration, string> = {
  a_valider: "bg-info-50 text-info-700",
  validee: "bg-gold-50 text-gold-700",
  appliquee: "bg-win-50 text-win-700",
  a_verifier: "bg-gold-50 text-gold-700",
  faite_main: "bg-win-50 text-win-700",
  refusee: "bg-navy-50 text-muted-foreground",
  echec: "bg-alert-50 text-alert-700",
  annulee: "bg-navy-50 text-muted-foreground",
};

// Écrits de la même façon par le serveur et par tous les navigateurs.
const nombre = formatNombre;
const decimal = (n: number) => String(n).replace(".", ",");
const position = (p: number | null) => (p === null ? "pas encore trouvé" : `position ${decimal(p)}`);

function useAgir() {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const agir = <R extends { ok: boolean; erreur?: string }>(geste: () => Promise<R>, succes: string | ((r: R) => void), apres?: () => void) =>
    demarrer(async () => {
      const r = await geste();
      if (!r.ok) toast.error(r.erreur ?? "Une erreur est survenue.");
      else {
        if (typeof succes === "string") toast.success(succes);
        else succes(r);
        apres?.();
      }
      router.refresh();
    });
  return { enCours, agir };
}

export function SectionReferencement({ marqueId, sites, erreurLecture }: { marqueId: string; sites: ReferencementVue[]; erreurLecture: string | null }) {
  return (
    <CarteSection
      id="referencement-mensuel"
      titre="Référencement du site"
      icone={TrendingUp}
      teinte="vert"
      description="Tous les 15 jours, le site est relu, comparé à ses résultats dans Google et aux mots-clés visés, puis amélioré : titres et textes montrés dans Google, phrases, liens entre les pages."
    >
      {erreurLecture ? (
        <p className="text-sm text-alert-700">{erreurLecture}</p>
      ) : (
        <div className="flex flex-col gap-8">
          {sites.map((s) => (
            <Site key={s.canalId} marqueId={marqueId} site={s} plusieurs={sites.length > 1} />
          ))}
        </div>
      )}
    </CarteSection>
  );
}

function Site({ marqueId, site: s, plusieurs }: { marqueId: string; site: ReferencementVue; plusieurs: boolean }) {
  const id = useId();
  const { enCours, agir } = useAgir();
  const analyse = useAgir();
  const a = s.analyse;
  // Dans l'ordre de l'agent : la plus utile d'abord.
  const parUnePersonne = s.modifs.filter((m) => m.changement.type === "a_la_main" && (m.statut === "a_valider" || m.statut === "validee"));
  const aValider = s.modifs.filter((m) => m.statut === "a_valider" && !parUnePersonne.includes(m)).reverse();
  const enSuspens = s.modifs.filter((m) => (m.statut === "validee" || m.statut === "echec") && !parUnePersonne.includes(m));
  const suivies = s.modifs.filter((m) => !aValider.includes(m) && !enSuspens.includes(m) && !parUnePersonne.includes(m));
  const fermes = a?.champs && (!a.champs.pages || a.champs.product === false);
  const regler = (reglage: { actif: boolean; mode: "validation" | "auto" }, message: string) => agir(() => reglerTravailMensuel({ marqueId, canalId: s.canalId, ...reglage }), message);

  return (
    <div className="flex flex-col gap-5">
      {plusieurs && <h3 className="text-sm font-extrabold text-foreground">{s.libelle}</h3>}

      <div className="flex flex-col gap-3 rounded-[12px] border border-border p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Switch
            id={`${id}-actif`}
            checked={s.actif}
            disabled={enCours || (!s.actif && s.motsCles === 0)}
            onCheckedChange={(actif) => regler({ actif, mode: actif ? "auto" : s.mode }, actif ? "Agent allumé : il travaille seul sur ce client." : "Agent arrêté : plus rien ne change sur le site.")}
          />
          <label htmlFor={`${id}-actif`} className="min-w-0 text-sm">
            <span className="block font-bold text-foreground">Agent de référencement de ce client</span>
            <span className="block text-xs text-muted-foreground">
              {s.motsCles === 0
                ? "Remplis d'abord les mots-clés visés, juste au-dessus."
                : !s.actif
                  ? "Éteint. Allume-le quand les connexions et les informations du client sont complètes : il travaille alors seul."
                  : s.revueLe
                    ? `Dernier passage le ${formatDateHeure(s.revueLe)}. Site tous les 15 jours ; fiche Google et contrôles une fois par mois.`
                    : "Allumé : premier passage au prochain tour de l'agent."}
            </span>
          </label>
        </div>
        {s.actif && (
          <label className="flex flex-col gap-1 text-xs font-bold text-foreground sm:w-64">
            Les améliorations
            <select
              className={CLASSE_LISTE_PETITE}
              value={s.mode}
              disabled={enCours}
              onChange={(e) => regler({ actif: true, mode: e.target.value === "auto" ? "auto" : "validation" }, "Réglage enregistré.")}
            >
              <option value="validation">attendent ma validation</option>
              <option value="auto">partent seules sur le site</option>
            </select>
          </label>
        )}
      </div>

      {!s.relie && (
        <p className="rounded-[12px] bg-gold-50 px-3.5 py-3 text-[13px] leading-relaxed text-gold-700">
          {`${s.chez} n'est pas connecté à ce site : l'analyse et les propositions marchent, mais rien ne peut être appliqué. Clique sur « Connecter ${s.chez} » dans l'onglet « Canaux ».`}
        </p>
      )}
      {s.relie && s.chez === "WordPress" && fermes && <ReglageWordpress produits={a?.champs?.product === false} pages={a?.champs?.pages === false} />}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" size="sm" variant="outline" disabled={analyse.enCours} onClick={() => analyse.agir(() => analyserLeSite({ marqueId, canalId: s.canalId }), (r) => toast.success(r.ok ? `Site relu : ${r.pages} pages.` : ""))}>
          {analyse.enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <RefreshCw aria-hidden="true" />}
          {analyse.enCours ? "Lecture du site…" : "Analyser le site maintenant"}
        </Button>
        <p className="text-[13px] text-muted-foreground">{analyse.enCours ? "Une minute environ." : a ? `Analysé le ${formatDateHeure(a.le)} : ${a.pages.length} pages.` : "Pas encore analysé."}</p>
      </div>

      {a?.erreurRecherche && <p className="text-sm text-alert-700">{a.erreurRecherche}</p>}
      {a?.totaux && (
        <p className="text-sm text-foreground">
          <strong>{`${nombre(a.totaux.clics)} clics`}</strong>
          {` depuis Google en 90 jours, ${nombre(a.totaux.impressions)} apparitions`}
          {a.avant && <span className="text-muted-foreground">{` (les 90 jours d'avant : ${nombre(a.avant.clics)} clics, ${nombre(a.avant.impressions)} apparitions)`}</span>}
        </p>
      )}
      {a && a.mots.length > 0 && <MotsCles mots={a.mots} />}

      <DansGoogle marqueId={marqueId} site={s} />
      <VisitesSite marqueId={marqueId} site={s} />
      <VitesseSite marqueId={marqueId} site={s} />

      <Liste titre="Proposées, à valider" modifs={aValider} marqueId={marqueId} canalId={s.canalId} relie={s.relie} />
      <Liste titre="Validées, pas encore sur le site" modifs={enSuspens} marqueId={marqueId} canalId={s.canalId} relie={s.relie} />
      <Liste titre="Ce que l'agent ne peut pas faire seul" modifs={parUnePersonne} marqueId={marqueId} canalId={s.canalId} relie={s.relie} />

      {a && a.constats.length > 0 && (
        <details className="rounded-[12px] border border-border px-3.5 py-3">
          <summary className="cursor-pointer text-[13px] font-extrabold text-foreground">{`Ce qui freine le site (${a.constats.length})`}</summary>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {a.constats.map((c, i) => (
              <li key={i} className="py-2.5 text-sm">
                <p className={cn("break-words text-foreground", c.gravite === "important" && "font-bold")}>{c.texte}</p>
                {c.pages.length > 0 && <p className="mt-0.5 text-xs break-words text-muted-foreground">{c.pages.slice(0, PAGES_MONTREES).map(chemin).join(" · ")}{c.pages.length > PAGES_MONTREES && ` et ${c.pages.length - PAGES_MONTREES} autres`}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {s.carnet && (
        <details className="rounded-[12px] border border-border px-3.5 py-3">
          <summary className="cursor-pointer text-[13px] font-extrabold text-foreground">{`Le carnet de l'agent (${formatDateHeure(s.carnet.le)})`}</summary>
          <p className="mt-2 text-sm leading-relaxed break-words whitespace-pre-line text-foreground">{s.carnet.texte}</p>
        </details>
      )}
      {suivies.length > 0 && (
        <details className="rounded-[12px] bg-navy-50 px-3.5 py-3">
          <summary className="cursor-pointer text-[13px] font-extrabold text-foreground">{`Ce qui a été fait et décidé (${suivies.length})`}</summary>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {suivies.map((m) => (
              <LigneModif key={m.id} marqueId={marqueId} canalId={s.canalId} modif={m} relie={s.relie} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function chemin(adresse: string): string {
  try {
    return decodeURI(new URL(adresse).pathname);
  } catch {
    return adresse;
  }
}

function Tendance({ mot: m }: { mot: MotSuivi }) {
  if (m.position === null) return null;
  const avant = m.avant?.position ?? null;
  if (avant === null) return <span className="text-xs font-bold text-win-700">nouveau</span>;
  const ecart = Math.round((avant - m.position) * 10) / 10;
  if (Math.abs(ecart) < 1) return <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground"><ArrowRight aria-hidden="true" className="size-3.5" />stable</span>;
  const monte = ecart > 0;
  const Icone = monte ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-bold", monte ? "text-win-700" : "text-alert-700")}>
      <Icone aria-hidden="true" className="size-3.5" />
      {`${monte ? "gagne" : "perd"} ${decimal(Math.abs(ecart))}`}
    </span>
  );
}

const MOTS_MONTRES = 8;
const PAGES_MONTREES = 8;

function MotsCles({ mots }: { mots: MotSuivi[] }) {
  const [tout, setTout] = useState(false);
  return (
    <div>
      <h4 className="mb-2 text-[13px] font-extrabold text-foreground">Mots-clés visés, sur 90 jours</h4>
      <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border">
        {(tout ? mots : mots.slice(0, MOTS_MONTRES)).map((m) => (
          <li key={m.mot} className="flex flex-col gap-0.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:gap-3">
            <span className="min-w-0 flex-1 text-sm font-bold break-words text-foreground">{m.mot}</span>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-muted-foreground tabular-nums">
              <span className={cn(m.position !== null && m.position <= 10 && "font-bold text-win-700")}>{position(m.position)}</span>
              <Tendance mot={m} />
              {m.position !== null && <span>{`${nombre(m.impressions)} apparitions, ${nombre(m.clics)} clic${m.clics > 1 ? "s" : ""}`}</span>}
            </span>
          </li>
        ))}
      </ul>
      {mots.length > MOTS_MONTRES && (
        <Button type="button" size="sm" variant="ghost" className="mt-1.5" onClick={() => setTout(!tout)}>
          {tout ? "Montrer moins" : `Montrer les ${mots.length} mots-clés`}
        </Button>
      )}
      <p className={CLASSE_AIDE}>Position 1 à 10 : première page de Google.</p>
    </div>
  );
}

function DansGoogle({ marqueId, site: s }: { marqueId: string; site: ReferencementVue }) {
  const { enCours, agir } = useAgir();
  if (!s.analyse || !s.statistiques) return null;
  const absentes = s.indexation?.pages.filter((p) => p.etat !== "indexee") ?? [];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={enCours}
          onClick={() => agir(() => controlerPagesDansGoogle({ marqueId, canalId: s.canalId }), (r) => void (r.ok && (r.message ? toast.warning(r.message) : toast.success(`${r.dansGoogle} pages sur ${r.controlees} sont dans Google.`))))}
        >
          {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Search aria-hidden="true" />}
          {enCours ? "Google vérifie les pages…" : "Contrôler les pages dans Google"}
        </Button>
        <p className="text-[13px] text-muted-foreground">
          {s.indexation ? `${s.indexation.pages.length - absentes.length} pages sur ${s.indexation.pages.length} dans Google, le ${formatDateHeure(s.indexation.le)}.` : "Pas encore contrôlées."}
        </p>
      </div>
      {absentes.length > 0 && (
        <details className="rounded-[12px] border border-border px-3.5 py-3">
          <summary className="cursor-pointer text-[13px] font-extrabold text-foreground">{`Pages absentes de Google (${absentes.length})`}</summary>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {absentes.map((p) => (
              <li key={p.adresse} className="py-2 text-sm">
                <p className="font-bold break-words text-foreground">{chemin(p.adresse)}</p>
                <p className="text-xs break-words text-muted-foreground">
                  {LIBELLE_INDEXATION[p.etat]}
                  {p.canonique && ` : ${chemin(p.canonique)}`}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const couleurNote = (n: number | null) => (n === null ? "text-muted-foreground" : n >= 90 ? "text-win-700" : n >= 50 ? "text-gold-700" : "text-alert-700");
const NOTES = [
  ["performance", "Vitesse"],
  ["accessibilite", "Accessibilité"],
  ["pratiques", "Bonnes pratiques"],
  ["seo", "SEO"],
] as const;

/** Google Analytics : un seul accord pour toute l'agence, puis chaque site se reconnaît seul. */
function VisitesSite({ marqueId, site: s }: { marqueId: string; site: ReferencementVue }) {
  if (!s.analyse) return null;
  if (s.analytics !== "RELIE") {
    if (!s.peutRelierAnalytics) return null;
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] bg-gold-50 px-3.5 py-3 text-[13px] leading-relaxed text-gold-700">
        <p className="min-w-0 flex-1 basis-60">
          {s.analytics === "A_REFAIRE" ? "L'accord Google Analytics n'est plus valable." : "Google Analytics n'est pas encore relié au CRM. Un seul accord, en lecture seule, suffit pour tous les sites."}
        </p>
        {/* Un vrai lien : il quitte le CRM pour l'écran d'accord de Google, puis revient sur cette fiche. */}
        <a href={`/api/google/connexion?pour=analytics&client=${marqueId}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          {s.analytics === "A_REFAIRE" ? "Redonner l'accord" : "Relier Google Analytics"}
        </a>
      </div>
    );
  }
  const v = s.analyse.visites;
  if (!v) return <p className="text-[13px] text-muted-foreground">Google Analytics est relié : les visites arrivent à la prochaine analyse du site.</p>;
  if (v.erreur) return <p className="text-[13px] text-gold-700">{v.erreur}</p>;
  const venues = v.sources.find((l) => l.nom === "Organic Search");
  return (
    <details className="text-[13px] text-muted-foreground">
      <summary className="cursor-pointer font-bold text-foreground">{`Google Analytics : ${nombre(venues?.visites ?? 0)} visites venues d'un moteur de recherche en ${v.jours} jours`}</summary>
      <ul className="mt-1.5 flex flex-col gap-1">
        {v.arrivees.slice(0, 10).map((l) => (
          <li key={l.nom} className="break-words tabular-nums">{`${l.nom} : ${nombre(l.visites)} visites, dont ${nombre(l.engagees)} intéressées${l.gestes > 0 ? `, ${nombre(l.gestes)} gestes importants` : ""}`}</li>
        ))}
      </ul>
    </details>
  );
}

function VitesseSite({ marqueId, site: s }: { marqueId: string; site: ReferencementVue }) {
  const { enCours, agir } = useAgir();
  if (!s.analyse) return null;
  if (s.clePageSpeed !== "prete") return s.clePageSpeed === "a_donner" ? <ClePageSpeed marqueId={marqueId} /> : null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => agir(() => mesurerLaVitesse({ marqueId, canalId: s.canalId }), "Vitesse mesurée.")}>
          {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Gauge aria-hidden="true" />}
          {enCours ? "Google mesure le site…" : "Mesurer la vitesse"}
        </Button>
        <p className="text-[13px] text-muted-foreground">{enCours ? "Deux minutes environ." : s.vitesse ? `PageSpeed du ${formatDateHeure(s.vitesse.le)}.` : "Pas encore mesurée."}</p>
      </div>
      {s.vitesse && (
        <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border px-3.5">
          {s.vitesse.mesures.map((m) => (
            <li key={`${m.adresse}|${m.appareil}`} className="py-2.5 text-sm">
              <p className="break-words text-foreground">
                <strong>{chemin(m.adresse)}</strong>
                {m.appareil === "mobile" ? " sur mobile" : " sur ordinateur"}
              </p>
              {m.erreur ? (
                <p className="text-xs text-alert-700">{m.erreur}</p>
              ) : (
                <p className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground tabular-nums">
                  {NOTES.map(([cle, nom]) => (
                    <span key={cle}>
                      {`${nom} `}
                      <strong className={couleurNote(m[cle])}>{m[cle] ?? "?"}</strong>
                    </span>
                  ))}
                </p>
              )}
              {m.aCorriger.length > 0 && (
                <details className="mt-1 text-xs text-muted-foreground">
                  <summary className="cursor-pointer font-bold">{`Ce que Google demande de corriger (${m.aCorriger.length})`}</summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {m.aCorriger.map((c) => (
                      <li key={c.code}>
                        {c.titre}
                        {c.gain && ` (${c.gain})`}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Une seule fois pour toute l'agence. */
function ClePageSpeed({ marqueId }: { marqueId: string }) {
  const { enCours, agir } = useAgir();
  const id = useId();
  const [cle, setCle] = useState("");
  return (
    <details className="rounded-[12px] bg-gold-50 px-3.5 py-3 text-[13px] leading-relaxed text-gold-700">
      <summary className="cursor-pointer font-bold">Une clé gratuite de Google reste à donner, une fois pour tous les sites : la vitesse (PageSpeed)</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>
          Ouvre{" "}
          <a className="font-bold underline" href="https://developers.google.com/speed/docs/insights/v5/get-started" target="_blank" rel="noopener noreferrer">
            la page de Google
          </a>{" "}
          et clique sur « Get a Key ».
        </li>
        <li>Choisis le projet Google du CRM, valide, puis copie la clé affichée.</li>
        <li>Colle-la ici. Elle est essayée, puis gardée chiffrée.</li>
      </ol>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className={CLASSE_LIBELLE}>
            Clé PageSpeed
          </label>
          <input id={id} type="password" autoComplete="off" className={CLASSE_CHAMP} value={cle} onChange={(e) => setCle(e.target.value)} />
        </div>
        <Button type="button" size="sm" disabled={enCours || !cle.trim()} onClick={() => agir(() => donnerClePageSpeed({ marqueId, cle }), "Clé acceptée : la vitesse peut être mesurée.", () => setCle(""))}>
          {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Check aria-hidden="true" />}
          {enCours ? "Essai chez Google…" : "Enregistrer la clé"}
        </Button>
      </div>
    </details>
  );
}

function ReglageWordpress({ pages, produits }: { pages: boolean; produits: boolean }) {
  const quoi = pages && produits ? "des pages et des produits" : pages ? "des pages" : "des produits";
  return (
    <details className="rounded-[12px] bg-gold-50 px-3.5 py-3 text-[13px] leading-relaxed text-gold-700">
      <summary className="cursor-pointer font-bold">{`Un réglage reste à faire une fois : ouvrir les titres Google ${quoi}`}</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>Dans WordPress, ouvre l&apos;extension qui garde les bouts de code (« WPCode » ou « Code Snippets ») et ajoute un nouvel extrait PHP.</li>
        <li>Colle ce texte, donne-lui le nom « Make Your Com SEO », active-le.</li>
        <li>Reviens ici et clique sur « Analyser le site maintenant ».</li>
      </ol>
      <pre className="mt-2 max-h-48 overflow-auto rounded-[8px] bg-card p-3 text-[11px] leading-snug text-foreground">{REGLAGE_YOAST}</pre>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-2"
        onClick={() => navigator.clipboard.writeText(REGLAGE_YOAST).then(() => toast.success("Copié."), () => toast.error("Copie impossible : sélectionne le texte."))}
      >
        <Copy aria-hidden="true" />
        Copier
      </Button>
      <p className="mt-2 text-xs">Il ne change rien au site : il permet seulement au compte relié de modifier ces deux champs. Sans lui, ces titres se changent à la main.</p>
    </details>
  );
}

function Liste({ titre, modifs, marqueId, canalId, relie }: { titre: string; modifs: ModifVue[]; marqueId: string; canalId: string; relie: boolean }) {
  if (modifs.length === 0) return null;
  return (
    <div>
      <h4 className="mb-2 text-[13px] font-extrabold text-foreground">{`${titre} (${modifs.length})`}</h4>
      <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border px-3.5">
        {modifs.map((m) => (
          <LigneModif key={m.id} marqueId={marqueId} canalId={canalId} modif={m} relie={relie} />
        ))}
      </ul>
    </div>
  );
}

function Avant({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[13px] leading-relaxed break-words text-muted-foreground">
      <span className="font-bold">Avant : </span>
      {children}
    </p>
  );
}

function Contenu({ modif: m }: { modif: ModifVue }) {
  const c = m.changement;
  if (c.type === "a_la_main") return <p className="text-sm leading-relaxed break-words text-foreground">{c.texte}</p>;
  if (c.type === "lien_interne") {
    return (
      <p className="text-sm leading-relaxed break-words text-foreground">
        Les mots <strong>« {c.phrase} »</strong> mènent vers <strong>{chemin(c.vers)}</strong>
      </p>
    );
  }
  if (c.type === "nouvelle_page") {
    return (
      <div className="flex flex-col gap-1 text-sm leading-relaxed break-words text-foreground">
        <p>
          Pour la recherche <strong>« {c.recherche} »</strong>, avec la mise en page de {chemin(c.modele)}. Lien « {c.lienPied} » dans le pied de page.
        </p>
        <p>
          <span className="font-bold">Dans Google : </span>
          {c.titre}. {c.description}
        </p>
        {c.textes.length > 0 && (
          <details>
            <summary className="cursor-pointer text-[13px] font-bold">Lire les textes de la page</summary>
            <div className="mt-1.5 flex flex-col gap-1 text-[13px]">
              {c.textes.map((t) => (
                <p key={t.n}>{t.texte}</p>
              ))}
            </div>
          </details>
        )}
      </div>
    );
  }
  return (
    <>
      <Avant>{(c.type === "texte" ? c.avant : m.actuel) || "rien"}</Avant>
      <p className="text-sm leading-relaxed break-words text-foreground">
        <span className="font-bold">Après : </span>
        {c.type === "texte" ? c.apres : c.texte}
      </p>
    </>
  );
}

function LigneModif({ marqueId, canalId, modif: m, relie }: { marqueId: string; canalId: string; modif: ModifVue; relie: boolean }) {
  const { enCours, agir } = useAgir();
  const id = useId();
  const c = m.changement;
  const [texte, setTexte] = useState<string | null>(null);
  const ids = { marqueId, canalId, id: m.id };
  const corrigeable = c.type === "titre_google" || c.type === "description_google" || c.type === "texte";
  const max = c.type === "titre_google" ? TITRE_MAX : c.type === "description_google" ? DESCRIPTION_MAX : 1600;
  const valider = (correction?: Amelioration) =>
    agir(
      () => deciderAmeliorationSite({ ...ids, decision: "valider", correction }),
      (r) => {
        if (!r.ok) return;
        if (r.statut === "appliquee") toast.success("C'est en ligne sur le site.");
        else if (r.statut === "a_verifier") toast.success("Enregistrée sur le site. Elle sera visible sous peu.");
        else if (r.message) toast.warning(r.message);
        else toast.success("Validée : à faire à la main.");
      },
      () => setTexte(null),
    );
  const corrige = () => {
    if (texte === null) return;
    valider(c.type === "texte" ? { ...c, apres: texte } : c.type === "titre_google" || c.type === "description_google" ? { ...c, texte } : undefined);
  };
  const aLaMain = c.type === "a_la_main";
  const ouverte = m.statut === "a_valider" || m.statut === "validee" || m.statut === "echec";

  return (
    <li className="flex flex-col gap-2.5 py-3.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="text-sm font-extrabold text-foreground">{c.type === "a_la_main" && !c.adresse ? m.libelle : `${m.libelle} : ${m.page}`}</p>
        {m.statut !== "a_valider" && !(aLaMain && m.statut === "validee") && <span className={cn("rounded-full px-2 py-0.5 text-xs font-bold", COULEUR_STATUT[m.statut])}>{LIBELLE_STATUT[m.statut]}</span>}
      </div>

      {texte === null ? (
        <Contenu modif={m} />
      ) : (
        <div>
          <label htmlFor={id} className={CLASSE_LIBELLE}>
            Nouveau texte
          </label>
          <textarea id={id} className={CLASSE_ZONE_TEXTE} value={texte} maxLength={max} rows={c.type === "titre_google" ? 2 : 4} onChange={(e) => setTexte(e.target.value)} />
          <p className={CLASSE_AIDE}>{`${texte.length} / ${max} caractères`}</p>
        </div>
      )}

      {m.pourquoi && <p className="text-xs leading-relaxed text-muted-foreground">{`Pourquoi : ${m.pourquoi}`}</p>}
      {m.motCle && (
        <p className="text-xs text-muted-foreground">
          {`Mot-clé : ${m.motCle}`}
          {m.mesure && ` (${position(m.mesure.position)} au moment de la proposition${m.maintenant !== null ? `, ${position(m.maintenant)} maintenant` : ""})`}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {`${m.auteur === "l'agent" ? "Proposée par l'agent" : `Ajoutée par ${m.auteur}`} le ${formatDateHeure(m.creeLe)}`}
        {m.decidePar && m.statut !== "a_valider" ? ` · décidée par ${m.decidePar}` : ""}
      </p>
      {m.message && <p className={cn("text-xs", m.statut === "echec" ? "text-alert-700" : "text-gold-700")}>{m.message}</p>}

      <div className="flex flex-wrap items-center gap-1.5">
        {ouverte && texte === null && (
          <>
            {m.statut === "a_valider" && !aLaMain ? (
              <Button type="button" size="sm" disabled={enCours} onClick={() => valider()}>
                <Check aria-hidden="true" />
                {relie ? "Valider et mettre en ligne" : "Valider"}
              </Button>
            ) : (
              relie &&
              !aLaMain && (
                <Button type="button" size="sm" disabled={enCours} onClick={() => valider()}>
                  <Check aria-hidden="true" />
                  Mettre en ligne
                </Button>
              )
            )}
            {corrigeable && (
              <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => setTexte(c.type === "texte" ? c.apres : "texte" in c ? c.texte : "")}>
                <Pencil aria-hidden="true" />
                Corriger
              </Button>
            )}
            {(aLaMain || m.statut !== "a_valider") && (
              <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => agir(() => marquerFaiteSite(ids), "Notée comme faite.")}>
                <Check aria-hidden="true" />
                {aLaMain ? "C'est fait" : "Je l'ai fait à la main"}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => agir(() => deciderAmeliorationSite({ ...ids, decision: "refuser" }), aLaMain ? "Retirée de la liste." : "Refusée.")}>
              <X aria-hidden="true" />
              {aLaMain ? "Ignorer" : "Refuser"}
            </Button>
          </>
        )}
        {texte !== null && (
          <>
            <Button type="button" size="sm" disabled={enCours || !texte.trim()} onClick={corrige}>
              <Check aria-hidden="true" />
              Corriger et valider
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => setTexte(null)}>
              Annuler
            </Button>
          </>
        )}
        {(m.statut === "appliquee" || m.statut === "a_verifier") && m.retour && relie && (
          <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => agir(() => remettreAncienTexte(ids), "L'ancien texte est remis.")}>
            <RotateCcw aria-hidden="true" />
            Remettre l&apos;ancien texte
          </Button>
        )}
        {enCours && <Loader2 aria-hidden="true" className="size-4 animate-spin text-muted-foreground" />}
      </div>
    </li>
  );
}
