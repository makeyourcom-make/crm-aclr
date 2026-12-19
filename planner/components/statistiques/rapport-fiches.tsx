"use client";

/**
 * Fenêtre « Rapport Google » (contrat, section 34), pour les administrateurs :
 * ajouter le rapport téléchargé chez Google, puis dire à quel client appartient
 * chaque fiche. Une proposition d'après le nom n'est enregistrée qu'au clic.
 */
import { FileUp, Link2, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { enregistrerLiensFiches, importerRapportFiches, supprimerRapportFiches } from "@/app/(app)/planner/statistiques/actions-fiches";
import { DialogueConfirmation } from "@planner/components/clients/dialogue-confirmation";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_AIDE, CLASSE_CHAMP, CLASSE_LIBELLE, CLASSE_LISTE_PETITE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@planner/components/ui/dialog";
import type { FicheARelier, ReglagesFiches } from "@planner/lib/fiches-google/stockage";
import { pluriel } from "@planner/lib/format";
import { libelleDates, type Periode } from "@planner/lib/statistiques/criteres";

const IGNOREE = "ignorer";

function FenetreImport({ periodes, debutPropose, finProposee, fermer }: { periodes: Periode[]; debutPropose: string; finProposee: string; fermer(): void }) {
  const id = useId();
  const router = useRouter();
  const [fichier, setFichier] = useState<File | null>(null);
  const [debut, setDebut] = useState(debutPropose);
  const [fin, setFin] = useState(finProposee);
  const [erreur, setErreur] = useState<string | null>(null);
  const [aSupprimer, setASupprimer] = useState<Periode | null>(null);
  const [enCours, demarrer] = useTransition();

  function importer(evenement: React.FormEvent) {
    evenement.preventDefault();
    if (!fichier) return setErreur("Choisis d'abord le fichier téléchargé chez Google.");
    if (fichier.size > 2_000_000) return setErreur("Ce fichier est trop lourd pour être le rapport des fiches.");
    setErreur(null);
    demarrer(async () => {
      const resultat = await importerRapportFiches({ texte: await fichier.text(), debut, fin });
      if (!resultat.ok) return setErreur(resultat.erreur);
      toast.success(`Rapport ajouté : ${pluriel(resultat.fiches, "fiche")}.`);
      fermer();
      router.refresh();
    });
  }

  return (
    <form onSubmit={importer} noValidate className="flex flex-col gap-4">
      <p className="text-[13px] leading-relaxed font-medium text-muted-foreground">
        Dans le Gestionnaire de fiches Google : coche tous les établissements, « Actions », « Insights », puis « Télécharger le rapport ».
      </p>
      <div>
        <label htmlFor={`${id}-fichier`} className={CLASSE_LIBELLE}>
          Fichier du rapport
        </label>
        <input id={`${id}-fichier`} type="file" accept=".csv,text/csv" className={`${CLASSE_CHAMP} py-2`} onChange={(e) => setFichier(e.target.files?.[0] ?? null)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-debut`} className={CLASSE_LIBELLE}>
            Date de début
          </label>
          <input id={`${id}-debut`} type="date" className={CLASSE_CHAMP} value={debut} onChange={(e) => setDebut(e.target.value)} />
        </div>
        <div>
          <label htmlFor={`${id}-fin`} className={CLASSE_LIBELLE}>
            Date de fin
          </label>
          <input id={`${id}-fin`} type="date" className={CLASSE_CHAMP} value={fin} onChange={(e) => setFin(e.target.value)} />
        </div>
        <p className={`${CLASSE_AIDE} col-span-2 mt-0`}>
          Les mêmes dates que chez Google : elles ne sont pas écrites dans le fichier, vérifie-les bien.
        </p>
      </div>
      {erreur && (
        <Encart teinte="rouge" alerte>
          {erreur}
        </Encart>
      )}
      {periodes.length > 0 && (
        <div>
          <p className={CLASSE_LIBELLE}>Rapports déjà ajoutés</p>
          <ul className="max-h-40 overflow-y-auto rounded-[12px] border border-border">
            {[...periodes].reverse().map((p) => (
              <li key={`${p.debut}_${p.fin}`} className="flex items-center justify-between gap-2 border-b border-border py-1 pr-1 pl-3 text-[13px] font-semibold last:border-b-0">
                {libelleDates(p)}
                <Button type="button" variant="ghost" size="icon" aria-label={`Supprimer le rapport ${libelleDates(p)}`} onClick={() => setASupprimer(p)}>
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={fermer}>
          Annuler
        </Button>
        <Button type="submit" size="lg" disabled={enCours}>
          {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
          Ajouter le rapport
        </Button>
      </DialogFooter>
      <DialogueConfirmation
        ouvert={aSupprimer !== null}
        onOuvertChange={(ouvert) => !ouvert && setASupprimer(null)}
        titre="Supprimer ce rapport ?"
        libelleConfirmer="Supprimer le rapport"
        destructif
        onConfirmer={async () => {
          if (!aSupprimer) return null;
          const resultat = await supprimerRapportFiches({ debut: aSupprimer.debut, fin: aSupprimer.fin });
          if (!resultat.ok) return resultat.erreur;
          router.refresh();
          return null;
        }}
      >
        <p>{`Les chiffres ${aSupprimer ? libelleDates(aSupprimer) : ""} disparaissent des statistiques. Tu pourras télécharger le rapport de nouveau chez Google.`}</p>
      </DialogueConfirmation>
    </form>
  );
}

function valeurDepart(fiche: FicheARelier): string {
  if (fiche.marqueId === null) return IGNOREE;
  return fiche.marqueId ?? fiche.proposition ?? "";
}

function FenetreLiens({ reglages, fermer }: { reglages: ReglagesFiches; fermer(): void }) {
  const router = useRouter();
  const [choix, setChoix] = useState<Record<string, string>>(() => Object.fromEntries(reglages.fiches.map((f) => [f.cle, valeurDepart(f)])));
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  // Les propositions à vérifier d'abord, puis les fiches sans client, puis celles déjà décidées.
  const rang = (f: FicheARelier) => (f.marqueId !== undefined ? 2 : f.proposition ? 0 : 1);
  const fiches = [...reglages.fiches].sort((a, b) => rang(a) - rang(b));

  function enregistrer() {
    setErreur(null);
    const decides = Object.fromEntries(Object.entries(choix).filter(([, v]) => v !== "").map(([cle, v]) => [cle, v === IGNOREE ? null : v]));
    demarrer(async () => {
      const resultat = await enregistrerLiensFiches(decides);
      if (!resultat.ok) return setErreur(resultat.erreur);
      toast.success("Fiches enregistrées.");
      fermer();
      router.refresh();
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ul className="max-h-[55dvh] overflow-y-auto rounded-[12px] border border-border">
        {fiches.map((fiche) => (
          <li key={fiche.cle} className="grid gap-2 border-b border-border px-3 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_230px] sm:items-center">
            <span className="min-w-0">
              <span className="block text-[13px] font-bold break-words text-foreground">{fiche.nom}</span>
              <span className="block text-xs font-medium text-muted-foreground">{fiche.adresse ?? "Sans adresse"}</span>
            </span>
            <span>
              <select
                aria-label={`Client de la fiche ${fiche.nom}, ${fiche.adresse ?? "sans adresse"}`}
                className={CLASSE_LISTE_PETITE}
                value={choix[fiche.cle] ?? ""}
                onChange={(e) => setChoix({ ...choix, [fiche.cle]: e.target.value })}
              >
                {fiche.marqueId === undefined && <option value="">À choisir…</option>}
                <option value={IGNOREE}>Ne pas suivre</option>
                {reglages.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nom}
                  </option>
                ))}
              </select>
              {fiche.proposition && choix[fiche.cle] === fiche.proposition && (
                <span className="mt-1 block text-xs font-bold text-gold-700">Proposé d&apos;après le nom : à vérifier</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {erreur && (
        <Encart teinte="rouge" alerte>
          {erreur}
        </Encart>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" size="lg" disabled={enCours} onClick={fermer}>
          Annuler
        </Button>
        <Button type="button" size="lg" disabled={enCours} onClick={enregistrer}>
          {enCours && <Loader2 aria-hidden="true" className="animate-spin" />}
          Enregistrer
        </Button>
      </DialogFooter>
    </div>
  );
}

export function CommandesFichesGoogle({ reglages, debutPropose, finProposee }: { reglages: ReglagesFiches; debutPropose: string; finProposee: string }) {
  const [fenetre, setFenetre] = useState<"import" | "liens" | null>(null);
  const fermer = () => setFenetre(null);
  return (
    <div className="flex flex-wrap gap-2">
      {reglages.fiches.length > 0 && (
        <Button type="button" variant={reglages.aRelier > 0 ? "default" : "outline"} onClick={() => setFenetre("liens")}>
          <Link2 aria-hidden="true" />
          {reglages.aRelier > 0 ? pluriel(reglages.aRelier, "fiche à relier", "fiches à relier") : "Fiches et clients"}
        </Button>
      )}
      <Button type="button" variant="outline" onClick={() => setFenetre("import")}>
        <FileUp aria-hidden="true" />
        Ajouter le rapport Google
      </Button>
      <Dialog open={fenetre !== null} onOpenChange={(ouvert) => !ouvert && fermer()}>
        <DialogContent className={fenetre === "liens" ? "sm:max-w-2xl" : "sm:max-w-md"}>
          <DialogHeader>
            <DialogTitle className="font-display text-lg leading-snug font-extrabold">
              {fenetre === "liens" ? "À quel client appartient chaque fiche ?" : "Ajouter le rapport Google"}
            </DialogTitle>
            <DialogDescription>
              {fenetre === "liens"
                ? "À faire une seule fois : les prochains rapports reprennent ces choix."
                : "Les chiffres de toutes tes fiches, en un seul fichier."}
            </DialogDescription>
          </DialogHeader>
          {fenetre === "liens" ? (
            <FenetreLiens reglages={reglages} fermer={fermer} />
          ) : (
            <FenetreImport periodes={reglages.periodes} debutPropose={debutPropose} finProposee={finProposee} fermer={fermer} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
