/**
 * Petite étiquette de rôle (Administrateur, Collaborateur, Client), aux mêmes
 * couleurs que les avatars par rôle (admin navy, collaborateur coral, client
 * bleu). Sert sur l'onglet « Accès » à dire clairement avec quel rôle chaque
 * personne accède à ce client.
 */
import { teintePourRole } from "@planner/components/commun/avatar-initiales";
import { TEINTES } from "@planner/components/commun/teintes";
import { LIBELLES_ROLE } from "@planner/lib/labels";
import { cn } from "@planner/lib/utils";
import type { Role } from "@myc/planner-prisma";

export function PuceRole({ role, className }: { role: Role; className?: string }) {
  const t = TEINTES[teintePourRole(role)];
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-bold",
        t.fond,
        t.texte,
        className,
      )}
    >
      {LIBELLES_ROLE[role]}
    </span>
  );
}
