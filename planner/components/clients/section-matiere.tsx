"use client";

/**
 * « Matière du jour » (contrat, section 65), onglet « Tendances » du compte de
 * l'agence, sous « Hashtags cherchés » : un fait réel par ligne (anecdote,
 * chiffre, moment, réussite, coulisses). Une ligne validée peut nourrir un post
 * de l'agent ; une ligne proposée par l'agent attend qu'une personne la valide.
 */
import { Check, Loader2, NotebookPen, Pencil, Sparkles, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { ajouterLigneMatiere, deciderLigneMatiere, modifierLigneMatiere, retirerLigneMatiere } from "@/app/(app)/planner/clients/actions-matiere";
import { CarteSection } from "@planner/components/commun/carte-section";
import { EtatVide } from "@planner/components/commun/etat-vide";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_ZONE_TEXTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import type { LigneMatiereVue } from "@planner/lib/matiere";
import { LIBELLE_USAGE, libelleType, TEXTE_MATIERE_MAX, TYPES_MATIERE, type TypeMatiere, type UsageMatiere } from "@planner/lib/matiere/regles";
import { cn } from "@planner/lib/utils";

const COULEUR_USAGE: Record<UsageMatiere, string> = {
  libre: "bg-navy-50 text-muted-foreground",
  proposee: "bg-info-50 text-info-700",
  utilisee: "bg-win-50 text-win-700",
};

const jourCourt = (jour: string) =>
  new Date(`${jour}T12:00:00Z`).toLocaleDateString("fr-CH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

interface Saisie {
  type: TypeMatiere;
  texte: string;
  jour: string;
  clientId: string | null;
  clientDAccord: boolean;
}

export function SectionMatiere({
  marqueId,
  lignes,
  clients,
  aujourdhui,
  erreurLecture,
}: {
  marqueId: string;
  lignes: LigneMatiereVue[];
  clients: { id: string; nom: string }[];
  aujourdhui: string;
  erreurLecture: string | null;
}) {
  const autres = clients.filter((c) => c.id !== marqueId);
  const aValider = lignes.filter((l) => l.statut === "a_valider");
  const validees = lignes.filter((l) => l.statut === "validee");
  const ecartees = lignes.filter((l) => l.statut === "ecartee");
  const libres = validees.filter((l) => l.usage === "libre").length;

  return (
    <CarteSection
      id="matiere"
      titre="Matière du jour"
      icone={NotebookPen}
      teinte="vert"
      description="Ce qui s'est vraiment passé : une anecdote, un chiffre, un moment, une réussite pour un client. Une ligne validée peut devenir un post, et disparaît quand le post est accepté. L'agent n'invente rien d'autre."
    >
      {erreurLecture ? (
        <p className="text-sm text-alert-700">{erreurLecture}</p>
      ) : (
        <div className="flex flex-col gap-5">
          <Formulaire marqueId={marqueId} clients={autres} initial={{ type: "anecdote", texte: "", jour: aujourdhui, clientId: null, clientDAccord: false }} />

          {aValider.length > 0 && (
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-extrabold text-foreground">
                <Sparkles aria-hidden="true" className="size-4 text-info-700" />
                {`Proposées par l'agent, à valider (${aValider.length})`}
              </h3>
              <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border">
                {aValider.map((l) => (
                  <Ligne key={l.id} marqueId={marqueId} ligne={l} clients={autres} />
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-[13px] font-extrabold text-foreground">{`Validées (${validees.length}, dont ${libres} pas encore utilisées)`}</h3>
            {validees.length === 0 ? (
              <EtatVide icone={NotebookPen} teinte="vert" titre="Rien encore" description="Raconte un premier fait de la journée ci-dessus, puis valide-le." />
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border">
                {validees.map((l) => (
                  <Ligne key={l.id} marqueId={marqueId} ligne={l} clients={autres} />
                ))}
              </ul>
            )}
          </div>

          {ecartees.length > 0 && (
            <details className="rounded-[12px] bg-navy-50 px-3.5 py-3">
              <summary className="cursor-pointer text-[13px] font-extrabold text-foreground">{`Écartées (${ecartees.length})`}</summary>
              <ul className="mt-2 flex flex-col divide-y divide-border">
                {ecartees.map((l) => (
                  <Ligne key={l.id} marqueId={marqueId} ligne={l} clients={autres} />
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </CarteSection>
  );
}

function Formulaire({
  marqueId,
  clients,
  initial,
  ligneId,
  onFini,
}: {
  marqueId: string;
  clients: { id: string; nom: string }[];
  initial: Saisie;
  ligneId?: string;
  onFini?: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const [s, setS] = useState<Saisie>(initial);
  const [enCours, demarrer] = useTransition();

  function envoyer(e: React.FormEvent) {
    e.preventDefault();
    demarrer(async () => {
      const ligne = { ...s, texte: s.texte.trim(), clientDAccord: s.clientId ? s.clientDAccord : false };
      const r = ligneId ? await modifierLigneMatiere({ marqueId, ligneId, ligne }) : await ajouterLigneMatiere({ marqueId, ligne });
      if (!r.ok) return void toast.error(r.erreur);
      toast.success(ligneId ? "Ligne corrigée et validée." : "Validée : l'agent peut s'en servir.");
      if (!ligneId) setS({ ...initial, jour: s.jour });
      onFini?.();
      router.refresh();
    });
  }

  return (
    <form onSubmit={envoyer} className={cn("grid gap-3", ligneId ? "" : "rounded-[12px] bg-navy-50 p-3.5")}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor={`${id}-type`} className={CLASSE_LIBELLE}>
            Type
          </label>
          <select id={`${id}-type`} value={s.type} disabled={enCours} onChange={(e) => setS({ ...s, type: e.target.value as TypeMatiere })} className={CLASSE_CHAMP}>
            {TYPES_MATIERE.map((t) => (
              <option key={t.cle} value={t.cle}>
                {t.libelle}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-jour`} className={CLASSE_LIBELLE}>
            Jour
          </label>
          <input id={`${id}-jour`} type="date" value={s.jour} disabled={enCours} onChange={(e) => setS({ ...s, jour: e.target.value })} className={CLASSE_CHAMP} />
        </div>
        <div>
          <label htmlFor={`${id}-client`} className={CLASSE_LIBELLE}>
            Client concerné (facultatif)
          </label>
          <select
            id={`${id}-client`}
            value={s.clientId ?? ""}
            disabled={enCours}
            onChange={(e) => setS({ ...s, clientId: e.target.value || null })}
            className={CLASSE_CHAMP}
          >
            <option value="">Aucun</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nom}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-texte`} className={CLASSE_LIBELLE}>
          Ce qui s&apos;est passé
        </label>
        <textarea
          id={`${id}-texte`}
          value={s.texte}
          maxLength={TEXTE_MATIERE_MAX}
          disabled={enCours}
          onChange={(e) => setS({ ...s, texte: e.target.value })}
          placeholder="« Ce matin, un client nous a appelés : son premier avis 5 étoiles grâce à la fiche Google qu'on a refaite. »"
          className={cn(CLASSE_ZONE_TEXTE, "min-h-20 field-sizing-content")}
        />
        <p className={CLASSE_AIDE}>Un seul fait par ligne, tel qu&apos;il s&apos;est passé. Les chiffres doivent être vrais.</p>
      </div>
      {s.clientId && (
        <label className="flex items-start gap-2 text-[13px] text-foreground">
          <input type="checkbox" checked={s.clientDAccord} disabled={enCours} onChange={(e) => setS({ ...s, clientDAccord: e.target.checked })} className="mt-0.5" />
          <span>
            Le client est d&apos;accord pour être nommé.
            <span className="block text-xs text-muted-foreground">Sinon, l&apos;agent en parle sans le nommer et sans montrer ses chiffres ni ses écrans.</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" disabled={enCours || !s.texte.trim()}>
          {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Check aria-hidden="true" />}
          Valider
        </Button>
        {onFini && (
          <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={onFini}>
            Annuler
          </Button>
        )}
      </div>
    </form>
  );
}

function Ligne({ marqueId, ligne: l, clients }: { marqueId: string; ligne: LigneMatiereVue; clients: { id: string; nom: string }[] }) {
  const router = useRouter();
  const [edition, setEdition] = useState(false);
  const [enCours, demarrer] = useTransition();
  const libre = l.usage === "libre";

  function agir(geste: () => Promise<{ ok: boolean; erreur?: string }>, succes: string) {
    demarrer(async () => {
      const r = await geste();
      if (!r.ok) return void toast.error(r.erreur ?? "Une erreur est survenue.");
      toast.success(succes);
      router.refresh();
    });
  }

  if (edition) {
    return (
      <li className="p-3">
        <Formulaire
          marqueId={marqueId}
          clients={clients}
          ligneId={l.id}
          initial={{ type: l.type, texte: l.texte, jour: l.jour, clientId: l.clientId, clientDAccord: l.clientDAccord }}
          onFini={() => setEdition(false)}
        />
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-muted-foreground">
          {`${libelleType(l.type)} · ${jourCourt(l.jour)}`}
          {l.client ? ` · ${l.client}${l.clientDAccord ? " (peut être nommé)" : " (sans le nommer)"}` : ""}
          {l.auteur === "l'agent" ? " · proposée par l'agent" : ""}
        </p>
        <p className="mt-0.5 text-sm leading-relaxed break-words text-foreground">{`« ${l.texte} »`}</p>
        {l.statut === "validee" && (
          <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold", COULEUR_USAGE[l.usage])}>{LIBELLE_USAGE[l.usage]}</span>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-1.5">
        {l.statut !== "validee" && (
          <Button type="button" size="sm" disabled={enCours} onClick={() => agir(() => deciderLigneMatiere({ marqueId, ligneId: l.id, decision: "validee" }), "Validée.")}>
            <Check aria-hidden="true" />
            Valider
          </Button>
        )}
        {l.statut === "a_valider" && (
          <Button type="button" size="sm" variant="outline" disabled={enCours} onClick={() => agir(() => deciderLigneMatiere({ marqueId, ligneId: l.id, decision: "ecartee" }), "Écartée.")}>
            <X aria-hidden="true" />
            Écarter
          </Button>
        )}
        {libre && l.statut !== "ecartee" && (
          <Button type="button" size="sm" variant="ghost" disabled={enCours} onClick={() => setEdition(true)}>
            <Pencil aria-hidden="true" />
            Corriger
          </Button>
        )}
        {libre && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={enCours}
            aria-label="Retirer cette ligne"
            onClick={() => agir(() => retirerLigneMatiere({ marqueId, ligneId: l.id }), "Ligne retirée.")}
          >
            {enCours ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Trash2 aria-hidden="true" />}
          </Button>
        )}
      </div>
    </li>
  );
}
