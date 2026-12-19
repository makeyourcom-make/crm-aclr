/**
 * Badge d'état dans les mots du client (« En attente de votre validation »,
 * « Approuvée », « Publiée »…). L'état ne repose jamais sur la couleur seule :
 * chaque badge porte une icône et son libellé. Utilisable côté serveur.
 */
import {
  CalendarClock,
  CircleCheck,
  CircleDashed,
  Hourglass,
  LoaderCircle,
  MessageSquareWarning,
  type LucideIcon,
} from "lucide-react";

import { TEINTES } from "@planner/components/commun/teintes";
import { etatPourClient } from "@planner/components/validation/etat-client";
import type { EtatCombine } from "@planner/lib/publications/etat";
import { cn } from "@planner/lib/utils";

const ICONES: Partial<Record<EtatCombine, LucideIcon>> = {
  en_attente: Hourglass,
  validation_en_retard: Hourglass,
  modifs_demandees: MessageSquareWarning,
  approuvee: CircleCheck,
  programmee: CalendarClock,
  deposee: CalendarClock,
  en_cours: LoaderCircle,
  publiee: CircleCheck,
  partielle: CircleDashed,
  echec: CircleDashed,
};

export function BadgeEtatClient({ etat, className }: { etat: EtatCombine; className?: string }) {
  const { libelle, detail, teinte } = etatPourClient(etat);
  const Icone = ICONES[etat] ?? CircleDashed;
  const t = TEINTES[teinte];
  return (
    <span
      title={detail}
      className={cn(
        "inline-flex h-6 w-fit max-w-full shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold whitespace-nowrap",
        t.fond,
        t.texte,
        className,
      )}
    >
      <Icone aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2.25} />
      <span className="truncate">{libelle}</span>
    </span>
  );
}
