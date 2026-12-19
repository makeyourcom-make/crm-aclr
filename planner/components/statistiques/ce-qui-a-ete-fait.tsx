/**
 * « Ce qui a été fait » sur la période (contrat, section 64) : le travail de
 * l'agence, en une ligne par action, pour le client. Rien ne s'affiche quand il
 * n'y a rien. Composant serveur.
 */
import { ExternalLink, Globe, ListChecks, Megaphone, MapPin, Newspaper, Search, Share2, Sparkle } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { LIBELLE_DOMAINE, type DomaineFait, type LigneFait } from "@planner/lib/fait/domaines";

const ICONE: Record<DomaineFait, LucideIcon> = {
  site: Globe,
  blog: Newspaper,
  referencement: Search,
  fiches: MapPin,
  reseaux: Share2,
  publicite: Megaphone,
  autre: Sparkle,
};

function jour(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-CH", { day: "numeric", month: "long", timeZone: "Europe/Zurich" });
}

export function CeQuiAEteFait({ lignes, periode }: { lignes: LigneFait[]; periode: string }) {
  if (lignes.length === 0) return null;
  return (
    <CarteSection titre="Ce qui a été fait" icone={ListChecks} teinte="vert" description={`Le travail de l'agence pour vous · ${periode}`}>
      <ul className="flex flex-col divide-y divide-border">
        {lignes.map((l, i) => {
          const Icone = ICONE[l.domaine];
          return (
            <li key={l.id ?? `${l.domaine}-${i}`} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-win-50 text-win-700">
                <Icone aria-hidden="true" className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">{l.texte}</span>
                <span className="block text-xs text-muted-foreground">
                  {LIBELLE_DOMAINE[l.domaine]}
                  {l.le ? ` · ${jour(l.le)}` : " · sur la période"}
                </span>
              </span>
              {l.lien && (
                <a href={l.lien} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-info-700 hover:underline">
                  Voir
                  <ExternalLink aria-hidden="true" className="size-3" />
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </CarteSection>
  );
}
