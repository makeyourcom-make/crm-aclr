"use client";

/**
 * Clé du connecteur Claude : adresse à donner à Claude, création de la clé
 * (montrée une seule fois, à copier), remplacement et suppression. Remplacer
 * ou supprimer coupe l'accès en cours : les deux demandent une confirmation.
 */
import { CircleCheck, Copy, KeyRound, Loader2, Trash2, TriangleAlert } from "lucide-react";
import { useActionState, useState } from "react";
import { toast } from "sonner";

import { Encart } from "@planner/components/commun/encart";
import { Button } from "@planner/components/ui/button";
import type { EtatCleConnecteur } from "@planner/lib/connecteur/cle";
import { formatDateHeure } from "@planner/lib/format";

import { creerCle, supprimerCle, type EtatCleCreee, type EtatCleSupprimee } from "./actions";

const CREATION_INITIALE: EtatCleCreee = null;
const SUPPRESSION_INITIALE: EtatCleSupprimee = null;

async function copier(texte: string, quoi: string) {
  try {
    await navigator.clipboard.writeText(texte);
    toast.success(`${quoi} copiée.`);
  } catch {
    toast.error("La copie n'a pas marché : sélectionne le texte et copie-le à la main.");
  }
}

function LigneACopier({ libelle, valeur, quoi }: { libelle: string; valeur: string; quoi: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-bold text-muted-foreground">{libelle}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <code className="min-w-0 flex-1 rounded-[10px] border border-border bg-navy-50 px-3 py-2 font-mono text-[13px] break-all text-foreground select-all">
          {valeur}
        </code>
        <Button type="button" variant="outline" onClick={() => void copier(valeur, quoi)}>
          <Copy aria-hidden="true" />
          Copier
        </Button>
      </div>
    </div>
  );
}

export function CleConnecteur({ etat, adresse }: { etat: EtatCleConnecteur; adresse: string }) {
  const [creation, creer, creationEnCours] = useActionState(creerCle, CREATION_INITIALE);
  const [suppression, supprimer, suppressionEnCours] = useActionState(supprimerCle, SUPPRESSION_INITIALE);
  const [aConfirmer, setAConfirmer] = useState<"remplacer" | "supprimer" | null>(null);
  const enCours = creationEnCours || suppressionEnCours;

  // La clé qui vient d'être créée n'est montrée que tant qu'elle correspond à la clé en place.
  const nouvelle =
    creation?.ok === true && etat.existe && creation.etat.creeLe === etat.creeLe ? creation.valeur : null;

  return (
    <div className="flex flex-col gap-4">
      <LigneACopier libelle="Adresse du connecteur" valeur={adresse} quoi="Adresse" />

      {nouvelle && (
        <Encart teinte="or" icone={KeyRound} titre="Ta clé — copie-la maintenant" vivant>
          <p>Elle ne sera plus jamais affichée. Colle-la dans Claude, nulle part ailleurs.</p>
          <div className="pt-1.5">
            <LigneACopier libelle="Clé" valeur={nouvelle} quoi="Clé" />
          </div>
        </Encart>
      )}

      {etat.existe && !nouvelle && (
        <p className="text-[13px] leading-relaxed text-foreground">
          <span className="font-extrabold">Clé en place</span>
          {etat.fin ? ` (elle se termine par « ${etat.fin} »)` : ""}
          {etat.creeLe ? `, créée le ${formatDateHeure(etat.creeLe)}` : ""}.{" "}
          {etat.dernierUsageLe
            ? `Dernière utilisation par Claude : ${formatDateHeure(etat.dernierUsageLe)}.`
            : "Claude ne s'en est pas encore servi."}
        </p>
      )}

      {aConfirmer === null && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {etat.existe ? (
            <>
              <Button type="button" variant="outline" disabled={enCours} onClick={() => setAConfirmer("remplacer")}>
                <KeyRound aria-hidden="true" />
                Remplacer la clé
              </Button>
              <Button type="button" variant="destructive" disabled={enCours} onClick={() => setAConfirmer("supprimer")}>
                <Trash2 aria-hidden="true" />
                Supprimer la clé
              </Button>
            </>
          ) : (
            <form action={creer}>
              <Button type="submit" size="lg" disabled={enCours} className="w-full sm:w-auto">
                {creationEnCours ? <Loader2 aria-hidden="true" className="motion-safe:animate-spin" /> : <KeyRound aria-hidden="true" />}
                {creationEnCours ? "Création…" : "Créer la clé"}
              </Button>
            </form>
          )}
        </div>
      )}

      {aConfirmer !== null && (
        <Encart
          teinte="or"
          icone={TriangleAlert}
          titre={aConfirmer === "remplacer" ? "Remplacer la clé ?" : "Supprimer la clé ?"}
        >
          <p>
            {aConfirmer === "remplacer"
              ? "L'ancienne clé s'arrête tout de suite : il faudra coller la nouvelle dans Claude."
              : "Claude n'aura plus accès au Planner. Les publications déjà programmées ne changent pas."}
          </p>
          <div className="flex flex-col gap-2 pt-1.5 sm:flex-row">
            <form
              action={aConfirmer === "remplacer" ? creer : supprimer}
              onSubmit={() => setAConfirmer(null)}
            >
              <Button
                type="submit"
                variant={aConfirmer === "remplacer" ? "default" : "destructive"}
                disabled={enCours}
                className="w-full sm:w-auto"
              >
                {aConfirmer === "remplacer" ? "Oui, remplacer" : "Oui, supprimer"}
              </Button>
            </form>
            <Button type="button" variant="outline" disabled={enCours} onClick={() => setAConfirmer(null)}>
              Annuler
            </Button>
          </div>
        </Encart>
      )}

      <div aria-live="polite">
        {enCours && (
          <p className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
            <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            Un instant…
          </p>
        )}
        {!enCours && creation?.ok === false && (
          <Encart teinte="rouge" icone={TriangleAlert} alerte>
            <p>{creation.erreur}</p>
          </Encart>
        )}
        {!enCours && suppression?.ok === false && (
          <Encart teinte="rouge" icone={TriangleAlert} alerte>
            <p>{suppression.erreur}</p>
          </Encart>
        )}
        {!enCours && suppression?.ok === true && !etat.existe && (
          <Encart teinte="vert" icone={CircleCheck}>
            <p>{suppression.message}</p>
          </Encart>
        )}
      </div>
    </div>
  );
}
