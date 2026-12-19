/**
 * Ligne discrète sur le moteur de publication, en bas du tableau de bord :
 * « dernier passage il y a 2 minutes », ou un avertissement s'il n'a pas
 * tourné depuis plus de cinq minutes. L'administrateur a un lien vers les
 * réglages. Composant serveur.
 */
import { Activity, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { formatDateHeure, formatRelatif } from "@planner/lib/format";
import { LIEN_REGLAGES } from "@planner/lib/pilotage/liens";
import type { LectureMoteur } from "@planner/lib/pilotage/types";
import { cn } from "@planner/lib/utils";

export function LigneMoteur({ moteur, admin }: { moteur: LectureMoteur; admin: boolean }) {
  const dernier = moteur.lu ? moteur.etat.dernierPassageLe : null;
  const alerte = !moteur.lu || moteur.etat.enRetard;

  // Une panne concerne tout le monde ; le reste n'intéresse que l'administrateur.
  if (!admin && !alerte) return null;

  let texte: string;
  if (!moteur.lu) {
    texte = "L'état du moteur de publication n'a pas pu être lu.";
  } else if (!dernier) {
    texte = "Le moteur de publication n'a pas encore tourné : rien ne partira tant qu'il est arrêté.";
  } else if (moteur.etat.enRetard) {
    texte = `Le moteur de publication n'a pas tourné depuis plus de cinq minutes (dernier passage ${formatRelatif(dernier)}). Les publications prévues attendent.`;
  } else {
    texte = `Moteur de publication : dernier passage ${formatRelatif(dernier)}.`;
  }

  const Icone = alerte ? TriangleAlert : Activity;
  return (
    <p
      role={alerte ? "status" : undefined}
      title={dernier ? `Dernier passage : ${formatDateHeure(dernier)}` : undefined}
      className={cn(
        "flex flex-col gap-x-2 gap-y-1 text-xs leading-relaxed font-semibold sm:flex-row sm:flex-wrap sm:items-center",
        alerte
          ? "rounded-[12px] bg-gold-50 px-3 py-2.5 text-gold-700"
          : "px-1 text-muted-foreground",
      )}
    >
      <span className="flex min-w-0 items-start gap-2">
        <Icone aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
        <span className="min-w-0">{texte}</span>
      </span>
      {admin && (
        <Link
          href={LIEN_REGLAGES}
          className="inline-flex min-h-10 items-center self-start rounded-[8px] pl-[22px] font-bold text-info-700 sm:-my-2 sm:self-auto sm:pl-1 underline-offset-4 outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100"
        >
          Voir les réglages du moteur
        </Link>
      )}
    </p>
  );
}
