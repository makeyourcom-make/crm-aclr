/**
 * État d'un compte, en une pastille lisible : actif, invitation envoyée,
 * invitation expirée, e-mail non parti, bloqué, désactivé. Utilisable côté serveur.
 */
import { Ban, CircleCheck, ClockAlert, Lock, MailX, Send, type LucideIcon } from "lucide-react";

import { TEINTES, type Teinte } from "@planner/components/commun/teintes";
import { LIBELLES_ETAT_COMPTE, type EtatCompte } from "@planner/lib/comptes/regles";
import { cn } from "@planner/lib/utils";

const STYLES: Record<EtatCompte, { teinte: Teinte; icone: LucideIcon; aide: string }> = {
  actif: { teinte: "vert", icone: CircleCheck, aide: "Ce compte peut se connecter." },
  invitation: {
    teinte: "or",
    icone: Send,
    aide: "L'invitation est partie, la personne ne l'a pas encore utilisée.",
  },
  invitation_expiree: {
    teinte: "rouge",
    icone: ClockAlert,
    aide: "Le lien d'invitation n'est plus valable : renvoie-le.",
  },
  invitation_non_partie: {
    teinte: "rouge",
    icone: MailX,
    aide: "Le dernier e-mail n'est pas parti : renvoie l'invitation.",
  },
  bloque: {
    teinte: "rouge",
    icone: Lock,
    aide: "Trop d'essais de mot de passe : le compte est bloqué quelques minutes.",
  },
  desactive: { teinte: "navy", icone: Ban, aide: "Ce compte ne peut plus se connecter." },
};

export function PastilleEtatCompte({ etat, className }: { etat: EtatCompte; className?: string }) {
  const style = STYLES[etat];
  const t = TEINTES[style.teinte];
  const Icone = style.icone;
  return (
    <span
      title={style.aide}
      className={cn(
        "inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold whitespace-nowrap",
        t.fond,
        t.texte,
        className,
      )}
    >
      <Icone aria-hidden="true" className="size-3.5 shrink-0" />
      {LIBELLES_ETAT_COMPTE[etat]}
    </span>
  );
}
