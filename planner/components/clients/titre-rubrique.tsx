"use client";

/**
 * Titre d'une rubrique dans la liste /clients, renommable sur place : un crayon
 * ouvre un champ ; en validant, tous les clients de la rubrique suivent.
 */
import { Check, Loader2, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { renommerRubrique } from "@/app/(app)/planner/clients/actions";
import { GROUPE_MAX } from "@planner/lib/marques/schemas";
import { cn } from "@planner/lib/utils";

const CLASSE_TITRE =
  "flex items-baseline gap-2 text-[13px] font-extrabold tracking-[0.04em] text-muted-foreground uppercase";

export function TitreRubrique({ nom, nbClients }: { nom: string; nbClients: number }) {
  const router = useRouter();
  const [edition, setEdition] = useState(false);
  const [valeur, setValeur] = useState(nom);
  const [enCours, demarrer] = useTransition();
  const champ = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (edition) champ.current?.select();
  }, [edition]);

  function ouvrir() {
    setValeur(nom);
    setEdition(true);
  }

  function annuler() {
    setEdition(false);
    setValeur(nom);
  }

  function valider(evenement: React.FormEvent<HTMLFormElement>) {
    evenement.preventDefault();
    const propre = valeur.replace(/\s+/g, " ").trim();
    if (propre === "" || propre === nom) {
      annuler();
      return;
    }
    demarrer(async () => {
      const resultat = await renommerRubrique({ ancien: nom, nouveau: propre });
      if (!resultat.ok) {
        toast.error(resultat.erreur);
        return;
      }
      setEdition(false);
      toast.success(`Rubrique renommée en « ${resultat.nom} ».`);
      router.refresh();
    });
  }

  if (!edition) {
    return (
      <h2 className={cn(CLASSE_TITRE, "group/titre mb-3")}>
        {nom}
        <span className="font-bold tabular-nums">{nbClients}</span>
        <button
          type="button"
          onClick={ouvrir}
          aria-label={`Renommer la rubrique « ${nom} »`}
          className="inline-flex size-7 items-center justify-center rounded-[10px] text-muted-foreground opacity-0 transition hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 group-hover/titre:opacity-100"
        >
          <Pencil aria-hidden="true" className="size-3.5" />
        </button>
      </h2>
    );
  }

  return (
    <form onSubmit={valider} className="mb-3 flex items-center gap-2">
      <input
        ref={champ}
        type="text"
        value={valeur}
        onChange={(e) => setValeur(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && annuler()}
        maxLength={GROUPE_MAX}
        autoComplete="off"
        disabled={enCours}
        aria-label={`Nouveau nom de la rubrique « ${nom} »`}
        className="h-8 w-56 max-w-full rounded-[10px] border border-border bg-background px-2.5 text-[13px] font-extrabold tracking-[0.04em] uppercase outline-none focus-visible:border-navy-700 focus-visible:ring-4 focus-visible:ring-navy-100"
      />
      <button
        type="submit"
        disabled={enCours}
        aria-label="Renommer"
        className="inline-flex size-8 items-center justify-center rounded-[10px] bg-navy-700 text-white transition hover:bg-navy-800 disabled:opacity-60"
      >
        {enCours ? (
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        ) : (
          <Check aria-hidden="true" className="size-4" />
        )}
      </button>
      <button
        type="button"
        onClick={annuler}
        disabled={enCours}
        aria-label="Annuler"
        className="inline-flex size-8 items-center justify-center rounded-[10px] text-muted-foreground transition hover:bg-muted hover:text-foreground"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </form>
  );
}
