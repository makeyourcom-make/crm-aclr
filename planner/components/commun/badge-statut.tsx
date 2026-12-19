/**
 * Badge d'état d'une publication : statut et validation réunis en UN libellé
 * (contrat, section 11). Il reçoit la clé calculée par `etatCombine`
 * (lib/publications/etat.ts), déjà présente dans `PublicationVue.etat`.
 *
 *   <BadgeStatut etat={publication.etat} />
 *   <BadgeStatut etat="validation_en_retard" taille="sm" />
 *   <BadgeStatut etat={publication.etat} variante="icone" />   // cellule de calendrier
 *
 * L'état ne repose jamais sur la couleur seule : chaque badge porte une icône
 * et son libellé (lu par les lecteurs d'écran même en variante « icone »).
 * Utilisable côté serveur.
 */
import {
  AlarmClock,
  Ban,
  CalendarCheck,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  CircleX,
  Hourglass,
  LoaderCircle,
  MessageSquareWarning,
  PencilLine,
  Send,
  type LucideIcon,
} from "lucide-react";

import {
  DESCRIPTIONS_ETAT,
  LIBELLES_ETAT,
  type EtatCombine,
} from "@planner/lib/publications/etat";
import { cn } from "@planner/lib/utils";

interface StyleEtat {
  icone: LucideIcon;
  /** Fond et texte du badge complet (contraste ≥ 4.5:1). */
  badge: string;
  /** Couleur de l'icône seule, sur fond clair. */
  icone_seule: string;
  /** L'icône tourne (envoi en cours), sauf si l'utilisateur préfère moins d'animations. */
  anime?: boolean;
}

const STYLES: Record<EtatCombine, StyleEtat> = {
  brouillon: {
    icone: PencilLine,
    badge: "bg-navy-50 text-navy-500 ring-1 ring-inset ring-navy-200",
    icone_seule: "text-navy-500",
  },
  a_envoyer: {
    icone: Send,
    badge: "bg-gold-50 text-gold-700",
    icone_seule: "text-gold-700",
  },
  en_attente: {
    icone: Hourglass,
    badge: "bg-info-50 text-info-700",
    icone_seule: "text-info-700",
  },
  modifs_demandees: {
    icone: MessageSquareWarning,
    badge: "bg-lvl-50 text-lvl-700",
    icone_seule: "text-lvl-700",
  },
  approuvee: {
    icone: CircleCheck,
    badge: "bg-win-50 text-win-700",
    icone_seule: "text-win-700",
  },
  programmee: {
    icone: CalendarClock,
    badge: "bg-mail-50 text-mail-700",
    icone_seule: "text-mail-700",
  },
  deposee: {
    icone: CalendarCheck,
    badge: "bg-mail-50 text-mail-700 ring-1 ring-inset ring-mail-700/30",
    icone_seule: "text-mail-700",
  },
  en_cours: {
    icone: LoaderCircle,
    badge: "bg-info-50 text-info-700",
    icone_seule: "text-info-700",
    anime: true,
  },
  publiee: {
    icone: CircleCheck,
    badge: "bg-win-700 text-white",
    icone_seule: "text-win-700",
  },
  partielle: {
    icone: CircleAlert,
    badge: "bg-gold-50 text-gold-700 ring-1 ring-inset ring-gold-500/50",
    icone_seule: "text-gold-700",
  },
  echec: {
    icone: CircleX,
    badge: "bg-alert-50 text-alert-700",
    icone_seule: "text-alert-700",
  },
  annulee: {
    icone: Ban,
    badge: "bg-navy-50 text-muted-foreground",
    icone_seule: "text-muted-foreground",
  },
  validation_en_retard: {
    icone: AlarmClock,
    badge: "bg-alert-700 text-white",
    icone_seule: "text-alert-700",
  },
};

export interface BadgeStatutProps {
  /** Clé renvoyée par `etatCombine` (ou `PublicationVue.etat`). */
  etat: EtatCombine;
  taille?: "sm" | "md";
  /** `icone` : icône seule, libellé réservé aux lecteurs d'écran et à l'infobulle. */
  variante?: "complet" | "icone";
  className?: string;
}

export function BadgeStatut({
  etat,
  taille = "md",
  variante = "complet",
  className,
}: BadgeStatutProps) {
  const style = STYLES[etat] ?? STYLES.brouillon;
  const libelle = LIBELLES_ETAT[etat] ?? LIBELLES_ETAT.brouillon;
  const Icone = style.icone;
  const rotation = style.anime ? "motion-safe:animate-spin" : undefined;

  if (variante === "icone") {
    return (
      <span
        role="img"
        aria-label={libelle}
        title={libelle}
        className={cn("inline-flex shrink-0 items-center justify-center", style.icone_seule, className)}
      >
        <Icone
          aria-hidden="true"
          className={cn(taille === "sm" ? "size-3.5" : "size-4", rotation)}
          strokeWidth={2.25}
        />
      </span>
    );
  }

  return (
    <span
      title={DESCRIPTIONS_ETAT[etat]}
      className={cn(
        "inline-flex w-fit max-w-full shrink-0 items-center rounded-full font-bold whitespace-nowrap",
        taille === "sm" ? "h-5 gap-1 px-2 text-[11px]" : "h-6 gap-1.5 px-2.5 text-xs",
        style.badge,
        className,
      )}
    >
      <Icone
        aria-hidden="true"
        className={cn("shrink-0", taille === "sm" ? "size-3" : "size-3.5", rotation)}
        strokeWidth={2.25}
      />
      <span className="truncate">{libelle}</span>
    </span>
  );
}
