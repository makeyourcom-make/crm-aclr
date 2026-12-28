"use client";

/**
 * Fiche Google « parfaite et à jour » (contrat, section 67), onglet « Marque » :
 * ce que Chrome a lu sur chaque fiche Google du client, les modifications proposées
 * (par l'agent ou l'équipe) et ce qui a été fait. Rien ne change chez Google sans
 * une validation ; Chrome applique ensuite la description, un service ou un horaire
 * exceptionnel. Le reste se fait à la main.
 */
import { Check, Loader2, MapPin, Pencil, Plus, RefreshCw, RotateCcw, Sparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import {
  ajouterModificationFiche,
  deciderModificationFiche,
  marquerModificationFaite,
  relancerModificationFiche,
  relireFicheGoogle,
} from "@/app/(app)/planner/clients/actions-fiche-google";
import { CarteSection } from "@planner/components/commun/carte-section";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import type { FicheGoogleVue, ModifVue } from "@planner/lib/fiches-google/profil";
import {
  CHAMPS_A_LA_MAIN,
  DESCRIPTION_MAX,
  LIBELLE_CHAMP,
  LIBELLE_STATUT_MODIF,
  SERVICE_MAX,
  type Changement,
  type StatutModif,
} from "@planner/lib/fiches-google/profil-regles";
import { formatDateHeure } from "@planner/lib/format";
import { cn } from "@planner/lib/utils";

type Resultat = { ok: boolean; erreur?: string };

const COULEUR_STATUT: Record<StatutModif, string> = {
  a_valider: "bg-info-50 text-info-700",
  validee: "bg-gold-50 text-gold-700",
  a_blanc: "bg-navy-50 text-muted-foreground",
  appliquee: "bg-win-50 text-win-700",
  faite_main: "bg-win-50 text-win-700",
  refusee: "bg-navy-50 text-muted-foreground",
  echec: "bg-alert-50 text-alert-700",
  a_verifier: "bg-coral-50 text-coral-600",
};

function useAgir() {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const agir = (geste: () => Promise<Resultat>, succes: string, apres?: () => void) =>
    demarrer(async () => {
      const r = await geste();
      if (!r.ok) return void toast.error(r.erreur ?? "Une erreur est survenue.");
      toast.success(succes);
      apres?.();
      router.refresh();
    });
  return { enCours, agir };
}

export function SectionFicheGoogle({ marqueId, fiches, erreurLecture }: { marqueId: string; fiches: FicheGoogleVue[]; erreurLecture: string | null }) {
  return (
    <CarteSection
      id="fiche-google"
      titre="Fiche Google"
      icone={MapPin}
      teinte="bleu"
      description="Ce que Chrome a lu sur la fiche Google, et les modifications proposées pour qu'elle soit complète et à jour. Rien ne change chez Google sans une validation."
    >
      {erreurLecture ? (
        <p className="text-sm text-alert-700">{erreurLecture}</p>
      ) : (
        <div className="flex flex-col gap-6">
          {fiches.map((f) => (
            <Fiche key={f.canalId} marqueId={marqueId} fiche={f} plusieurs={fiches.length > 1} />
          ))}
        </div>
      )}
    </CarteSection>
  );
}

function Fiche({ marqueId, fiche: f, plusieurs }: { marqueId: string; fiche: FicheGoogleVue; plusieurs: boolean }) {
  const { enCours, agir } = useAgir();
  const aValider = f.modifs.filter((m) => m.statut === "a_valider");
  const aFaireALaMain = f.modifs.filter((m) => m.statut === "validee" && m.changement.type === "a_la_main");
  const suivies = f.modifs.filter((m) => !aValider.includes(m) && !aFaireALaMain.includes(m));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {plusieurs && <h3 className="text-sm font-extrabold text-foreground">{f.libelle}</h3>}
        <p className="text-[13px] text-muted-foreground">
          {!f.reliee
            ? "Pas encore reliée : relie-la dans l'onglet « Canaux » pour que Chrome puisse la lire."
            : f.demandeLe
              ? "Lecture demandée : Chrome la lit à son prochain passage."
              : f.luLe
                ? `Lue le ${formatDateHeure(f.luLe)}, relue chaque mois.`
                : "Pas encore lue : Chrome la lit à son prochain passage."}
        </p>
        {f.reliee && (
          <Button type="button" size="sm" variant="outline" disabled={enCours || Boolean(f.demandeLe)} onClick={() => agir(() => relireFicheGoogle({ marqueId, canalId: f.canalId }), "Chrome relira la fiche à son prochain passage.")}>
            {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <RefreshCw aria-hidden="true" />}
            Relire la fiche
          </Button>
        )}
      </div>
      {f.erreur && <p className="text-sm text-alert-700">{`Dernière lecture ratée : ${f.erreur}`}</p>}

      {f.luLe && <CeQuiEstSurLaFiche fiche={f} />}

      {aValider.length > 0 && (
        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-[13px] font-extrabold text-foreground">
            <Sparkles aria-hidden="true" className="size-4 text-info-700" />
            {`Proposées, à valider (${aValider.length})`}
          </h4>
          <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border">
            {aValider.map((m) => (
              <LigneModif key={m.id} marqueId={marqueId} canalId={f.canalId} modif={m} />
            ))}
          </ul>
        </div>
      )}

      {aFaireALaMain.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-extrabold text-foreground">{`À faire à la main sur la fiche (${aFaireALaMain.length})`}</h4>
          <p className={cn(CLASSE_AIDE, "mb-2")}>Nom, adresse, téléphone, catégories, horaires normaux : une erreur peut faire suspendre la fiche, une personne s&apos;en charge.</p>
          <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border">
            {aFaireALaMain.map((m) => (
              <LigneModif key={m.id} marqueId={marqueId} canalId={f.canalId} modif={m} />
            ))}
          </ul>
        </div>
      )}

      {f.reliee && <NouvelleModif marqueId={marqueId} canalId={f.canalId} />}

      {suivies.length > 0 && (
        <details className="rounded-[12px] bg-navy-50 px-3.5 py-3">
          <summary className="cursor-pointer text-[13px] font-extrabold text-foreground">{`Suivi des modifications (${suivies.length})`}</summary>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {suivies.map((m) => (
              <LigneModif key={m.id} marqueId={marqueId} canalId={f.canalId} modif={m} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function CeQuiEstSurLaFiche({ fiche: f }: { fiche: FicheGoogleVue }) {
  const r = f.resume;
  return (
    <details className="rounded-[12px] border border-border px-3.5 py-3">
      <summary className="cursor-pointer text-[13px] font-extrabold text-foreground">Ce qui est sur la fiche</summary>
      <dl className="mt-2 grid gap-3 text-sm">
        <Rubrique titre="Description" texte={r.description} vide="Pas de description." />
        <Rubrique titre="Catégories" texte={r.categories} vide="Non lues." />
        <Rubrique
          titre="Services"
          texte={r.services === null ? null : r.services.length ? r.services.join(" · ") : null}
          vide={r.services === null ? "Page des services non lue." : "Aucun service : c'est un manque pour être trouvé."}
        />
        <Rubrique titre="Horaires" texte={r.horaires} vide="Non lus." />
        <Rubrique titre="Horaires exceptionnels" texte={r.horairesExceptionnels} vide="Aucun jour férié indiqué." />
      </dl>
    </details>
  );
}

function Rubrique({ titre, texte, vide }: { titre: string; texte: string | null; vide: string }) {
  return (
    <div>
      <dt className="text-xs font-bold text-muted-foreground">{titre}</dt>
      <dd className={cn("mt-0.5 whitespace-pre-line break-words", texte ? "text-foreground" : "text-muted-foreground italic")}>{texte || vide}</dd>
    </div>
  );
}

function LigneModif({ marqueId, canalId, modif: m }: { marqueId: string; canalId: string; modif: ModifVue }) {
  const { enCours, agir } = useAgir();
  const [edition, setEdition] = useState(false);
  const ids = { marqueId, canalId, id: m.id };
  const c = m.changement;

  if (edition) {
    return (
      <li className="p-3">
        <FormulaireChangement
          initial={c}
          libelleBouton="Corriger et valider"
          enCours={enCours}
          onAnnuler={() => setEdition(false)}
          onEnvoyer={(correction) =>
            agir(() => deciderModificationFiche({ ...ids, decision: "valider", correction }), "Corrigée et validée : Chrome l'appliquera à son prochain passage.", () => setEdition(false))
          }
        />
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-foreground">{m.libelle}</p>
        {c.type === "description" && <p className="mt-1 text-sm leading-relaxed whitespace-pre-line break-words text-foreground">{c.texte}</p>}
        {c.type === "a_la_main" && <p className="mt-1 text-sm leading-relaxed break-words text-foreground">{c.texte}</p>}
        {m.pourquoi && <p className="mt-1 text-xs text-muted-foreground">{`Pourquoi : ${m.pourquoi}`}</p>}
        <p className="mt-1 text-xs text-muted-foreground">
          {`${m.parAgent ? "Proposée par l'agent" : `Ajoutée par ${m.auteur}`} le ${formatDateHeure(m.creeLe)}`}
          {m.decidePar && m.statut !== "a_valider" ? ` · décidée par ${m.decidePar}` : ""}
        </p>
        {m.statut !== "a_valider" && (
          <span className={cn("mt-1.5 inline-block rounded-full px-2 py-0.5 text-xs font-bold", COULEUR_STATUT[m.statut])}>
            {c.type === "a_la_main" && m.statut === "validee" ? "À faire à la main" : LIBELLE_STATUT_MODIF[m.statut]}
          </span>
        )}
        {m.message && <p className="mt-1 text-xs text-alert-700">{m.message}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-1.5">
        {m.statut === "a_valider" && (
          <>
            {c.type !== "a_la_main" && (
              <Button type="button" size="sm" disabled={enCours} onClick={() => agir(() => deciderModificationFiche({ ...ids, decision: "valider" }), "Validée : Chrome l'appliquera à son prochain passage.")}>
                <Check aria-hidden="true" />
                Valider
              </Button>
            )}
            {c.type !== "a_la_main" && (
              <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => setEdition(true)}>
                <Pencil aria-hidden="true" />
                Corriger
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => agir(() => deciderModificationFiche({ ...ids, decision: "refuser" }), "Refusée.")}>
              <X aria-hidden="true" />
              {c.type === "a_la_main" ? "Ignorer" : "Refuser"}
            </Button>
          </>
        )}
        {((c.type === "a_la_main" && (m.statut === "validee" || m.statut === "a_valider")) || m.statut === "a_verifier" || m.statut === "echec") && (
          <Button type="button" size="sm" variant={c.type === "a_la_main" ? "default" : "outline"} disabled={enCours} onClick={() => agir(() => marquerModificationFaite(ids), "Notée comme faite.")}>
            <Check aria-hidden="true" />
            C&apos;est fait
          </Button>
        )}
        {["a_blanc", "echec", "a_verifier"].includes(m.statut) && c.type !== "a_la_main" && (
          <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => agir(() => relancerModificationFiche(ids), "Relancée : Chrome l'appliquera à son prochain passage.")}>
            <RotateCcw aria-hidden="true" />
            Relancer
          </Button>
        )}
        {m.statut === "validee" && c.type !== "a_la_main" && (
          <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => agir(() => deciderModificationFiche({ ...ids, decision: "refuser" }), "Annulée : Chrome ne l'appliquera pas.")}>
            <X aria-hidden="true" />
            Annuler
          </Button>
        )}
        {enCours && <Loader2 aria-hidden="true" className="size-4 animate-spin text-muted-foreground" />}
      </div>
    </li>
  );
}

const CHANGEMENT_VIDE: Record<Changement["type"], Changement> = {
  description: { type: "description", texte: "" },
  service: { type: "service", nom: "" },
  horaire_exceptionnel: { type: "horaire_exceptionnel", jour: "", ferme: true, ouvre: "09:00", fermeA: "12:00", occasion: "" },
  a_la_main: { type: "a_la_main", champ: "autre", texte: "" },
};

const LIBELLE_TYPE: Record<Changement["type"], string> = {
  description: "Nouvelle description",
  service: "Ajouter un service",
  horaire_exceptionnel: "Horaire exceptionnel (jour férié, fermeture…)",
  a_la_main: "Autre chose, à faire à la main",
};

function NouvelleModif({ marqueId, canalId }: { marqueId: string; canalId: string }) {
  const { enCours, agir } = useAgir();
  const [ouvert, setOuvert] = useState(false);
  const [cle, setCle] = useState(0);
  if (!ouvert) {
    return (
      <div>
        <Button type="button" size="sm" variant="outline" onClick={() => setOuvert(true)}>
          <Plus aria-hidden="true" />
          Ajouter une modification
        </Button>
      </div>
    );
  }
  return (
    <div className="rounded-[12px] bg-navy-50 p-3.5">
      <FormulaireChangement
        key={cle}
        initial={CHANGEMENT_VIDE.description}
        choixDuType
        libelleBouton="Valider"
        enCours={enCours}
        onAnnuler={() => setOuvert(false)}
        onEnvoyer={(changement) =>
          agir(
            () => ajouterModificationFiche({ marqueId, canalId, changement }),
            changement.type === "a_la_main" ? "Ajoutée : à faire à la main." : "Validée : Chrome l'appliquera à son prochain passage.",
            () => setCle((n) => n + 1),
          )
        }
      />
    </div>
  );
}

function FormulaireChangement({
  initial,
  choixDuType = false,
  libelleBouton,
  enCours,
  onAnnuler,
  onEnvoyer,
}: {
  initial: Changement;
  choixDuType?: boolean;
  libelleBouton: string;
  enCours: boolean;
  onAnnuler: () => void;
  onEnvoyer: (c: Changement) => void;
}) {
  const id = useId();
  const [c, setC] = useState<Changement>(initial);
  const pret =
    (c.type === "description" && c.texte.trim().length >= 80) ||
    (c.type === "service" && c.nom.trim().length >= 3) ||
    (c.type === "horaire_exceptionnel" && Boolean(c.jour)) ||
    (c.type === "a_la_main" && c.texte.trim().length >= 5);

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    if (c.type === "horaire_exceptionnel") {
      onEnvoyer({ ...c, occasion: c.occasion?.trim() || null, ouvre: c.ferme ? null : c.ouvre, fermeA: c.ferme ? null : c.fermeA });
    } else onEnvoyer(c);
  }

  return (
    <form onSubmit={envoyer} className="grid gap-3">
      {choixDuType && (
        <div>
          <label htmlFor={`${id}-type`} className={CLASSE_LIBELLE}>
            Modification
          </label>
          <select id={`${id}-type`} value={c.type} disabled={enCours} onChange={(e) => setC(CHANGEMENT_VIDE[e.target.value as Changement["type"]])} className={CLASSE_CHAMP}>
            {(Object.keys(LIBELLE_TYPE) as Changement["type"][]).map((t) => (
              <option key={t} value={t}>
                {LIBELLE_TYPE[t]}
              </option>
            ))}
          </select>
        </div>
      )}
      {c.type === "description" && (
        <div>
          <label htmlFor={`${id}-texte`} className={CLASSE_LIBELLE}>
            Description
          </label>
          <textarea id={`${id}-texte`} value={c.texte} maxLength={DESCRIPTION_MAX} disabled={enCours} onChange={(e) => setC({ ...c, texte: e.target.value })} className={cn(CLASSE_ZONE_TEXTE, "min-h-32 field-sizing-content")} />
          <p className={CLASSE_AIDE}>{`${c.texte.length} / ${DESCRIPTION_MAX} caractères. Pas de lien, pas de prix, pas de promotion : Google les refuse.`}</p>
        </div>
      )}
      {c.type === "service" && (
        <div>
          <label htmlFor={`${id}-nom`} className={CLASSE_LIBELLE}>
            Nom du service
          </label>
          <input id={`${id}-nom`} value={c.nom} maxLength={SERVICE_MAX} disabled={enCours} onChange={(e) => setC({ ...c, nom: e.target.value })} className={CLASSE_CHAMP} />
          <p className={CLASSE_AIDE}>S&apos;il figure dans la liste de Google, Chrome le coche ; sinon il l&apos;ajoute tel quel.</p>
        </div>
      )}
      {c.type === "horaire_exceptionnel" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-jour`} className={CLASSE_LIBELLE}>
              Jour
            </label>
            <input id={`${id}-jour`} type="date" value={c.jour} disabled={enCours} onChange={(e) => setC({ ...c, jour: e.target.value })} className={CLASSE_CHAMP} />
          </div>
          <div>
            <label htmlFor={`${id}-occasion`} className={CLASSE_LIBELLE}>
              Occasion (facultatif)
            </label>
            <input id={`${id}-occasion`} value={c.occasion ?? ""} maxLength={80} placeholder="Fête nationale" disabled={enCours} onChange={(e) => setC({ ...c, occasion: e.target.value })} className={CLASSE_CHAMP} />
          </div>
          <label className="flex items-center gap-2 text-[13px] text-foreground sm:col-span-2">
            <input type="checkbox" checked={c.ferme} disabled={enCours} onChange={(e) => setC({ ...c, ferme: e.target.checked })} />
            Fermé ce jour-là
          </label>
          {!c.ferme && (
            <>
              <div>
                <label htmlFor={`${id}-ouvre`} className={CLASSE_LIBELLE}>
                  Ouvre à
                </label>
                <input id={`${id}-ouvre`} type="time" value={c.ouvre ?? ""} disabled={enCours} onChange={(e) => setC({ ...c, ouvre: e.target.value })} className={CLASSE_CHAMP} />
              </div>
              <div>
                <label htmlFor={`${id}-ferme`} className={CLASSE_LIBELLE}>
                  Ferme à
                </label>
                <input id={`${id}-ferme`} type="time" value={c.fermeA ?? ""} disabled={enCours} onChange={(e) => setC({ ...c, fermeA: e.target.value })} className={CLASSE_CHAMP} />
              </div>
            </>
          )}
        </div>
      )}
      {c.type === "a_la_main" && (
        <div className="grid gap-3">
          <div>
            <label htmlFor={`${id}-champ`} className={CLASSE_LIBELLE}>
              Rubrique
            </label>
            <select id={`${id}-champ`} value={c.champ} disabled={enCours} onChange={(e) => setC({ ...c, champ: e.target.value as (typeof CHAMPS_A_LA_MAIN)[number] })} className={CLASSE_CHAMP}>
              {CHAMPS_A_LA_MAIN.map((ch) => (
                <option key={ch} value={ch}>
                  {LIBELLE_CHAMP[ch]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-quoi`} className={CLASSE_LIBELLE}>
              Ce qu&apos;il faut changer
            </label>
            <textarea id={`${id}-quoi`} value={c.texte} maxLength={600} disabled={enCours} onChange={(e) => setC({ ...c, texte: e.target.value })} className={cn(CLASSE_ZONE_TEXTE, "min-h-20 field-sizing-content")} />
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" disabled={enCours || !pret}>
          {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Check aria-hidden="true" />}
          {libelleBouton}
        </Button>
        <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={onAnnuler}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
