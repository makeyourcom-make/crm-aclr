/**
 * « À valider » sur l'accueil (contrat, section 84) : une ligne par client, une
 * pastille par sorte de travail qui attend une personne. Chaque pastille ouvre
 * l'endroit où l'on valide. Composant serveur.
 */
import { Bot, ChevronDown, CircleCheck, FileText, Globe, ListChecks, MapPin, Star, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { AvatarMarque } from "@planner/components/commun/avatar-marque";
import { CarteSection } from "@planner/components/commun/carte-section";
import { formatNombre, pluriel } from "@planner/lib/format";
import type { AValider, GenreAValider } from "@planner/lib/pilotage/a-valider";
import { lienClient } from "@planner/lib/pilotage/liens";
import { cn } from "@planner/lib/utils";

const ICONES: Record<GenreAValider, LucideIcon> = { site: Globe, fiche: MapPin, agent: Bot, article: FileText, avis: Star };
const PASTILLE = "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100";

export function BlocAValider({ aValider: { clients, avis } }: { aValider: AValider }) {
  const total = clients.reduce((n, c) => n + c.total, 0);
  const nbAvis = avis.reduce((n, a) => n + a.nombre, 0);
  return (
    <CarteSection
      id="a-valider"
      titre="À valider"
      icone={ListChecks}
      teinte="bleu"
      description={total > 0 ? `${formatNombre(total)} en attente chez ${pluriel(clients.length, "client")}. Rien ne part tant que tu n'as pas validé.` : undefined}
    >
      {clients.length === 0 ? (
        <p role="status" className="flex items-center gap-2 text-sm font-bold text-win-700">
          <CircleCheck aria-hidden="true" className="size-[18px]" />
          Rien à valider pour l&apos;instant.
        </p>
      ) : (
        <ul className="-my-2 divide-y divide-border/70">
          {clients.map(({ marque, puces }) => (
            <li key={marque.id} className="flex flex-col gap-2 py-2.5 md:flex-row md:items-center md:gap-4">
              <Link href={lienClient(marque.id)} className="flex min-w-0 items-center gap-2.5 rounded-[10px] text-sm font-extrabold text-foreground outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100 md:w-72 md:shrink-0">
                <AvatarMarque marque={marque} taille={32} />
                <span className="min-w-0 break-words">{marque.nom}</span>
              </Link>
              <span className="flex flex-wrap gap-1.5">
                {puces.map(({ genre, texte, href }) => {
                  const Icone = ICONES[genre];
                  return (
                    <Link key={texte} href={href} className={cn(PASTILLE, "bg-gold-50 text-gold-700")}>
                      <Icone aria-hidden="true" className="size-3.5 shrink-0" />
                      {texte}
                    </Link>
                  );
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {avis.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[10px] text-sm font-bold text-foreground outline-none hover:underline focus-visible:ring-4 focus-visible:ring-navy-100 [&::-webkit-details-marker]:hidden">
            <Star aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            {`${pluriel(nbAvis, "avis", "avis")} Google sans réponse, chez ${pluriel(avis.length, "client")}`}
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <span className="flex flex-wrap gap-1.5 pt-2">
            {avis.map(({ marque, nombre, href }) => (
              <Link key={marque.id} href={href} className={cn(PASTILLE, "bg-navy-50 text-foreground")}>
                {marque.nom} · {formatNombre(nombre)}
              </Link>
            ))}
          </span>
        </details>
      )}
    </CarteSection>
  );
}
