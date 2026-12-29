"use client";

/** Une fiche ChatGPT dont le nom ne désigne pas un seul client : l'administrateur choisit une fois (contrat, section 98). */
import { Link2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { relierChatgpt } from "@/app/(app)/planner/statistiques/actions-chatgpt";
import { Encart } from "@planner/components/commun/encart";
import { CLASSE_LISTE } from "@planner/components/commun/styles-formulaire";
import { Button } from "@planner/components/ui/button";

export function RelierChatgpt({ fiches, marques }: { fiches: { profil: string; nom: string }[]; marques: { id: string; nom: string }[] }) {
  const router = useRouter();
  const [choix, setChoix] = useState<Record<string, string>>({});
  const [enCours, lancer] = useTransition();
  return (
    <Encart teinte="or" icone={Link2} titre="À quel client appartient ce rapport ChatGPT ?">
      <ul className="flex flex-col gap-3 pt-1">
        {fiches.map((f) => (
          <li key={f.profil} className="flex flex-wrap items-center gap-2">
            <label htmlFor={`chatgpt-${f.profil}`} className="font-bold">{`« ${f.nom} »`}</label>
            <select id={`chatgpt-${f.profil}`} className={`${CLASSE_LISTE} w-full sm:w-72`} value={choix[f.profil] ?? ""} disabled={enCours} onChange={(e) => setChoix((c) => ({ ...c, [f.profil]: e.target.value }))}>
              <option value="">Choisir un client…</option>
              {marques.map((m) => (
                <option key={m.id} value={m.id}>{m.nom}</option>
              ))}
            </select>
            <Button
              type="button"
              disabled={enCours || !choix[f.profil]}
              onClick={() =>
                lancer(async () => {
                  const r = await relierChatgpt({ profil: f.profil, marqueId: choix[f.profil] });
                  if (!r.ok) return void toast.error(r.erreur);
                  toast.success("Relié : les prochains rapports iront seuls chez ce client.");
                  router.refresh();
                })
              }
            >
              Relier
            </Button>
          </li>
        ))}
      </ul>
    </Encart>
  );
}
