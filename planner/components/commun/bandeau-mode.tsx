/**
 * Bandeau du mode de publication (contrat, section 6) : affiché en permanence
 * dans l'interface de l'équipe tant que le mode n'est pas « réel », pour que
 * personne ne croie qu'une publication est partie alors que rien ne sort.
 *
 * Composant serveur : lit le mode en vigueur à chaque rendu (réglage à l'écran, sinon fichier du serveur).
 */
import { FlaskConical, FileText } from "lucide-react";

import type { ModePublication } from "@planner/lib/config";
import { LIBELLES_MODE } from "@planner/lib/mode";
import { modePublicationAffiche } from "@planner/lib/reglages";
import { cn } from "@planner/lib/utils";

export async function BandeauMode({ mode: impose }: { mode?: ModePublication }) {
  const mode = impose ?? (await modePublicationAffiche());
  if (mode === "reel") return null;
  const { titre, detail } = LIBELLES_MODE[mode];
  const Icone = mode === "simulation" ? FlaskConical : FileText;
  return (
    <div
      role="status"
      className={cn(
        "flex items-center justify-center gap-2 px-4 py-1.5 text-center text-xs font-bold",
        mode === "simulation" ? "bg-gold-50 text-gold-700" : "bg-info-50 text-info-700",
      )}
    >
      <Icone aria-hidden="true" className="size-3.5 shrink-0" />
      <span>
        {titre}
        <span className="font-semibold"> : {detail.charAt(0).toLowerCase() + detail.slice(1)}</span>
      </span>
    </div>
  );
}
