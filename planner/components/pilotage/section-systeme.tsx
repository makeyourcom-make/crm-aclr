/**
 * Réglages, section « Système » : ce qui tourne sur l'ordinateur du Planner, les
 * réglages en vigueur et l'état de chaque fenêtre connectée. Lecture seule.
 * Composant serveur.
 */
import { AppWindow, CircleCheck, CircleX, HeartPulse, SlidersHorizontal, TriangleAlert, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { CarteSection } from "@planner/components/commun/carte-section";
import { Encart } from "@planner/components/commun/encart";
import { PastilleReseau } from "@planner/components/commun/pastille-reseau";
import type { EtatSysteme, LigneSysteme, NiveauSysteme } from "@planner/lib/pilotage/systeme";
import { cn } from "@planner/lib/utils";

const NIVEAUX: Record<NiveauSysteme, { icone: LucideIcon; classes: string; mot: string }> = {
  ok: { icone: CircleCheck, classes: "text-win-700", mot: "En ordre" },
  attention: { icone: TriangleAlert, classes: "text-gold-700", mot: "À savoir" },
  arret: { icone: CircleX, classes: "text-alert-700", mot: "Arrêté" },
};

function Contenu({ ligne }: { ligne: Pick<LigneSysteme, "nom" | "niveau" | "detail"> }) {
  const { icone: Icone, classes, mot } = NIVEAUX[ligne.niveau];
  return (
    <div className="flex items-start gap-3">
      <Icone aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", classes)} />
      <div className="min-w-0">
        <p className="text-sm font-extrabold text-foreground">
          {ligne.nom}
          <span className="sr-only"> — {mot}</span>
        </p>
        <p className="text-[13px] leading-relaxed text-muted-foreground">{ligne.detail}</p>
      </div>
    </div>
  );
}

function Ligne({ ligne }: { ligne: LigneSysteme }) {
  return (
    <li className="py-3">
      <Contenu ligne={ligne} />
    </li>
  );
}

export function CarteSysteme({ etat }: { etat: EtatSysteme }) {
  const arretes = etat.services.filter((s) => s.niveau === "arret");
  return (
    <>
      <CarteSection
        id="services"
        titre="Ce qui tourne"
        icone={HeartPulse}
        teinte={arretes.length > 0 ? "rouge" : "vert"}
        description={
          arretes.length > 0
            ? `${arretes.map((s) => s.nom).join(", ")} : à l'arrêt. Les publications concernées attendent.`
            : "Tout ce qu'il faut pour publier à l'heure est en marche."
        }
      >
        <ul className="divide-y divide-border/70">
          {etat.services.map((ligne) => (
            <Ligne key={ligne.cle} ligne={ligne} />
          ))}
        </ul>
        <Encart teinte="bleu" titre="À garder en tête" className="mt-3">
          <p>
            Rien ne part quand l&apos;ordinateur est éteint, en veille, ou tant que ta session Windows
            n&apos;est pas ouverte. Rabattre l&apos;écran d&apos;un portable le met en veille.
          </p>
        </Encart>
      </CarteSection>

      <CarteSection
        id="reglages-en-vigueur"
        titre="Réglages en vigueur"
        icone={SlidersHorizontal}
        teinte="navy"
        description="Ils se changent dans les sections « Publication » et « E-mails »."
      >
        <ul className="divide-y divide-border/70">
          {etat.reglages.map((ligne) => (
            <Ligne key={ligne.cle} ligne={ligne} />
          ))}
        </ul>
      </CarteSection>

      <CarteSection
        id="fenetres"
        titre="Fenêtres connectées"
        icone={AppWindow}
        teinte="navy"
        description="Une fenêtre par compte. Elles se gèrent dans « Connexions »."
      >
        {etat.fenetres.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">
            Aucune fenêtre pour l&apos;instant.{" "}
            <Link href="/planner/connexions" className="font-bold text-foreground underline underline-offset-2">
              Ouvrir « Connexions »
            </Link>
          </p>
        ) : (
          <ul className="divide-y divide-border/70">
            {etat.fenetres.map((fenetre) => (
              <li key={fenetre.id} className="flex items-start gap-3 py-3">
                <PastilleReseau reseau={fenetre.reseau} taille="md" />
                <div className="min-w-0 flex-1">
                  <Contenu ligne={{ nom: fenetre.libelle, niveau: fenetre.niveau, detail: fenetre.detail }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CarteSection>
    </>
  );
}
