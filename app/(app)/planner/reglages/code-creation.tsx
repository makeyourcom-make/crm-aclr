"use client";

/** « Créer avec Claude » (contrat, section 94) : le code qui lance l'agent tout de suite. */
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_CHAMP, CLASSE_LIBELLE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";

import { enregistrerCodeCreation } from "./actions";

export function CodeCreation({ tache, pret }: { tache: string; pret: boolean }) {
  const id = useId();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, lancer] = useTransition();
  return (
    <CarteSection
      id="creation"
      titre="Agent « Créer avec Claude »"
      icone={Sparkles}
      teinte={pret ? "vert" : "navy"}
      description={pret ? "Il répond dès qu'une demande arrive, avec ton abonnement Claude." : "Il répond une fois par heure, de 8h30 à 21h30. Facultatif : un code le ferait répondre tout de suite."}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-foreground">
          <li>
            Ouvre{" "}
            <a href={`https://claude.ai/code/routines/${tache}`} target="_blank" rel="noreferrer" className="font-bold underline underline-offset-2">
              la tâche de l&apos;agent dans Claude
            </a>
            .
          </li>
          <li>Dans les déclencheurs, ajoute « API », puis crée le code d&apos;accès (« Generate token »). Il ne s&apos;affiche qu&apos;une fois.</li>
          <li>Colle-le ici. Il est essayé, puis gardé chiffré.</li>
        </ol>
        <form
          className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setErreur(null);
            lancer(async () => {
              const r = await enregistrerCodeCreation({ code });
              if (!r.ok) return setErreur(r.erreur);
              setCode("");
              toast.success("C'est branché : l'agent répond tout de suite.");
              router.refresh();
            });
          }}
        >
          <div className="min-w-0 flex-1">
            <label htmlFor={id} className={CLASSE_LIBELLE}>{pret ? "Remplacer le code d'accès" : "Code d'accès"}</label>
            <input id={id} type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} disabled={enCours} className={CLASSE_CHAMP} />
          </div>
          <Button type="submit" size="lg" disabled={enCours || !code.trim()}>{enCours ? "Essai…" : "Enregistrer"}</Button>
        </form>
        {erreur && <Encart teinte="rouge" alerte>{erreur}</Encart>}
      </div>
    </CarteSection>
  );
}
